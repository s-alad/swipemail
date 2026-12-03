import { gmail, auth, type gmail_v1 } from '@googleapis/gmail'
import { simpleParser, type ParsedMail } from 'mailparser'
import { decode } from 'he'
import { Data, Effect, Schedule } from 'effect'
import type { Action, Rule } from './api.ts'

export type Api = gmail_v1.Gmail
export type Query = { q?: string; labelIds?: string[]; includeSpamTrash?: boolean }

export class GmailError extends Data.TaggedError('GmailError')<{ status: number; message: string }> {}

const userId = 'me'

export function client(token: string) {
  const oauth = new auth.OAuth2()
  oauth.setCredentials({ access_token: token })
  return gmail({ version: 'v1', auth: oauth })
}

export const page = (api: Api, query: Query, pageToken?: string) =>
  call(() => api.users.messages.list({ userId, maxResults: 500, pageToken, ...query })).pipe(
    Effect.map(({ data }) => ({
      found: (data.messages ?? []).map((m) => ({ id: m.id!, thread: m.threadId! })),
      next: data.nextPageToken ?? undefined,
    })),
  )

export const scan = (
  api: Api,
  query: Query,
  skip = new Set<string>(),
  max = Infinity,
  pageToken?: string,
): Effect.Effect<{ id: string; thread: string }[], GmailError> =>
  Effect.gen(function* () {
    const { found, next } = yield* page(api, query, pageToken)
    const fresh = found.filter((m) => !skip.has(m.id))
    return fresh.length >= max || !next
      ? fresh.slice(0, max)
      : [...fresh, ...(yield* scan(api, query, skip, max - fresh.length, next))]
  })

export const find = (...args: Parameters<typeof scan>) => Effect.map(scan(...args), (found) => found.map((m) => m.id))

export function search({ in: folder = 'INBOX', older, ...rule }: Rule) {
  const { from, query, negatedQuery } = criteria(rule)
  return {
    labelIds: [folder],
    q: [from && `from:${from}`, query, negatedQuery && `-${negatedQuery}`, older && `older_than:${older}`]
      .filter(Boolean)
      .join(' '),
  }
}

export const read = Effect.fn(function* (api: Api, id: string) {
  const { data } = yield* call(() => api.users.messages.get({ userId, id, format: 'raw' }))
  const mail = yield* Effect.tryPromise({
    try: () => simpleParser(Buffer.from(data.raw!, 'base64url')),
    catch: (cause) => new GmailError({ status: 0, message: String(cause) }),
  })
  return {
    id,
    thread: data.threadId!,
    ...origin(mail),
    subject: mail.subject ?? '',
    date: mail.date ?? new Date(),
    labels: data.labelIds ?? [],
    attachments: mail.attachments.length > 0,
    html: mail.html || null,
    text: mail.text?.replace(/\s*\n\s*/g, '\n').trim() || data.snippet || '',
  }
})

export const meta = Effect.fn(function* (api: Api, id: string) {
  const { data } = yield* call(() =>
    api.users.messages.get({ userId, id, format: 'metadata', metadataHeaders: ['From', 'Subject'] }),
  )
  const from = header(data, 'From')
  return {
    id,
    from: from.match(/<([^>]+)>/)?.[1] ?? from,
    subject: header(data, 'Subject'),
    date: new Date(Number(data.internalDate)),
    snippet: decode(data.snippet ?? ''),
  }
})

export function move(api: Api, ids: string[], action: Action, folders: string[], back = false, source = 'INBOX') {
  const labels = {
    delete: [['TRASH'], [source]],
    archive: [[], [source]],
    folder: [folders, [source]],
    keep: null,
    read: [[], ['UNREAD']],
    unsubscribe: null,
  }[action]
  if (!labels) return Effect.void
  const [addLabelIds, removeLabelIds] = back ? labels.toReversed() : labels
  return ids.length === 1
    ? call(() => api.users.messages.modify({ userId, id: ids[0], requestBody: { addLabelIds, removeLabelIds } }))
    : Effect.forEach(
        Array.from({ length: Math.ceil(ids.length / 1000) }, (_, i) => ids.slice(i * 1000, i * 1000 + 1000)),
        (ids) =>
          call(() => api.users.messages.batchModify({ userId, requestBody: { ids, addLabelIds, removeLabelIds } })),
        { concurrency: 'unbounded', discard: true },
      )
}

export const unsubscribe = Effect.fn(function* (api: Api, id: string) {
  const { data } = yield* call(() =>
    api.users.messages.get({
      userId,
      id,
      format: 'metadata',
      metadataHeaders: ['List-Unsubscribe', 'List-Unsubscribe-Post'],
    }),
  )
  const links = [...header(data, 'List-Unsubscribe').matchAll(/<([^>]+)>/g)].map((m) => m[1])
  const https = links.find((link) => link.startsWith('https:'))
  if (https && /one-click/i.test(header(data, 'List-Unsubscribe-Post'))) {
    const response = yield* Effect.promise(() =>
      fetch(https, { method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }) }),
    )
    if (response.ok) return null
  }
  return https ?? links[0] ?? null
})

export const total = (api: Api) =>
  Effect.map(
    call(() => api.users.labels.get({ userId, id: 'INBOX' })),
    ({ data }) => data.messagesTotal ?? 0,
  )

export const history = (api: Api) =>
  Effect.map(
    call(() => api.users.getProfile({ userId })),
    ({ data }) => data.historyId!,
  )

export const labels = (api: Api) =>
  Effect.map(
    call(() => api.users.labels.list({ userId })),
    ({ data }) => (data.labels ?? []).filter((label) => label.type === 'user'),
  )

export const folders = Effect.fn(function* (api: Api) {
  const [list, filters] = yield* Effect.all([labels(api), call(() => api.users.settings.filters.list({ userId }))], {
    concurrency: 2,
  })
  return yield* Effect.forEach(
    list,
    Effect.fnUntraced(function* ({ id }) {
      const { data } = yield* call(() => api.users.labels.get({ userId, id: id! }))
      const filter = filing(filters.data, id!)
      return {
        id: id!,
        name: data.name!,
        total: data.messagesTotal ?? 0,
        rule: filter
          ? {
              from: filter.criteria?.from ?? undefined,
              subject: quoted(filter.criteria?.query),
              not: quoted(filter.criteria?.negatedQuery),
            }
          : null,
      }
    }),
    { concurrency: 10 },
  )
})

export const folder = Effect.fn(function* (api: Api, name: string) {
  const { data } = yield* call(() => api.users.labels.list({ userId }))
  const ids = yield* Effect.forEach(
    name.split('/').map((_, i, parts) => parts.slice(0, i + 1).join('/')),
    (path) => {
      const label = data.labels?.find((label) => label.name?.toLowerCase() === path.toLowerCase())
      return label
        ? Effect.succeed(label.id!)
        : Effect.map(
            call(() =>
              api.users.labels.create({
                userId,
                requestBody: { name: path, labelListVisibility: 'labelShow', messageListVisibility: 'show' },
              }),
            ),
            ({ data }) => data.id!,
          )
    },
  )
  return ids.at(-1)!
})

export const rename = Effect.fn(function* (api: Api, id: string, name: string) {
  const { data } = yield* call(() => api.users.labels.list({ userId }))
  const old = data.labels!.find((label) => label.id === id)!.name!
  yield* Effect.forEach(
    data.labels!.filter((label) => label.id === id || label.name!.startsWith(`${old}/`)),
    (label) =>
      call(() =>
        api.users.labels.patch({ userId, id: label.id!, requestBody: { name: name + label.name!.slice(old.length) } }),
      ),
    { concurrency: 10, discard: true },
  )
})

export const send = (api: Api, folder: string, rule: Rule) =>
  call(() =>
    api.users.settings.filters.create({
      userId,
      requestBody: { criteria: criteria(rule), action: { addLabelIds: [folder], removeLabelIds: ['INBOX'] } },
    }),
  )

export const stop = Effect.fn(function* (api: Api, folder: string, from?: string) {
  const { data } = yield* call(() => api.users.settings.filters.list({ userId }))
  const old = filing(data, folder, from)
  if (old) yield* call(() => api.users.settings.filters.delete({ userId, id: old.id! }))
})

const call = <A>(request: () => Promise<A>) =>
  Effect.tryPromise({
    try: request,
    catch: (cause) =>
      new GmailError({
        status: cause instanceof Error && 'status' in cause && typeof cause.status === 'number' ? cause.status : 0,
        message: String(cause),
      }),
  }).pipe(
    Effect.retry({
      schedule: Schedule.exponential('1 second'),
      times: 5,
      while: ({ status, message }) =>
        status === 429 || status >= 500 || (status === 403 && /rate|quota/i.test(message)),
    }),
  )

function origin(mail: ParsedMail) {
  const { address = '', name = '' } = mail.from?.value[0] ?? {}
  const from = address.toLowerCase()
  const list = mail.headers.get('list') as
    | { id?: { name?: string }; unsubscribe?: { url?: string; mail?: string } }
    | undefined
  return {
    from,
    name,
    domain: from.split('@')[1] ?? '',
    list: list?.id?.name ?? null,
    unsubscribe: Boolean(list?.unsubscribe?.url ?? list?.unsubscribe?.mail),
  }
}

const header = (data: gmail_v1.Schema$Message, name: string) =>
  data.payload?.headers?.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? ''

const filing = (filters: gmail_v1.Schema$ListFiltersResponse, folder: string, from?: string) =>
  filters.filter?.find(
    (filter) => filter.action?.addLabelIds?.includes(folder) && (!from || filter.criteria?.from === from),
  )

const criteria = ({ from, subject, not }: Rule) => ({ from, query: has(subject), negatedQuery: has(not) })

const has = (words?: string[]) =>
  words?.length ? `subject:(${words.map((word) => `"${word}"`).join(' OR ')})` : undefined

const quoted = (query?: string | null) => {
  const words = [...(query ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1])
  return words.length ? words : undefined
}
