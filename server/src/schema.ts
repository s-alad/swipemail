import { pgTable, text, timestamp, boolean, serial, integer, jsonb, primaryKey, index } from 'drizzle-orm/pg-core'
import { z } from 'zod'
import { user } from './auth-schema.ts'

export const sorts = ['keep', 'delete', 'archive', 'folder'] as const
export const actions = [...sorts, 'unsubscribe'] as const
export type Sort = (typeof sorts)[number]
export type Action = (typeof actions)[number]

const words = z.array(z.string().min(1)).min(1).optional()

export const rule = z
  .object({
    from: z.string().min(1).optional(),
    subject: words,
    not: words,
    older: z.enum(['1m', '6m', '1y']).optional(),
    in: z.string().min(1).optional(),
  })
  .refine(({ not, ...rule }) => Object.values(rule).some(Boolean))
export type Rule = z.infer<typeof rule>

export const email = pgTable(
  'email',
  {
    id: text('id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    from: text('from').notNull(),
    domain: text('domain').notNull(),
    subject: text('subject').notNull(),
    date: timestamp('date').notNull(),
    list: text('list'),
    unsubscribe: boolean('unsubscribe').notNull(),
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
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('swipe_user_email').on(t.userId, t.emailId)],
)
