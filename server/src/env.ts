import { Schema } from 'effect'

const url = Schema.String.check(Schema.makeFilter((text) => URL.canParse(text)))

export const env = Schema.decodeUnknownSync(
  Schema.Struct({
    DATABASE_URL: url,
    BETTER_AUTH_SECRET: Schema.String.check(Schema.isMinLength(32)),
    BETTER_AUTH_URL: url,
    GOOGLE_CLIENT_ID: Schema.NonEmptyString,
    GOOGLE_CLIENT_SECRET: Schema.NonEmptyString,
    ANTHROPIC_API_KEY: Schema.NonEmptyString,
    VOYAGE_API_KEY: Schema.NonEmptyString,
  }),
)(process.env)
