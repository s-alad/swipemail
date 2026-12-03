import * as Context from 'effect/Context'
import * as Schema from 'effect/Schema'
import * as HttpApi from 'effect/http-api/HttpApi'
import * as HttpApiEndpoint from 'effect/http-api/HttpApiEndpoint'
import * as HttpApiError from 'effect/http-api/HttpApiError'
import * as HttpApiGroup from 'effect/http-api/HttpApiGroup'
import * as HttpApiMiddleware from 'effect/http-api/HttpApiMiddleware'
import type { Api } from './gmail.ts'

export const sorts = ['keep', 'delete', 'archive', 'folder'] as const
export const actions = [...sorts, 'read', 'unsubscribe'] as const
export type Sort = (typeof sorts)[number]
export type Action = (typeof actions)[number]

const list = <S extends Schema.Top>(item: S) => Schema.mutable(Schema.Array(item))
const strings = list(Schema.String)
const words = Schema.optional(list(Schema.NonEmptyString).check(Schema.isMinLength(1)))

export const rule = Schema.Struct({
  from: Schema.optional(Schema.NonEmptyString),
  subject: words,
  not: words,
  older: Schema.optional(Schema.Literals(['1m', '6m', '1y'])),
  in: Schema.optional(Schema.NonEmptyString),
  guess: Schema.optional(Schema.NonEmptyString),
}).check(Schema.makeFilter(({ not, ...rule }) => Object.values(rule).some(Boolean)))
export type Rule = typeof rule.Type

export const row = Schema.Struct({
  id: Schema.String,
  from: Schema.String,
  subject: Schema.String,
  date: Schema.Date,
  snippet: Schema.String,
})

export const email = Schema.Struct({
  id: Schema.String,
  from: Schema.String,
  name: Schema.String,
  domain: Schema.String,
  subject: Schema.String,
  date: Schema.Date,
  list: Schema.NullOr(Schema.String),
  unsubscribe: Schema.Boolean,
  html: Schema.NullOr(Schema.String),
  text: Schema.String,
  like: Schema.Number,
})

export const folder = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  total: Schema.Number,
  rule: Schema.NullOr(
    Schema.Struct({
      from: Schema.optional(Schema.String),
      subject: Schema.optional(strings),
      not: Schema.optional(strings),
    }),
  ),
})

export const cleanups = Schema.Struct({
  split: Schema.NullOr(
    Schema.Struct({
      folder: Schema.String,
      parts: list(Schema.Struct({ from: Schema.String, name: Schema.String, count: Schema.Number })),
    }),
  ),
  suggested: list(
    Schema.Struct({
      from: Schema.String,
      action: Schema.Literals(sorts),
      folders: strings,
      rule,
      sure: Schema.Number,
      unsubscribe: Schema.Boolean,
      later: Schema.Boolean,
      count: Schema.Number,
    }),
  ),
  done: list(
    Schema.Struct({
      id: Schema.Number,
      action: Schema.Literals(sorts),
      rule,
      folders: strings,
      ranAt: Schema.NullOr(Schema.Date),
      count: Schema.Number,
    }),
  ),
})

export const sweep = Schema.Struct({
  action: Schema.Literals(sorts),
  rule,
  folders: Schema.optional(strings),
  later: Schema.optional(Schema.Boolean),
  unsubscribe: Schema.optional(Schema.Boolean),
  future: Schema.optional(Schema.Boolean),
})

export const progress = list(
  Schema.Struct({
    round: Schema.Number,
    action: Schema.Literals(actions),
    count: Schema.Number,
    cleanups: Schema.Number,
  }),
)

const id = { id: Schema.String }
const named = Schema.Struct({ name: Schema.NonEmptyString })
const made = Schema.Struct(id)
const open = Schema.Struct({ open: Schema.NullOr(Schema.String) })

export class Session extends Context.Service<Session, { user: string; api: Api }>()('session') {}

export class Authed extends HttpApiMiddleware.Service<Authed, { provides: Session }>()('authed', {
  error: HttpApiError.UnauthorizedNoContent,
}) {}

export const api = HttpApi.make('swipemail').add(
  HttpApiGroup.make('routes', { topLevel: true })
    .add(
      HttpApiEndpoint.get('deck', '/mail', {
        success: Schema.Struct({ ids: strings, left: Schema.Number, cards: Schema.Number }),
      }),
      HttpApiEndpoint.post('swipe', '/mail/:id/:action', {
        params: { ...id, action: Schema.Literals(actions) },
        payload: Schema.Struct({ folders: strings }),
        success: open,
      }),
      HttpApiEndpoint.get('email', '/mail/:id', { params: id, success: email }),
      HttpApiEndpoint.delete('undo', '/mail/:id', { params: id }),
      HttpApiEndpoint.get('folders', '/folders', { success: list(folder) }),
      HttpApiEndpoint.get('suggested', '/folders/suggested', {
        query: { from: Schema.String, id: Schema.optional(Schema.String) },
        success: list(Schema.Struct({ ...id, same: Schema.Boolean })),
      }),
      HttpApiEndpoint.post('create', '/folders', { payload: named, success: made }),
      HttpApiEndpoint.put('rename', '/folders/:id', { params: id, payload: named, success: made }),
      HttpApiEndpoint.put('rule', '/folders/:id/rule', {
        params: id,
        payload: Schema.Struct({ rule: Schema.NullOr(rule) }),
      }),
      HttpApiEndpoint.get('cleanups', '/cleanups', { success: cleanups }),
      HttpApiEndpoint.post('sweep', '/cleanups', { payload: sweep, success: open }),
      HttpApiEndpoint.delete('restore', '/cleanups/:id', { params: { id: Schema.Finite } }),
      HttpApiEndpoint.get('group', '/group', {
        query: {
          rule: Schema.optional(Schema.fromJsonString(rule)),
          cleanup: Schema.optional(Schema.Finite),
          folder: Schema.optional(Schema.String),
          offset: Schema.optional(Schema.Finite),
        },
        success: Schema.Struct({
          ids: strings,
          count: Schema.Number,
          since: Schema.NullOr(Schema.Date),
          emails: list(row),
        }),
      }),
      HttpApiEndpoint.get('rows', '/rows', { query: { ids: strings }, success: list(row) }),
      HttpApiEndpoint.get('progress', '/progress', { success: progress }),
      HttpApiEndpoint.get('reading', '/reading', {
        success: Schema.Struct({
          read: Schema.Number,
          listed: Schema.Number,
          right: Schema.Number,
          guessed: Schema.Number,
        }),
      }),
    )
    .middleware(Authed),
)
