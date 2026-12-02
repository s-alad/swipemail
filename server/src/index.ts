import { createServer } from 'node:http'
import { parse } from 'tldts'
import { Effect, Layer } from 'effect'
import { HttpEffect, HttpRouter, HttpServerRequest } from 'effect/http'
import { HttpApiBuilder, HttpApiError } from 'effect/http-api'
import { NodeHttpServer, NodeRuntime } from '@effect/platform-node'
import { api, Authed, Session } from './api.ts'
import { auth } from './auth.ts'
import * as gmail from './gmail.ts'
import * as queries from './queries.ts'

const routes = HttpApiBuilder.group(api, 'routes', (handlers) =>
  handlers.handleAll({
    deck: run(async ({ user, api }) => {
      const skip = await queries.kept(user)
      return {
        ids: await gmail.find(api, { labelIds: ['INBOX'] }, skip, 20),
        left: (await gmail.total(api)) - skip.size,
        cards: await queries.cards(user),
      }
    }),
    swipe: run(async ({ user, api }, { params: { id, action }, payload: { folders } }) => {
      const open = action === 'unsubscribe' ? await gmail.unsubscribe(api, id) : null
      await gmail.move(api, [id], action, folders)
      await queries.record({ userId: user, emailId: id, action, folders })
      return { open }
    }),
    email: run(async ({ user, api }, { params }) => {
      const mail = await gmail.read(api, params.id)
      const { text, html, name, ...row } = mail
      await queries.remember({ ...row, userId: user })
      const like = await gmail.find(api, gmail.search({ from: mail.from }), await queries.kept(user))
      return { ...mail, like: like.length }
    }),
    undo: run(async ({ user, api }, { params }) => {
      const last = await queries.last(user, params.id)
      await gmail.move(api, [last.emailId], last.action, last.folders, true)
      await queries.undo(last.id)
    }),
    folders: run(({ api }) => gmail.folders(api)),
    suggested: run(({ user }, { query }) => queries.folders(user, query.from)),
    create: run(async ({ api }, { payload }) => ({ id: await gmail.folder(api, payload.name) })),
    rename: run(async ({ api }, { params: { id }, payload }) => {
      await gmail.rename(api, id, payload.name)
      return { id }
    }),
    rule: run(async ({ api }, { params: { id }, payload: { rule } }) => {
      await gmail.stop(api, id)
      if (rule) await gmail.send(api, id, rule)
    }),
    cleanups: run(async ({ user, api }) => {
      const skip = await queries.kept(user)
      const counted = await Promise.all(
        (await queries.suggest(user)).map(async (s) => ({
          ...s,
          count: (await gmail.find(api, gmail.search({ from: s.from }), skip)).length,
        })),
      )
      return {
        split: await split(user, api),
        suggested: counted
          .filter((s) => s.count >= 5)
          .sort((a, b) => b.count - a.count)
          .slice(0, 10),
        done: await queries.done(user),
      }
    }),
    sweep: run(async ({ user, api }, { payload: { folders = [], later = false, ...job } }) => {
      const id = await queries.plan(user, { ...job, folders, later })
      if (later) return { open: null }
      const ids = await gmail.find(api, gmail.search(job.rule), await queries.kept(user))
      await queries.sweep(user, id, ids, job.action, folders)
      await gmail.move(api, ids, job.action, folders, false, job.rule.in)
      if (job.future && job.rule.in) await gmail.stop(api, job.rule.in, job.rule.from)
      if (job.future) await Promise.all(folders.map((folder) => gmail.send(api, folder, job.rule)))
      if (!job.unsubscribe || !ids.length) return { open: null }
      await queries.record({ userId: user, emailId: ids[0], action: 'unsubscribe' })
      return { open: await gmail.unsubscribe(api, ids[0]) }
    }),
    restore: run(async ({ user, api }, { params: { id } }) => {
      const done = await queries.job(user, id)
      await gmail.move(api, await queries.sorted(id), done.action, done.folders, true, done.rule.in)
      await queries.drop(id)
    }),
    group: run(async ({ user, api }, { query: { offset = 0, ...by } }) => {
      const ids = by.cleanup
        ? await queries.sorted(by.cleanup)
        : by.folder
          ? await gmail.find(api, { labelIds: [by.folder] }, undefined, offset + 20)
          : await gmail.find(api, gmail.search(by.rule ?? {}), await queries.kept(user))
      return {
        ids,
        count: ids.length,
        since: (await rows(api, ids.slice(-1)))[0]?.date ?? null,
        emails: await rows(api, ids.slice(offset, offset + 20)),
      }
    }),
    rows: run(({ api }, { query }) => rows(api, query.ids)),
    progress: run(({ user }) => queries.progress(user)),
  }),
)

const authed = Layer.succeed(Authed, (effect) =>
  Effect.gen(function* () {
    const headers = new Headers((yield* HttpServerRequest.HttpServerRequest).headers)
    const session = yield* Effect.promise(() => auth.api.getSession({ headers }))
    if (!session) return yield* new HttpApiError.Unauthorized()
    const { accessToken } = yield* Effect.promise(async () =>
      auth.api.getAccessToken({ body: { accountId: await queries.google(session.user.id) }, headers }),
    )
    return yield* Effect.provideService(effect, Session, { user: session.user.id, api: gmail.client(accessToken) })
  }),
)

Layer.mergeAll(
  HttpApiBuilder.layer(api).pipe(Layer.provide(routes), Layer.provide(authed)),
  HttpRouter.add('*', '/api/auth/*', HttpEffect.fromWebHandler(auth.handler)),
).pipe(
  Layer.provide(HttpRouter.cors({ allowedOrigins: ['http://localhost:8081'], credentials: true })),
  HttpRouter.serve,
  Layer.provide(NodeHttpServer.layer(createServer, { port: 3000 })),
  Layer.launch,
  NodeRuntime.runMain,
)

function run<I, A>(f: (session: Session['Service'], input: I) => Promise<A>) {
  return (input: I) => Session.use((session) => Effect.promise(() => f(session, input)))
}

const rows = (api: gmail.Api, ids: string[]) => Promise.all(ids.map((id) => gmail.meta(api, id)))

async function split(user: string, api: gmail.Api) {
  const [found] = await queries.split(user)
  if (!found) return null
  const parts = await Promise.all(
    found.senders.slice(0, 5).map(async (from) => ({
      from,
      name: parse(from).domainWithoutSuffix ?? from,
      count: (await gmail.find(api, gmail.search({ from, in: found.folder }))).length,
    })),
  )
  const worth = parts.filter(
    (part, i) => part.count >= 20 && parts.findIndex((other) => other.name === part.name) === i,
  )
  return worth.length < 2 ? null : { folder: found.folder, parts: worth }
}
