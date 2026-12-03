import { and, desc, eq, inArray, isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm'
import { Effect } from 'effect'
import { db } from './db.ts'
import { account } from './auth-schema.ts'
import type { Action, Rule, Sort } from './api.ts'
import { cleanup, email, mailbox, swipe } from './schema.ts'

export const google = (user: string) =>
  query(async () => {
    const [{ id }] = await db
      .select({ id: account.id })
      .from(account)
      .where(and(eq(account.userId, user), eq(account.providerId, 'google')))
    return id
  })

export const cards = (user: string) => query(() => db.$count(swipe, single(user)))

export const kept = (user: string) =>
  query(async () => {
    const rows = await db
      .select({ id: swipe.emailId })
      .from(swipe)
      .where(and(eq(swipe.userId, user), inArray(swipe.action, ['keep', 'read'])))
    return new Set(rows.map((row) => row.id))
  })

export const remember = ({ id, userId, ...row }: typeof email.$inferInsert) =>
  query(() =>
    db
      .insert(email)
      .values({ id, userId, ...row })
      .onConflictDoUpdate({ target: [email.userId, email.id], set: row }),
  )

export const queue = (user: string, found: { id: string; thread: string }[], labels: string[]) =>
  query(async () => {
    if (!found.length) return 0
    const added = await db
      .insert(email)
      .values(found.map((mail) => ({ ...mail, userId: user, labels })))
      .onConflictDoNothing()
      .returning({ id: email.id })
    return added.length
  })

export const pending = (user: string, skip: string[], limit: number) =>
  ids(sql`
    select e.id from email e
    where e.user_id = ${user} and e.embedding is null and not (e.id = any(${sql.param(skip)}::text[])) and ${unswiped}
    order by e.id desc
    limit ${limit}`)

export const deck = (user: string) =>
  ids(sql`
    select id from (
      select e.id, (1 - coalesce(e.sure, 0)) * count(*) over (partition by e."from") as weight
      from email e
      where ${unsorted(user)}
    ) ranked
    order by weight desc, id desc
    limit 20`)

export const guessed = (user: string, from: string, guess: string) =>
  ids(sql`
    select e.id from email e
    where ${unsorted(user)} and e."from" = ${from} and e.guess = ${guess} and e.sure >= ${sure}::real
    order by e.id desc`)

export const guess = (user: string, id: string) =>
  run<{ folders: string[]; sure: boolean }>(sql`
    select string_to_array(guess, ',') as folders, sure >= ${sure}::real as sure from email
    where user_id = ${user} and id = ${id} and guess not in ('keep', 'read', 'delete', 'archive')`)

export const forget = (user: string, id: string) =>
  query(() => db.delete(email).where(and(eq(email.userId, user), eq(email.id, id))))

export const replied = (user: string, threads: string[]) =>
  query(() =>
    db.execute(sql`
      update email set replied = true
      where user_id = ${user} and not replied and thread = any(${sql.param(threads)}::text[])`),
  )

export const bookmark = (user: string) =>
  query(async () => {
    const [row] = await db.select().from(mailbox).where(eq(mailbox.userId, user))
    return row?.history
  })

export const mark = (user: string, history: string) =>
  query(() =>
    db
      .insert(mailbox)
      .values({ userId: user, history })
      .onConflictDoUpdate({ target: mailbox.userId, set: { history } }),
  )

export const nudge = (user: string) => query(() => db.execute(sql`select pg_notify('learn', ${user})`))

export const unread = () =>
  query(async () => {
    const rows = await db.selectDistinct({ user: email.userId }).from(email).where(isNull(email.embedding))
    return rows.map((row) => row.user)
  })

export const reading = (user: string) =>
  Effect.map(
    run<{ read: number; listed: number; right: number; guessed: number }>(sql`
      select
        (select count(e.embedding)::int from email e where e.user_id = ${user}) as read,
        (select count(*)::int from email e where e.user_id = ${user} and (e.embedding is not null or ${unswiped})) as listed,
        count(guess)::int as guessed,
        (count(*) filter (
          where guess = action or guess = (select string_agg(folder, ',' order by folder) from unnest(folders) folder)
        ))::int as "right"
      from swipe
      where user_id = ${user} and cleanup_id is null and action <> 'unsubscribe'`),
    ([row]) => row,
  )

export const record = (row: typeof swipe.$inferInsert) =>
  query(() => {
    const guessed = and(eq(email.userId, row.userId), eq(email.id, row.emailId))
    return db.insert(swipe).values({
      ...row,
      guess: sql`(${db.select({ guess: email.guess }).from(email).where(guessed)})`,
      sure: sql`(${db.select({ sure: email.sure }).from(email).where(guessed)})`,
    })
  })

export const last = (user: string, id: string) =>
  query(async () => {
    const [row] = await db
      .select()
      .from(swipe)
      .where(and(single(user), eq(swipe.emailId, id)))
    return row
  })

export const undo = (id: number) => query(() => db.delete(swipe).where(eq(swipe.id, id)))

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
    guess: string
    count: number
    sure: number
    unsubscribe: boolean
    whole: boolean
    later: boolean
  }>(sql`
    select "from", guess, count, sure, unsubscribe, count = total as whole, exists (
      select from cleanup where user_id = ${user} and ran_at is null and rule->>'from' = found."from"
    ) as later
    from (
      select e."from", e.guess,
        (count(*) filter (where e.sure >= ${sure}::real))::int as count,
        (min(e.sure) filter (where e.sure >= ${sure}::real))::float8 as sure,
        bool_or(coalesce(e.unsubscribe, false)) as unsubscribe,
        sum(count(*)) over (partition by e."from")::int as total
      from email e
      where ${unsorted(user)} and e.guess is not null
      group by e."from", e.guess
    ) found
    where guess not in ('keep', 'read') and count >= 5
    order by count desc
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
  query(() =>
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
      .orderBy(desc(cleanup.ranAt)),
  )

export const plan = (user: string, job: { action: Sort; rule: Rule; folders: string[]; later: boolean }) =>
  query(async () => {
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
  })

export const sweep = (user: string, id: number, ids: string[], action: Sort, folders: string[]) =>
  query(() =>
    db.execute(sql`
      insert into swipe (user_id, email_id, action, folders, cleanup_id)
      select ${user}, email_id, ${action}, ${sql.param(folders)}::text[], ${id}
      from unnest(${sql.param(ids)}::text[]) with ordinality as found (email_id, position)
      order by position`),
  )

export const job = (user: string, id: number) =>
  query(async () => {
    const [row] = await db
      .select()
      .from(cleanup)
      .where(and(eq(cleanup.userId, user), eq(cleanup.id, id)))
    return row
  })

export const sorted = (id: number) =>
  query(async () => {
    const rows = await db.select({ id: swipe.emailId }).from(swipe).where(eq(swipe.cleanupId, id)).orderBy(swipe.id)
    return rows.map((row) => row.id)
  })

export const drop = (id: number) => query(() => db.delete(cleanup).where(eq(cleanup.id, id)))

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

const sure = 0.95

const unswiped = sql`not exists (
  select from swipe s where s.user_id = e.user_id and s.email_id = e.id and s.action <> 'unsubscribe')`

const unsorted = (user: string) =>
  sql`e.user_id = ${user} and e.embedding is not null and 'INBOX' = any(e.labels) and ${unswiped}`

const query = <A>(run: () => PromiseLike<A>) => Effect.promise(run)

const ids = (text: SQL) => Effect.map(run<{ id: string }>(text), (rows) => rows.map((row) => row.id))

const run = <T extends Record<string, unknown>>(text: SQL) => query(async () => (await db.execute<T>(text)).rows)
