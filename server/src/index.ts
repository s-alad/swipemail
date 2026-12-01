import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { parse } from 'tldts'
import { auth } from './auth.ts'
import { actions, sorts, rule } from './schema.ts'
import * as gmail from './gmail.ts'
import * as queries from './queries.ts'

const named = zValidator('json', z.object({ name: z.string().min(1) }))

const app = new Hono<{ Variables: { user: string; api: gmail.Api } }>()
  .use(cors({ origin: 'http://localhost:8081', credentials: true }))
  .on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw))
  .use(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers })
    if (!session) return c.body(null, 401)
    const { accessToken } = await auth.api.getAccessToken({
      body: { accountId: await queries.google(session.user.id) },
      headers: c.req.raw.headers,
    })
    c.set('user', session.user.id)
    c.set('api', gmail.client(accessToken))
    await next()
  })
  .get('/mail', async (c) => {
    const { user, api } = c.var
    const skip = await queries.kept(user)
    return c.json({
      ids: await gmail.find(api, { labelIds: ['INBOX'] }, skip, 20),
      left: (await gmail.total(api)) - skip.size,
      cards: await queries.cards(user),
    })
  })
  .post(
    '/mail/:id/:action',
    zValidator('param', z.object({ id: z.string(), action: z.enum(actions) })),
    zValidator('json', z.object({ folders: z.array(z.string()) })),
    async (c) => {
      const { id, action } = c.req.valid('param')
      const { folders } = c.req.valid('json')
      const open = action === 'unsubscribe' ? await gmail.unsubscribe(c.var.api, id) : null
      await gmail.move(c.var.api, [id], action, folders)
      await queries.record({ userId: c.var.user, emailId: id, action, folders })
      return c.json({ open })
    },
  )
  .get('/mail/:id', async (c) => {
    const { user, api } = c.var
    const mail = await gmail.read(api, c.req.param('id'))
    const { text, html, name, ...row } = mail
    await queries.remember({ ...row, userId: user })
    const like = await gmail.find(api, gmail.search({ from: mail.from }), await queries.kept(user))
    return c.json({ ...mail, like: like.length })
  })
  .delete('/mail/:id', async (c) => {
    const last = await queries.last(c.var.user, c.req.param('id'))
    await gmail.move(c.var.api, [last.emailId], last.action, last.folders, true)
    await queries.undo(last.id)
    return c.body(null, 204)
  })
  .get('/folders', async (c) => c.json(await gmail.folders(c.var.api)))
  .get('/folders/suggested', zValidator('query', z.object({ from: z.string() })), async (c) =>
    c.json(await queries.folders(c.var.user, c.req.valid('query').from)),
  )
  .post('/folders', named, async (c) => c.json({ id: await gmail.folder(c.var.api, c.req.valid('json').name) }))
  .put('/folders/:id', named, async (c) => {
    await gmail.rename(c.var.api, c.req.param('id'), c.req.valid('json').name)
    return c.json({ id: c.req.param('id') })
  })
  .put('/folders/:id/rule', zValidator('json', z.object({ rule: rule.nullable() })), async (c) => {
    const { rule } = c.req.valid('json')
    await gmail.stop(c.var.api, c.req.param('id'))
    if (rule) await gmail.send(c.var.api, c.req.param('id'), rule)
    return c.body(null, 204)
  })
  .get('/cleanups', async (c) => {
    const { user, api } = c.var
    const skip = await queries.kept(user)
    const counted = await Promise.all(
      (await queries.suggest(user)).map(async (s) => ({
        ...s,
        count: (await gmail.find(api, gmail.search({ from: s.from }), skip)).length,
      })),
    )
    return c.json({
      split: await split(user, api),
      suggested: counted
        .filter((s) => s.count >= 5)
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
      done: await queries.done(user),
    })
  })
  .post(
    '/cleanups',
    zValidator(
      'json',
      z.object({
        action: z.enum(sorts),
        rule,
        folders: z.array(z.string()).default([]),
        later: z.boolean().default(false),
        unsubscribe: z.boolean().default(false),
        future: z.boolean().default(false),
      }),
    ),
    async (c) => {
      const [{ user, api }, body] = [c.var, c.req.valid('json')]
      const id = await queries.plan(user, body)
      if (body.later) return c.json({ open: null })
      const ids = await gmail.find(api, gmail.search(body.rule), await queries.kept(user))
      await queries.sweep(user, id, ids, body.action, body.folders)
      await gmail.move(api, ids, body.action, body.folders, false, body.rule.in)
      if (body.future && body.rule.in) await gmail.stop(api, body.rule.in, body.rule.from)
      if (body.future) await Promise.all(body.folders.map((folder) => gmail.send(api, folder, body.rule)))
      if (!body.unsubscribe || !ids.length) return c.json({ open: null })
      await queries.record({ userId: user, emailId: ids[0], action: 'unsubscribe' })
      return c.json({ open: await gmail.unsubscribe(api, ids[0]) })
    },
  )
  .delete('/cleanups/:id', zValidator('param', z.object({ id: z.coerce.number() })), async (c) => {
    const { id } = c.req.valid('param')
    const done = await queries.job(c.var.user, id)
    await gmail.move(c.var.api, await queries.sorted(id), done.action, done.folders, true, done.rule.in)
    await queries.drop(id)
    return c.body(null, 204)
  })
  .get(
    '/group',
    zValidator(
      'query',
      z.object({
        rule: z
          .string()
          .transform((text) => JSON.parse(text))
          .pipe(rule)
          .optional(),
        cleanup: z.coerce.number().optional(),
        folder: z.string().optional(),
        offset: z.coerce.number().default(0),
      }),
    ),
    async (c) => {
      const [api, { offset, ...by }] = [c.var.api, c.req.valid('query')]
      const ids = by.cleanup
        ? await queries.sorted(by.cleanup)
        : by.folder
          ? await gmail.find(api, { labelIds: [by.folder] }, undefined, offset + 20)
          : await gmail.find(api, gmail.search(by.rule ?? {}), await queries.kept(c.var.user))
      return c.json({
        ids,
        count: ids.length,
        since: (await rows(api, ids.slice(-1)))[0]?.date ?? null,
        emails: await rows(api, ids.slice(offset, offset + 20)),
      })
    },
  )
  .get('/rows', zValidator('query', z.object({ ids: z.string().transform((ids) => ids.split(',')) })), async (c) =>
    c.json(await rows(c.var.api, c.req.valid('query').ids)),
  )
  .get('/progress', async (c) => c.json(await queries.progress(c.var.user)))

export type AppType = typeof app

serve({ fetch: app.fetch, port: 3000 }, (info) => console.log(`http://localhost:${info.port}`))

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
