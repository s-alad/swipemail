import { and, desc, eq, isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm'
import { db } from './db.ts'
import { account } from './auth-schema.ts'
import type { Action, Rule, Sort } from './api.ts'
import { cleanup, email, swipe } from './schema.ts'

export async function google(user: string) {
  const [{ id }] = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, user), eq(account.providerId, 'google')))
  return id
}

export const cards = (user: string) => db.$count(swipe, single(user))

export async function kept(user: string) {
  const rows = await db
    .select({ id: swipe.emailId })
    .from(swipe)
    .where(and(eq(swipe.userId, user), eq(swipe.action, 'keep')))
  return new Set(rows.map((row) => row.id))
}

export const remember = (row: typeof email.$inferInsert) => db.insert(email).values(row).onConflictDoNothing()

export const record = (row: typeof swipe.$inferInsert) => db.insert(swipe).values(row)

export async function last(user: string, id: string) {
  const [row] = await db
    .select()
    .from(swipe)
    .where(and(single(user), eq(swipe.emailId, id)))
  return row
}

export const undo = (id: number) => db.delete(swipe).where(eq(swipe.id, id))

export const folders = (user: string, from: string) =>
  run<{ id: string; same: boolean }>(sql`
    select folder as id, bool_or(e."from" = ${from}) as same
    from swipe s join email e on e.user_id = s.user_id and e.id = s.email_id, unnest(s.folders) folder
    where s.user_id = ${user}
    group by folder
    order by same desc, bool_or(e.domain = split_part(${from}, '@', 2)) desc, max(s.created_at) desc
    limit 20`)

export const suggest = (user: string) =>
  run<{
    from: string
    action: Sort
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

export const split = (user: string) =>
  run<{ folder: string; senders: string[] }>(sql`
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

export const done = (user: string) =>
  db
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
    .orderBy(desc(cleanup.ranAt))

export async function plan(user: string, job: { action: Sort; rule: Rule; folders: string[]; later: boolean }) {
  await db
    .delete(cleanup)
    .where(
      and(
        eq(cleanup.userId, user),
        isNull(cleanup.ranAt),
        sql`${cleanup.rule}->>'from' is not distinct from ${job.rule.from ?? null}`,
        sql`${cleanup.rule}->>'in' is not distinct from ${job.rule.in ?? null}`,
      ),
    )
  const [{ id }] = await db
    .insert(cleanup)
    .values({ ...job, userId: user, ranAt: job.later ? null : new Date() })
    .returning({ id: cleanup.id })
  return id
}

export const sweep = (user: string, id: number, ids: string[], action: Sort, folders: string[]) =>
  db.execute(sql`
    insert into swipe (user_id, email_id, action, folders, cleanup_id)
    select ${user}, email_id, ${action}, ${sql.param(folders)}::text[], ${id}
    from unnest(${sql.param(ids)}::text[]) with ordinality as found (email_id, position)
    order by position`)

export async function job(user: string, id: number) {
  const [row] = await db
    .select()
    .from(cleanup)
    .where(and(eq(cleanup.userId, user), eq(cleanup.id, id)))
  return row
}

export async function sorted(id: number) {
  const rows = await db.select({ id: swipe.emailId }).from(swipe).where(eq(swipe.cleanupId, id)).orderBy(swipe.id)
  return rows.map((row) => row.id)
}

export const drop = (id: number) => db.delete(cleanup).where(eq(cleanup.id, id))

export const progress = (user: string) =>
  run<{ round: number; action: Action; count: number; cleanups: number }>(sql`
    select round::int, action, count(*)::int as count, count(distinct cleanup_id)::int as cleanups
    from (
      select action, cleanup_id, 1 + count(*) filter (where cleanup_id is null and action <> 'unsubscribe')
        over (order by id rows between unbounded preceding and 1 preceding) / 100 as round
      from swipe where user_id = ${user} and not exists (
        select from cleanup where id = cleanup_id and rule->>'in' is not null
      )
    ) rounds
    group by round, action
    order by round desc`)

const single = (user: string) => and(eq(swipe.userId, user), isNull(swipe.cleanupId), ne(swipe.action, 'unsubscribe'))

const run = async <T extends Record<string, unknown>>(query: SQL) => (await db.execute<T>(query)).rows
