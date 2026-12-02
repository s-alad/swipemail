import {
  pgTable,
  text,
  timestamp,
  boolean,
  serial,
  integer,
  real,
  jsonb,
  halfvec,
  primaryKey,
  index,
} from 'drizzle-orm/pg-core'
import { actions, sorts, type Rule } from './api.ts'
import { user } from './auth-schema.ts'

export const email = pgTable(
  'email',
  {
    id: text('id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    thread: text('thread'),
    from: text('from'),
    domain: text('domain'),
    subject: text('subject'),
    date: timestamp('date'),
    list: text('list'),
    unsubscribe: boolean('unsubscribe'),
    labels: text('labels').array().notNull().default([]),
    attachments: boolean('attachments'),
    replied: boolean('replied').notNull().default(false),
    gist: text('gist'),
    embedding: halfvec('embedding', { dimensions: 1024 }),
    guess: text('guess'),
    sure: real('sure'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.id] })],
)

export const cleanup = pgTable('cleanup', {
  id: serial('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  action: text('action', { enum: sorts }).notNull(),
  rule: jsonb('rule').$type<Rule>().notNull(),
  folders: text('folders').array().notNull(),
  ranAt: timestamp('ran_at'),
})

export const swipe = pgTable(
  'swipe',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    emailId: text('email_id').notNull(),
    action: text('action', { enum: actions }).notNull(),
    folders: text('folders').array().notNull().default([]),
    cleanupId: integer('cleanup_id').references(() => cleanup.id, { onDelete: 'cascade' }),
    guess: text('guess'),
    sure: real('sure'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('swipe_user_email').on(t.userId, t.emailId)],
)

export const mailbox = pgTable('mailbox', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  history: text('history'),
  cutoff: real('cutoff'),
})
