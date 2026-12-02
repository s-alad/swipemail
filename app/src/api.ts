import { createAuthClient } from 'better-auth/react'
import { expoClient } from '@better-auth/expo/client'
import * as SecureStore from 'expo-secure-store'
import * as Linking from 'expo-linking'
import { Platform } from 'react-native'
import { hc, parseResponse, type InferRequestType, type InferResponseType } from 'hono/client'
import {
  infiniteQueryOptions,
  queryOptions,
  skipToken,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import type { AppType } from '../../server/src/index.ts'
import type { Action, Rule } from '../../server/src/schema.ts'

const url = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000'

export const auth = createAuthClient({
  baseURL: url,
  plugins: [expoClient({ scheme: 'swipemail', storagePrefix: 'swipemail', storage: SecureStore })],
})

const client = hc<AppType>(url, {
  fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    if (Platform.OS !== 'web') headers.set('cookie', await auth.getCookie())
    const response = await fetch(input, { ...init, headers, credentials: Platform.OS === 'web' ? 'include' : 'omit' })
    if (!response.ok) throw new Error(`${response.status}`)
    return response
  },
})

export type { Action, Rule }
export type Email = InferResponseType<(typeof client.mail)[':id']['$get'], 200>
export type Folder = InferResponseType<typeof client.folders.$get, 200>[number]
export type Progress = InferResponseType<typeof client.progress.$get, 200>
export type Cleanups = InferResponseType<typeof client.cleanups.$get, 200>
export type Sweep = InferRequestType<typeof client.cleanups.$post>['json']
export type Swiped = { email: Email; action: Action; folders?: string[] }
export type Split = NonNullable<Cleanups['split']>
export type Row = InferResponseType<typeof client.rows.$get, 200>[number]

export const email = (id: string) =>
  queryOptions({
    queryKey: ['email', id],
    queryFn: () => parseResponse(client.mail[':id'].$get({ param: { id } })),
    staleTime: 'static',
  })

export const mail = queryOptions({
  queryKey: ['mail'],
  queryFn: async ({ client: cache }) => {
    const { ids, ...deck } = await parseResponse(client.mail.$get())
    return { ...deck, emails: await Promise.all(ids.map((id) => cache.query(email(id)))) }
  },
  staleTime: Infinity,
  refetchInterval: (query) => !query.state.data?.emails.length && 60000,
})
export const folders = queryOptions({ queryKey: ['folders'], queryFn: () => parseResponse(client.folders.$get()) })
export const suggestions = (from?: string) =>
  queryOptions({
    queryKey: ['suggested', from],
    queryFn: from ? () => parseResponse(client.folders.suggested.$get({ query: { from } })) : skipToken,
  })
export const cleanups = queryOptions({
  queryKey: ['cleanups'],
  queryFn: () => parseResponse(client.cleanups.$get()),
  staleTime: Infinity,
})
export const progress = queryOptions({ queryKey: ['progress'], queryFn: () => parseResponse(client.progress.$get()) })

export const group = (by: { rule?: Rule; cleanup?: number; folder?: string }) =>
  infiniteQueryOptions({
    queryKey: ['group', by],
    queryFn: ({ pageParam }) =>
      parseResponse(
        client.group.$get({
          query: {
            rule: by.rule && JSON.stringify(by.rule),
            cleanup: by.cleanup?.toString(),
            folder: by.folder,
            offset: `${pageParam}`,
          },
        }),
      ),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.emails.length < 20 ? undefined : pages.length * 20),
  })

export const rows = (ids: string[]) =>
  queryOptions({
    queryKey: ['rows', ids],
    queryFn: () => parseResponse(client.rows.$get({ query: { ids: ids.join() } })),
    staleTime: Infinity,
  })

const shift = (cache: QueryClient, email: Email, by: 1 | -1) =>
  cache.setQueryData(mail.queryKey, (data) =>
    data
      ? {
          emails: by > 0 ? data.emails.filter((e) => e.id !== email.id) : [email, ...data.emails],
          left: data.left - by,
          cards: data.cards + by,
        }
      : data,
  )

export function useSwipe() {
  const cache = useQueryClient()
  return useMutation({
    mutationKey: ['swipe'],
    mutationFn: ({ email, action, folders = [] }: Swiped) =>
      parseResponse(client.mail[':id'][':action'].$post({ param: { id: email.id, action }, json: { folders } })),
    onMutate: ({ email, action }) => action !== 'unsubscribe' && shift(cache, email, 1),
    onError: (_, { email, action }) => action !== 'unsubscribe' && shift(cache, email, -1),
    onSuccess: ({ open }) => open && Linking.openURL(open),
    onSettled: () =>
      cache.invalidateQueries(
        cache.isMutating() === 1 && !cache.getQueryData(mail.queryKey)?.emails.length
          ? {}
          : { queryKey: progress.queryKey },
      ),
    retry: 2,
  })
}

export const useSwiped = () =>
  useMutationState({
    filters: { mutationKey: ['swipe'], predicate: (mutation) => mutation.state.status !== 'error' },
    select: (mutation) => ({
      id: mutation.mutationId,
      done: mutation.state.status === 'success',
      ...(mutation.state.variables as Swiped),
    }),
  })

export function useUndo() {
  const cache = useQueryClient()
  return useMutation({
    mutationFn: (email: Email) => client.mail[':id'].$delete({ param: { id: email.id } }),
    onSuccess: (_, email) => shift(cache, email, -1),
  })
}

export function useSweep() {
  const cache = useQueryClient()
  return useMutation({
    mutationKey: ['sweep'],
    mutationFn: (json: Sweep) => parseResponse(client.cleanups.$post({ json })),
    onMutate: ({ rule }) => {
      cache.setQueryData(mail.queryKey, (data) => data && { ...data, emails: [] })
      cache.setQueryData(
        cleanups.queryKey,
        (data) => data && { ...data, suggested: data.suggested.filter((s) => s.from !== rule.from) },
      )
    },
    onSuccess: ({ open }) => open && Linking.openURL(open),
    onSettled: () => cache.invalidateQueries(),
  })
}

export const useSweeping = () =>
  useMutationState({
    filters: { mutationKey: ['sweep'], status: 'pending' },
    select: (mutation) => mutation.state.variables as Sweep,
  }).filter((job) => !job.later)

export function useRestore(done: () => void) {
  const cache = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => client.cleanups[':id'].$delete({ param: { id } }),
    onSuccess: () => {
      cache.invalidateQueries()
      done()
    },
  })
}

export function useFolder(done: (id: string) => void) {
  const cache = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...json }: { id?: string; name: string }) =>
      parseResponse(id ? client.folders[':id'].$put({ param: { id }, json }) : client.folders.$post({ json })),
    onSuccess: ({ id }) => {
      cache.invalidateQueries({ queryKey: folders.queryKey })
      done(id)
    },
  })
}

export function useRule(id: string, done: () => void) {
  const cache = useQueryClient()
  return useMutation({
    mutationFn: (rule: Rule | null) => client.folders[':id'].rule.$put({ param: { id }, json: { rule } }),
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: folders.queryKey })
      done()
    },
  })
}

export function useLeave(done?: () => void) {
  const cache = useQueryClient()
  const leave = () => {
    cache.clear()
    done?.()
  }
  return { out: () => auth.signOut().then(leave), erase: () => auth.deleteUser().then(leave) }
}

export function useFile({ id, run: job }: { id?: string; run?: string }) {
  const swipe = useSwipe()
  const sweep = useSweep()
  const email = useQuery(mail).data?.emails.find((email) => email.id === id)
  const run: Sweep | undefined = job && JSON.parse(job)
  return {
    email,
    run,
    file: (folders: string[]) => {
      if (email) swipe.mutate({ email, action: 'folder', folders })
      if (run) sweep.mutate({ ...run, folders })
    },
  }
}

export function useSplit() {
  const cache = useQueryClient()
  return useMutation({
    mutationFn: async ({ folder, parts, future }: { folder: Folder; parts: Split['parts']; future: boolean }) => {
      if (!parts.length) await client.cleanups.$post({ json: { action: 'keep', rule: { in: folder.id }, later: true } })
      for (const part of parts) {
        const { id } = await parseResponse(client.folders.$post({ json: { name: `${folder.name}/${part.name}` } }))
        await client.cleanups.$post({
          json: { action: 'folder', rule: { from: part.from, in: folder.id }, folders: [id], future },
        })
      }
    },
    onMutate: () => cache.setQueryData(cleanups.queryKey, (data) => data && { ...data, split: null }),
    onSettled: () => cache.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'mail' }),
  })
}
