import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { and, desc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { auth } from './auth.ts'
import { db } from './db.ts'
import { account } from './auth-schema.ts'
import { email, swipe, cleanup, actions, sorts, rule } from './schema.ts'
import * as gmail from './gmail.ts'
import { parse } from 'tldts'

const app = new Hono<{ Variables: { user: string; api: gmail.Api } }>()
  .use(cors({ origin: 'http://localhost:8081', credentials: true }))
  .on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw))
  .use(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers })
    if (!session) return c.body(null, 401)
    const [google] = await db
      .select({ id: account.id })
      .from(account)
      .where(and(eq(account.userId, session.user.id), eq(account.providerId, 'google')))
    const { accessToken } = await auth.api.getAccessToken({
      body: { accountId: google.id },
      headers: c.req.raw.headers,
    })
    c.set('user', session.user.id)
    c.set('api', gmail.client(accessToken))
    await next()
  })
  .get('/mail', async (c) => {
    const { user, api } = c.var
    const skip = await kept(user)
    const emails = await Promise.all(
      (await gmail.find(api, { labelIds: ['INBOX'] }, skip, 20)).map((id) => gmail.read(api, id)),
    )
    if (emails.length)
      await db
        .insert(email)
        .values(emails.map(({ text, html, name, ...e }) => ({ ...e, userId: user })))
        .onConflictDoNothing()
    const like = new Map(
      await Promise.all(
        [...new Set(emails.map((e) => e.from))].map(
          async (from) => [from, (await gmail.find(api, gmail.search({ from }), skip)).length] as const,
        ),
      ),
    )
    return c.json({
      emails: emails.map((e) => ({ ...e, like: like.get(e.from)! })),
      left: (await gmail.total(api)) - skip.size,
      cards: await db.$count(swipe, single(user)),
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
      await db.insert(swipe).values({ userId: c.var.user, emailId: id, action, folders })
      return c.json({ open })
    },
  )
  .get('/mail/:id', async (c) => c.json(await gmail.read(c.var.api, c.req.param('id'))))
  .delete('/mail/:id', async (c) => {
    const [last] = await db
      .select()
      .from(swipe)
      .where(and(single(c.var.user), eq(swipe.emailId, c.req.param('id'))))
    await gmail.move(c.var.api, [last.emailId], last.action, last.folders, true)
    await db.delete(swipe).where(eq(swipe.id, last.id))
    return c.body(null, 204)
  })
  .get('/folders', async (c) => c.json(await gmail.folders(c.var.api)))
  .get('/folders/suggested', zValidator('query', z.object({ from: z.string() })), async (c) => {
    const { from } = c.req.valid('query')
    const { rows } = await db.execute<{ id: string; same: boolean }>(sql`
      select folder as id, bool_or(e."from" = ${from}) as same
      from swipe s join email e on e.user_id = s.user_id and e.id = s.email_id, unnest(s.folders) folder
      where s.user_id = ${c.var.user}
      group by folder
      order by same desc, bool_or(e.domain = split_part(${from}, '@', 2)) desc, max(s.created_at) desc
      limit 20`)
    return c.json(rows)
  })
  .post('/folders', zValidator('json', z.object({ name: z.string().min(1) })), async (c) =>
    c.json({ id: await gmail.folder(c.var.api, c.req.valid('json').name) }),
  )
  .put('/folders/:id', zValidator('json', z.object({ name: z.string().min(1) })), async (c) => {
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
    const skip = await kept(user)
    const counted = await Promise.all(
      (await suggest(user)).map(async (s) => ({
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
      done: await db
        .select({
          id: cleanup.id,
          action: cleanup.action,
          rule: cleanup.rule,
          folders: cleanup.folders,
          ranAt: cleanup.ranAt,
          count: db.$count(swipe, eq(swipe.cleanupId, cleanup.id)),
        })
        .from(cleanup)
        .where(and(eq(cleanup.userId, user), isNotNull(cleanup.ranAt)))
        .orderBy(desc(cleanup.ranAt)),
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
      await db
        .delete(cleanup)
        .where(
          and(
            eq(cleanup.userId, user),
            isNull(cleanup.ranAt),
            sql`${cleanup.rule}->>'from' is not distinct from ${body.rule.from ?? null}`,
            sql`${cleanup.rule}->>'in' is not distinct from ${body.rule.in ?? null}`,
          ),
        )
      const [{ id }] = await db
        .insert(cleanup)
        .values({ ...body, userId: user, ranAt: body.later ? null : new Date() })
        .returning({ id: cleanup.id })
      if (body.later) return c.json({ open: null })
      const ids = await gmail.find(api, gmail.search(body.rule), await kept(user))
      await db.execute(sql`
        insert into swipe (user_id, email_id, action, folders, cleanup_id)
        select ${user}, email_id, ${body.action}, ${sql.param(body.folders)}::text[], ${id}
        from unnest(${sql.param(ids)}::text[]) with ordinality as found (email_id, position)
        order by position`)
      await gmail.move(api, ids, body.action, body.folders, false, body.rule.in)
      if (body.future && body.rule.in) await gmail.stop(api, body.rule.in, body.rule.from)
      if (body.future) await Promise.all(body.folders.map((folder) => gmail.send(api, folder, body.rule)))
      if (!body.unsubscribe || !ids.length) return c.json({ open: null })
      await db.insert(swipe).values({ userId: user, emailId: ids[0], action: 'unsubscribe' })
      return c.json({ open: await gmail.unsubscribe(api, ids[0]) })
    },
  )
  .delete('/cleanups/:id', zValidator('param', z.object({ id: z.coerce.number() })), async (c) => {
    const [user, { id }] = [c.var.user, c.req.valid('param')]
    const [done] = await db
      .select()
      .from(cleanup)
      .where(and(eq(cleanup.userId, user), eq(cleanup.id, id)))
    await gmail.move(c.var.api, await sorted(id), done.action, done.folders, true, done.rule.in)
    await db.delete(cleanup).where(eq(cleanup.id, id))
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
        ? await sorted(by.cleanup)
        : by.folder
          ? await gmail.find(api, { labelIds: [by.folder] }, undefined, offset + 20)
          : await gmail.find(api, gmail.search(by.rule ?? {}), await kept(c.var.user))
      const page = (list: string[]) => Promise.all(list.map((id) => gmail.meta(api, id)))
      return c.json({
        ids,
        count: ids.length,
        since: (await page(ids.slice(-1)))[0]?.date ?? null,
        emails: await page(ids.slice(offset, offset + 20)),
      })
    },
  )
  .get('/rows', zValidator('query', z.object({ ids: z.string().transform((ids) => ids.split(',')) })), async (c) =>
    c.json(await Promise.all(c.req.valid('query').ids.map((id) => gmail.meta(c.var.api, id)))),
  )
  .get('/progress', async (c) => {
    const { rows } = await db.execute<{
      round: number
      action: (typeof actions)[number]
      count: number
      cleanups: number
    }>(sql`
      select round::int, action, count(*)::int as count, count(distinct cleanup_id)::int as cleanups
      from (
        select action, cleanup_id, 1 + count(*) filter (where cleanup_id is null and action <> 'unsubscribe')
          over (order by id rows between unbounded preceding and 1 preceding) / 100 as round
        from swipe where user_id = ${c.var.user} and not exists (
          select from cleanup where id = cleanup_id and rule->>'in' is not null
        )
      ) rounds
      group by round, action
      order by round desc`)
    return c.json(rows)
  })

export type AppType = typeof app

serve({ fetch: app.fetch, port: 3000 }, (info) => console.log(`http://localhost:${info.port}`))

const single = (user: string) => and(eq(swipe.userId, user), isNull(swipe.cleanupId), ne(swipe.action, 'unsubscribe'))

async function kept(user: string) {
  const rows = await db
    .select({ id: swipe.emailId })
    .from(swipe)
    .where(and(eq(swipe.userId, user), eq(swipe.action, 'keep')))
  return new Set(rows.map((row) => row.id))
}

async function sorted(id: number) {
  const rows = await db.select({ id: swipe.emailId }).from(swipe).where(eq(swipe.cleanupId, id)).orderBy(swipe.id)
  return rows.map((row) => row.id)
}

async function split(user: string, api: gmail.Api) {
  const { rows } = await db.execute<{ folder: string; senders: string[] }>(sql`
    select folder, array_agg(sender order by filed desc) as senders
    from (
      select folder, coalesce(e."from", c.rule->>'from') as sender, count(*) as filed
      from swipe s
        left join email e on e.user_id = s.user_id and e.id = s.email_id
        left join cleanup c on c.id = s.cleanup_id,
        unnest(s.folders) folder
      where s.user_id = ${user} and s.action = 'folder'
      group by folder, sender
      having count(*) >= 3
    ) filed
    where sender is not null and not exists (
      select from cleanup
      where user_id = ${user} and rule->>'in' = folder and coalesce(rule->>'from', sender) = sender
    )
    group by folder
    having count(*) >= 2
    order by sum(filed) desc
    limit 1`)
  if (!rows.length) return null
  const [{ folder, senders }] = rows
  const parts = await Promise.all(
    senders.slice(0, 5).map(async (from) => ({
      from,
      name: parse(from).domainWithoutSuffix ?? from,
      count: (await gmail.find(api, gmail.search({ from, in: folder }))).length,
    })),
  )
  const worth = parts.filter(
    (part, i) => part.count >= 20 && parts.findIndex((other) => other.name === part.name) === i,
  )
  return worth.length < 2 ? null : { folder, parts: worth }
}

async function suggest(user: string) {
  const { rows } = await db.execute<{
    from: string
    action: (typeof sorts)[number]
    folders: string[]
    agreed: number
    seen: number
    unsubscribe: boolean
    sure: boolean
    later: boolean
  }>(sql`
    select "from", action, folders, agreed, seen, unsubscribe, agreed >= 5 and agreed * 10 >= seen * 9 as sure, exists (
      select from cleanup where user_id = ${user} and ran_at is null and rule->>'from' = top."from"
    ) as later
    from (
      select distinct on (e."from") e."from", s.action, count(*)::int as agreed,
        mode() within group (order by s.folders) as folders,
        sum(count(*)) over sender::int as seen,
        bool_or(bool_or(e.unsubscribe)) over sender as unsubscribe,
        max(max(s.created_at)) over sender as last
      from swipe s join email e on e.user_id = s.user_id and e.id = s.email_id
      where s.user_id = ${user} and s.cleanup_id is null and s.action <> 'unsubscribe'
      group by e."from", s.action
      window sender as (partition by e."from")
      order by e."from", count(*) desc
    ) top
    where action <> 'keep' and agreed >= 3 and agreed * 4 >= seen * 3
    order by last desc
    limit 20`)
  return rows
}
