import { createServer } from 'node:http'
import { parse } from 'tldts'
import { Effect, Layer } from 'effect'
import { HttpEffect, HttpRouter, HttpServerRequest } from 'effect/http'
import { HttpApiBuilder, HttpApiError } from 'effect/http-api'
import { NodeHttpServer, NodeRuntime } from '@effect/platform-node'
import { api, Authed, Session, type Rule } from './api.ts'
import { auth } from './auth.ts'
import * as gmail from './gmail.ts'
import * as queries from './queries.ts'
import * as reader from './reader.ts'

const routes = HttpApiBuilder.group(api, 'routes', (handlers) =>
  handlers.handleAll({
    deck: Effect.fn(function* () {
      const { user, api } = yield* Session
      const skip = yield* queries.kept(user)
      yield* reader.open(user, api)
      return {
        ids: yield* queries.deck(user),
        left: (yield* gmail.total(api)) - skip.size,
        cards: yield* queries.cards(user),
      }
    }, Effect.orDie),
    swipe: Effect.fn(function* ({ params: { id, action }, payload: { folders } }) {
      const { user, api } = yield* Session
      const open = action === 'unsubscribe' ? yield* gmail.unsubscribe(api, id) : null
      yield* gmail.move(api, [id], action, folders)
      yield* queries.record({ userId: user, emailId: id, action, folders })
      yield* queries.nudge(user)
      return { open }
    }, Effect.orDie),
    email: Effect.fn(function* ({ params }) {
      const { user, api } = yield* Session
      const mail = yield* gmail.read(api, params.id)
      const { text, html, name, ...row } = mail
      yield* queries.remember({ ...row, userId: user })
      const like = yield* gmail.find(api, gmail.search({ from: mail.from }), yield* queries.kept(user))
      return { ...mail, like: like.length }
    }, Effect.orDie),
    undo: Effect.fn(function* ({ params }) {
      const { user, api } = yield* Session
      const last = yield* queries.last(user, params.id)
      yield* gmail.move(api, [last.emailId], last.action, last.folders, true)
      yield* queries.undo(last.id)
      yield* queries.nudge(user)
    }, Effect.orDie),
    folders: Effect.fn(function* () {
      return yield* gmail.folders((yield* Session).api)
    }, Effect.orDie),
    suggested: Effect.fn(function* ({ query }) {
      const { user } = yield* Session
      const [guess] = yield* queries.guess(user, query.id ?? '')
      const rows = yield* queries.folders(user, query.from)
      return [
        ...(guess?.folders ?? []).map((id) => ({ id, same: guess.sure })),
        ...rows.filter((row) => !guess?.folders.includes(row.id)),
      ]
    }),
    create: Effect.fn(function* ({ payload }) {
      return { id: yield* gmail.folder((yield* Session).api, payload.name) }
    }, Effect.orDie),
    rename: Effect.fn(function* ({ params: { id }, payload }) {
      yield* gmail.rename((yield* Session).api, id, payload.name)
      return { id }
    }, Effect.orDie),
    rule: Effect.fn(function* ({ params: { id }, payload: { rule } }) {
      const { api } = yield* Session
      yield* gmail.stop(api, id)
      if (rule) yield* gmail.send(api, id, rule)
    }, Effect.orDie),
    cleanups: Effect.fn(function* () {
      const { user, api } = yield* Session
      const skip = yield* queries.kept(user)
      const counted = yield* Effect.forEach(
        yield* queries.suggest(user),
        ({ guess, whole, ...s }) => {
          const action = guess === 'delete' || guess === 'archive' ? guess : 'folder'
          const found = { ...s, action, folders: action === 'folder' ? guess.split(',') : [] } as const
          return whole
            ? Effect.map(gmail.find(api, gmail.search({ from: s.from }), skip), (ids) => ({
                ...found,
                rule: { from: s.from },
                count: ids.length,
              }))
            : Effect.succeed({ ...found, rule: { from: s.from, guess } })
        },
        { concurrency: 10 },
      )
      return {
        split: yield* split(user, api),
        suggested: counted
          .filter((s) => s.count >= 5)
          .sort((a, b) => b.count - a.count)
          .slice(0, 10),
        done: yield* queries.done(user),
      }
    }, Effect.orDie),
    sweep: Effect.fn(function* ({ payload: { folders = [], later = false, ...job } }) {
      const { user, api } = yield* Session
      const id = yield* queries.plan(user, { ...job, folders, later })
      if (later) return { open: null }
      const ids = yield* found(user, api, job.rule)
      yield* queries.sweep(user, id, ids, job.action, folders)
      yield* gmail.move(api, ids, job.action, folders, false, job.rule.in)
      if (job.future && job.rule.in) yield* gmail.stop(api, job.rule.in, job.rule.from)
      if (job.future) yield* Effect.forEach(folders, (folder) => gmail.send(api, folder, job.rule), { discard: true })
      if (!job.unsubscribe || !ids.length) return { open: null }
      yield* queries.record({ userId: user, emailId: ids[0], action: 'unsubscribe' })
      return { open: yield* gmail.unsubscribe(api, ids[0]) }
    }, Effect.orDie),
    restore: Effect.fn(function* ({ params: { id } }) {
      const { user, api } = yield* Session
      const done = yield* queries.job(user, id)
      yield* gmail.move(api, yield* queries.sorted(id), done.action, done.folders, true, done.rule.in)
      yield* queries.drop(id)
    }, Effect.orDie),
    group: Effect.fn(function* ({ query: { offset = 0, ...by } }) {
      const { user, api } = yield* Session
      const ids = by.cleanup
        ? yield* queries.sorted(by.cleanup)
        : by.folder
          ? yield* gmail.find(api, { labelIds: [by.folder] }, undefined, offset + 20)
          : yield* found(user, api, by.rule ?? {})
      return {
        ids,
        count: ids.length,
        since: (yield* rows(api, ids.slice(-1)))[0]?.date ?? null,
        emails: yield* rows(api, ids.slice(offset, offset + 20)),
      }
    }, Effect.orDie),
    rows: Effect.fn(function* ({ query }) {
      return yield* rows((yield* Session).api, query.ids)
    }, Effect.orDie),
    progress: Effect.fn(function* () {
      return yield* queries.progress((yield* Session).user)
    }),
    reading: Effect.fn(function* () {
      return yield* queries.reading((yield* Session).user)
    }),
  }),
)

const authed = Layer.succeed(Authed, (effect) =>
  Effect.gen(function* () {
    const headers = new Headers((yield* HttpServerRequest.HttpServerRequest).headers)
    const session = yield* Effect.promise(() => auth.api.getSession({ headers }))
    if (!session) return yield* new HttpApiError.Unauthorized()
    const accountId = yield* queries.google(session.user.id)
    const { accessToken } = yield* Effect.promise(() => auth.api.getAccessToken({ body: { accountId }, headers }))
    return yield* Effect.provideService(effect, Session, { user: session.user.id, api: gmail.client(accessToken) })
  }),
)

Layer.mergeAll(
  HttpApiBuilder.layer(api).pipe(Layer.provide(routes), Layer.provide(authed)),
  HttpRouter.add('*', '/api/auth/*', HttpEffect.fromWebHandler(auth.handler)),
  Layer.effectDiscard(reader.resume),
).pipe(
  Layer.provide(HttpRouter.cors({ allowedOrigins: ['http://localhost:8081'], credentials: true })),
  HttpRouter.serve,
  Layer.provide(NodeHttpServer.layer(createServer, { port: 3000 })),
  Layer.launch,
  NodeRuntime.runMain,
)

const found = Effect.fn(function* (user: string, api: gmail.Api, rule: Rule) {
  return rule.from && rule.guess
    ? yield* queries.guessed(user, rule.from, rule.guess)
    : yield* gmail.find(api, gmail.search(rule), yield* queries.kept(user))
})

const rows = (api: gmail.Api, ids: string[]) => Effect.forEach(ids, (id) => gmail.meta(api, id), { concurrency: 10 })

const split = Effect.fn(function* (user: string, api: gmail.Api) {
  const [found] = yield* queries.split(user)
  if (!found) return null
  const parts = yield* Effect.forEach(
    found.senders.slice(0, 5),
    (from) =>
      Effect.map(gmail.find(api, gmail.search({ from, in: found.folder })), (ids) => ({
        from,
        name: parse(from).domainWithoutSuffix ?? from,
        count: ids.length,
      })),
    { concurrency: 5 },
  )
  const worth = parts.filter(
    (part, i) => part.count >= 20 && parts.findIndex((other) => other.name === part.name) === i,
  )
  return worth.length < 2 ? null : { folder: found.folder, parts: worth }
})
