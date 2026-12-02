import { createAuthClient } from 'better-auth/react'
import { expoClient } from '@better-auth/expo/client'
import * as SecureStore from 'expo-secure-store'
import * as Linking from 'expo-linking'
import { Platform } from 'react-native'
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
import * as Effect from 'effect/Effect'
import * as FetchHttpClient from 'effect/http/FetchHttpClient'
import * as HttpApiClient from 'effect/http-api/HttpApiClient'
import * as schema from '../../server/src/api.ts'
import type { Action, Rule } from '../../server/src/api.ts'

const url = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000'

export const auth = createAuthClient({
  baseURL: url,
  plugins: [expoClient({ scheme: 'swipemail', storagePrefix: 'swipemail', storage: SecureStore })],
})

const client = Effect.runSync(
  HttpApiClient.make(schema.api, { baseUrl: url }).pipe(Effect.provide(FetchHttpClient.layer)),
)

const run = <A, E>(call: Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.provideService(call, FetchHttpClient.Fetch, async (input, init) => {
      const headers = new Headers(init?.headers)
      if (Platform.OS !== 'web') headers.set('cookie', await auth.getCookie())
      return fetch(input, { ...init, headers, credentials: Platform.OS === 'web' ? 'include' : 'omit' })
    }),
  )

export type { Action, Rule }
export type Email = typeof schema.email.Type
export type Folder = typeof schema.folder.Type
export type Progress = typeof schema.progress.Type
export type Cleanups = typeof schema.cleanups.Type
export type Sweep = typeof schema.sweep.Type
export type Swiped = { email: Email; action: Action; folders?: string[] }
export type Split = NonNullable<Cleanups['split']>
export type Row = typeof schema.row.Type

export const email = (id: string) =>
  queryOptions({
    queryKey: ['email', id],
    queryFn: () => run(client.email({ params: { id } })),
    staleTime: 'static',
  })

export const mail = queryOptions({
  queryKey: ['mail'],
  queryFn: async ({ client: cache }) => {
    const { ids, ...deck } = await run(client.deck())
    return { ...deck, emails: await Promise.all(ids.map((id) => cache.query(email(id)))) }
  },
  staleTime: Infinity,
  refetchInterval: (query) => !query.state.data?.emails.length && 60000,
})
export const folders = queryOptions({ queryKey: ['folders'], queryFn: () => run(client.folders()) })
export const suggestions = (from?: string, id?: string) =>
  queryOptions({
    queryKey: ['suggested', from, id],
    queryFn: from ? () => run(client.suggested({ query: { from, id } })) : skipToken,
  })
export const cleanups = queryOptions({
  queryKey: ['cleanups'],
  queryFn: () => run(client.cleanups()),
  staleTime: Infinity,
})
export const progress = queryOptions({ queryKey: ['progress'], queryFn: () => run(client.progress()) })
export const reading = queryOptions({
  queryKey: ['reading'],
  queryFn: () => run(client.reading()),
  refetchInterval: 5000,
})

export const group = (by: { rule?: Rule; cleanup?: number; folder?: string }) =>
  infiniteQueryOptions({
    queryKey: ['group', by],
    queryFn: ({ pageParam }) => run(client.group({ query: { ...by, offset: pageParam } })),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.emails.length < 20 ? undefined : pages.length * 20),
  })

export const rows = (ids: string[]) =>
  queryOptions({
    queryKey: ['rows', ids],
    queryFn: () => run(client.rows({ query: { ids } })),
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
      run(client.swipe({ params: { id: email.id, action }, payload: { folders } })),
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
    mutationFn: (email: Email) => run(client.undo({ params: { id: email.id } })),
    onSuccess: (_, email) => shift(cache, email, -1),
  })
}

export function useSweep() {
  const cache = useQueryClient()
  return useMutation({
    mutationKey: ['sweep'],
    mutationFn: (payload: Sweep) => run(client.sweep({ payload })),
    onMutate: ({ rule }) => {
      cache.setQueryData(mail.queryKey, (data) => data && { ...data, emails: [] })
      cache.setQueryData(
        cleanups.queryKey,
        (data) =>
          data && {
            ...data,
            suggested: data.suggested.filter((s) => s.from !== rule.from || s.rule.guess !== rule.guess),
          },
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
    mutationFn: (id: number) => run(client.restore({ params: { id } })),
    onSuccess: () => {
      cache.invalidateQueries()
      done()
    },
  })
}

export function useFolder(done: (id: string) => void) {
  const cache = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...payload }: { id?: string; name: string }) =>
      run(id ? client.rename({ params: { id }, payload }) : client.create({ payload })),
    onSuccess: ({ id }) => {
      cache.invalidateQueries({ queryKey: folders.queryKey })
      done(id)
    },
  })
}

export function useRule(id: string, done: () => void) {
  const cache = useQueryClient()
  return useMutation({
    mutationFn: (rule: Rule | null) => run(client.rule({ params: { id }, payload: { rule } })),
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
      if (!parts.length) await run(client.sweep({ payload: { action: 'keep', rule: { in: folder.id }, later: true } }))
      for (const part of parts) {
        const { id } = await run(client.create({ payload: { name: `${folder.name}/${part.name}` } }))
        await run(
          client.sweep({
            payload: { action: 'folder', rule: { from: part.from, in: folder.id }, folders: [id], future },
          }),
        )
      }
    },
    onMutate: () => cache.setQueryData(cleanups.queryKey, (data) => data && { ...data, split: null }),
    onSettled: () => cache.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'mail' }),
  })
}
