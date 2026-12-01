import { gmail, auth, type gmail_v1 } from '@googleapis/gmail'
import { simpleParser } from 'mailparser'
import { decode } from 'he'
import type { actions, Rule } from './schema.ts'

export type Api = gmail_v1.Gmail

const userId = 'me'

export function client(token: string) {
  const oauth = new auth.OAuth2()
  oauth.setCredentials({ access_token: token })
  return gmail({ version: 'v1', auth: oauth })
}

export async function find(
  api: Api,
  query: { q?: string; labelIds?: string[] },
  skip = new Set<string>(),
  max = Infinity,
  pageToken?: string,
): Promise<string[]> {
  const { data } = await api.users.messages.list({ userId, maxResults: 500, pageToken, ...query })
  const ids = (data.messages ?? []).map((m) => m.id!).filter((id) => !skip.has(id))
  return ids.length >= max || !data.nextPageToken
    ? ids.slice(0, max)
    : [...ids, ...(await find(api, query, skip, max - ids.length, data.nextPageToken))]
}

export function search({ in: folder = 'INBOX', older, ...rule }: Rule) {
  const { from, query, negatedQuery } = criteria(rule)
  return {
    labelIds: [folder],
    q: [from && `from:${from}`, query, negatedQuery && `-${negatedQuery}`, older && `older_than:${older}`]
      .filter(Boolean)
      .join(' '),
  }
}

export async function read(api: Api, id: string) {
  const { data } = await api.users.messages.get({ userId, id, format: 'raw' })
  const mail = await simpleParser(Buffer.from(data.raw!, 'base64url'))
  const { address = '', name = '' } = mail.from?.value[0] ?? {}
  const from = address.toLowerCase()
  const list = mail.headers.get('list') as
    | { id?: { name?: string }; unsubscribe?: { url?: string; mail?: string } }
    | undefined
  return {
    id,
    from,
    name,
    domain: from.split('@')[1] ?? '',
    subject: mail.subject ?? '',
    date: mail.date ?? new Date(),
    list: list?.id?.name ?? null,
    unsubscribe: Boolean(list?.unsubscribe?.url ?? list?.unsubscribe?.mail),
    html: mail.html || null,
    text: mail.text?.replace(/\s*\n\s*/g, '\n').trim() || data.snippet || '',
  }
}

export async function meta(api: Api, id: string) {
  const { data } = await api.users.messages.get({
    userId,
    id,
    format: 'metadata',
    metadataHeaders: ['From', 'Subject'],
  })
  const from = header(data, 'From')
  return {
    id,
    from: from.match(/<([^>]+)>/)?.[1] ?? from,
    subject: header(data, 'Subject'),
    date: new Date(Number(data.internalDate)),
    snippet: decode(data.snippet ?? ''),
  }
}

export async function move(
  api: Api,
  ids: string[],
  action: (typeof actions)[number],
  folders: string[],
  back = false,
  source = 'INBOX',
) {
  const labels = {
    delete: [['TRASH'], [source]],
    archive: [[], [source]],
    folder: [folders, [source]],
    keep: null,
    unsubscribe: null,
  }[action]
  if (!labels) return
  const [addLabelIds, removeLabelIds] = back ? labels.toReversed() : labels
  if (ids.length === 1)
    await api.users.messages.modify({ userId, id: ids[0], requestBody: { addLabelIds, removeLabelIds } })
  else
    await Promise.all(
      Array.from({ length: Math.ceil(ids.length / 1000) }, (_, i) =>
        api.users.messages.batchModify({
          userId,
          requestBody: { ids: ids.slice(i * 1000, i * 1000 + 1000), addLabelIds, removeLabelIds },
        }),
      ),
    )
}

export async function unsubscribe(api: Api, id: string) {
  const { data } = await api.users.messages.get({
    userId,
    id,
    format: 'metadata',
    metadataHeaders: ['List-Unsubscribe', 'List-Unsubscribe-Post'],
  })
  const links = [...header(data, 'List-Unsubscribe').matchAll(/<([^>]+)>/g)].map((m) => m[1])
  const https = links.find((link) => link.startsWith('https:'))
  if (https && /one-click/i.test(header(data, 'List-Unsubscribe-Post'))) {
    const response = await fetch(https, {
      method: 'POST',
      body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }),
    })
    if (response.ok) return null
  }
  return https ?? links[0] ?? null
}

export const total = async (api: Api) => (await api.users.labels.get({ userId, id: 'INBOX' })).data.messagesTotal ?? 0

export async function folders(api: Api) {
  const [labels, filters] = await Promise.all([
    api.users.labels.list({ userId }),
    api.users.settings.filters.list({ userId }),
  ])
  return Promise.all(
    (labels.data.labels ?? [])
      .filter((label) => label.type === 'user')
      .map(async ({ id }) => {
        const { data } = await api.users.labels.get({ userId, id: id! })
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
  )
}

export async function folder(api: Api, name: string) {
  const { data } = await api.users.labels.list({ userId })
  const ids = await Promise.all(
    name.split('/').map(async (_, i, parts) => {
      const path = parts.slice(0, i + 1).join('/')
      const label =
        data.labels?.find((label) => label.name?.toLowerCase() === path.toLowerCase()) ??
        (
          await api.users.labels.create({
            userId,
            requestBody: { name: path, labelListVisibility: 'labelShow', messageListVisibility: 'show' },
          })
        ).data
      return label.id!
    }),
  )
  return ids.at(-1)!
}

export async function rename(api: Api, id: string, name: string) {
  const labels = (await api.users.labels.list({ userId })).data.labels!
  const old = labels.find((label) => label.id === id)!.name!
  await Promise.all(
    labels
      .filter((label) => label.id === id || label.name!.startsWith(`${old}/`))
      .map((label) =>
        api.users.labels.patch({ userId, id: label.id!, requestBody: { name: name + label.name!.slice(old.length) } }),
      ),
  )
}

export const send = (api: Api, folder: string, rule: Rule) =>
  api.users.settings.filters.create({
    userId,
    requestBody: { criteria: criteria(rule), action: { addLabelIds: [folder], removeLabelIds: ['INBOX'] } },
  })

export async function stop(api: Api, folder: string, from?: string) {
  const old = filing((await api.users.settings.filters.list({ userId })).data, folder, from)
  if (old) await api.users.settings.filters.delete({ userId, id: old.id! })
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
