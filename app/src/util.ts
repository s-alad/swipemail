import type { Action, Cleanups, Folder, Progress, Rule } from './api'

export const sorts = ['delete', 'archive', 'folder', 'keep'] as const
export const moves = [...sorts, 'read'] as const

export const sum = (rows: { count: number }[]) => rows.reduce((n, row) => n + row.count, 0)

export const tally = (rows: Progress, action: Action) => sum(rows.filter((row) => row.action === action))

export const sorted = (rows: Progress = []) => rows.filter((row) => row.action !== 'unsubscribe')

export const flip = <T>(list: T[], item: T) =>
  list.includes(item) ? list.filter((other) => other !== item) : [...list, item]

export const count = (n: number) => n.toLocaleString('en-US')

export const day = (date: Date) => date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export const path = (name: string) => name.split('/').join(' / ')

export const ages = { '1m': 'a month', '6m': '6 months', '1y': 'a year' }

export const clean = ({ from, subject, not, older }: Rule): Rule => {
  const words = (list?: string[]) => {
    const kept = list?.map((word) => word.trim()).filter(Boolean)
    return kept?.length ? kept : undefined
  }
  return { from: from?.trim() || undefined, subject: words(subject), not: words(not), older }
}

export const conditions = (rule: Rule) =>
  [
    rule.from && ['from', rule.from.includes('@') ? rule.from : `anyone at ${rule.from}`],
    rule.subject?.length && ['subject has', rule.subject.join(' or ')],
    rule.not?.length && ['unless subject has', rule.not.join(' or ')],
    rule.older && ['older than', ages[rule.older]],
    rule.guess && ['only', 'the ones like these'],
  ].filter((pair) => !!pair)

export const where = (ids: string[], folders: Folder[] = []) =>
  ids.map((id) => path(folders.find((folder) => folder.id === id)?.name ?? '')).join(', ')

export const phrase = (rule: Rule) =>
  conditions(rule)
    .map((pair) => pair.join(' '))
    .join(', ')

export const verb = (action: Action) => (action === 'folder' ? 'file' : action)

export const name = (action: Action, split: boolean) =>
  action === 'read' ? 'read & keep' : action === 'keep' && split ? 'keep unread' : action

export const past = {
  delete: 'deleted',
  archive: 'archived',
  folder: 'filed',
  keep: 'kept',
  read: 'marked read',
  unsubscribe: 'unsubscribed',
}

export const cap = (text: string) => text[0].toUpperCase() + text.slice(1)

export const evidence = ({ sure }: Cleanups['suggested'][number]) =>
  `Guesses this sure were right ${Math.floor(sure * 100)}% of the time on your swipes.`
