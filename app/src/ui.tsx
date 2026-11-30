import { Fragment, useState, type ReactNode } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { router } from 'expo-router'
import { StyleSheet } from 'react-native-unistyles'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Folder as FolderIcon, Plus, Search } from 'lucide-react-native'
import type { LucideIcon } from 'lucide-react-native'
import type { Action, Cleanups, Folder, Progress, Rule } from './api'
import { colors } from './theme'

export const count = (n: number) => n.toLocaleString('en-US')

export const day = (date: string) =>
  new Date(date).toLocaleDateString(
    'en-US',
    new Date(date).getFullYear() === new Date().getFullYear()
      ? { month: 'short', day: 'numeric' }
      : { month: 'short', year: 'numeric' },
  )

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
  ].filter((pair) => !!pair)

export const where = (ids: string[], folders: Folder[] = []) =>
  ids.map((id) => path(folders.find((folder) => folder.id === id)?.name ?? '')).join(', ')

export const phrase = (rule: Rule) =>
  conditions(rule)
    .map((pair) => pair.join(' '))
    .join(', ')

export const verb = (action: Action) => (action === 'folder' ? 'file' : action)

export const past = {
  delete: 'deleted',
  archive: 'archived',
  folder: 'filed',
  keep: 'kept',
  unsubscribe: 'unsubscribed',
}

export const cap = (text: string) => text[0].toUpperCase() + text.slice(1)

export const evidence = ({ action, agreed, seen }: Cleanups['suggested'][number]) =>
  `You ${past[action]} ${agreed === seen ? `all ${seen}` : `${agreed} of the ${seen}`} you've seen${action === 'folder' ? ' there' : ''}.`

export function Screen({
  back,
  right,
  onBack = router.back,
  children,
}: {
  back: string
  right?: ReactNode
  onBack?: () => void
  children: ReactNode
}) {
  return (
    <View style={styles.screen}>
      <View style={styles.bar}>
        <Pressable style={styles.back} onPress={onBack} accessibilityLabel="Back">
          <ChevronLeft size={20} color={colors.text} />
        </Pressable>
        <Text style={styles.where} numberOfLines={1}>
          {back}
        </Text>
        {right}
      </View>
      {children}
    </View>
  )
}

export const Title = ({ children }: { children: ReactNode }) => <Text style={styles.title}>{children}</Text>

export function Button({
  label,
  color = colors.text,
  outline,
  icon: Icon,
  disabled,
  onPress,
}: {
  label: string
  color?: string
  outline?: boolean
  icon?: LucideIcon
  disabled?: boolean
  onPress: () => void
}) {
  const ink = outline ? color : colors.background
  return (
    <Pressable
      style={[styles.button, outline ? styles.outline : { backgroundColor: color }, disabled && styles.off]}
      disabled={disabled}
      onPress={onPress}
    >
      {Icon && <Icon size={18} color={ink} />}
      <Text style={[styles.label, outline && styles.light, { color: ink }]}>{label}</Text>
    </Pressable>
  )
}

export function Tabs<T extends string>({
  options,
  value,
  color = colors.text,
  badges,
  onChange,
}: {
  options: readonly T[]
  value: T
  color?: string
  badges?: Partial<Record<T, number>>
  onChange: (value: T) => void
}) {
  return (
    <View style={styles.tabs}>
      {options.map((option) => (
        <Pressable
          key={option}
          style={[styles.tab, option === value && { backgroundColor: color }]}
          onPress={() => onChange(option)}
        >
          <Text style={[styles.tabtext, option === value && styles.dark]}>{option}</Text>
          {!!badges?.[option] && <Badge dark={option === value}>{badges[option]}</Badge>}
        </Pressable>
      ))}
    </View>
  )
}

export const Badge = ({ children, dark }: { children: ReactNode; dark?: boolean }) => (
  <Text style={[styles.badge, dark && styles.badgedark]}>{children}</Text>
)

export const Chips = ({ rule }: { rule: Rule }) => (
  <View style={styles.chips}>
    {conditions(rule).map(([name, value]) => (
      <Text key={name} style={styles.chip}>
        <Text style={styles.muted}>{name} </Text>
        {value}
      </Text>
    ))}
  </View>
)

type Row = { id: string; from: string; subject: string; date: string; snippet: string }

export function Mail({ email, wide }: { email: Row; wide?: boolean }) {
  return (
    <View style={styles.mail}>
      <View style={styles.mailtop}>
        <Text style={wide ? styles.sender : styles.subject} numberOfLines={1}>
          {wide ? email.from : email.subject}
        </Text>
        <Text style={styles.date}>{day(email.date)}</Text>
      </View>
      {wide && (
        <Text style={styles.subject} numberOfLines={1}>
          {email.subject}
        </Text>
      )}
      {wide && (
        <Text style={styles.sender} numberOfLines={1}>
          {email.snippet}
        </Text>
      )}
    </View>
  )
}

export const Sample = ({ emails, total, onAll }: { emails?: Row[]; total: number; onAll: () => void }) => (
  <View style={styles.sample}>
    {emails?.map((email) => (
      <Mail key={email.id} email={email} />
    ))}
    <Pressable style={styles.all} onPress={onAll}>
      <Text style={styles.alltext}>see all {count(total)}</Text>
      <ChevronRight size={16} color={colors.text} />
    </Pressable>
  </View>
)

export const Tick = ({ on, color = colors.folder }: { on: boolean; color?: string }) => (
  <View style={[styles.tick, on && { borderColor: color, backgroundColor: color }]}>
    {on && <Check size={14} color={colors.background} strokeWidth={3} />}
  </View>
)

export const Choice = ({
  label,
  on,
  color,
  onPress,
}: {
  label: string
  on: boolean
  color?: string
  onPress: () => void
}) => (
  <Pressable style={styles.choice} onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
    <Tick on={on} color={color} />
    <Text style={styles.choicetext}>{label}</Text>
  </Pressable>
)

export const Stat = ({
  color,
  label,
  value,
  muted,
}: {
  color: string
  label: string
  value: number
  muted?: boolean
}) => (
  <View style={styles.stat}>
    <View style={[styles.dot, { backgroundColor: color }]} />
    <Text style={[styles.statname, muted && styles.muted]}>{label}</Text>
    <Text style={[styles.statvalue, muted && styles.muted]}>{count(value)}</Text>
  </View>
)

export function Stats({ rows }: { rows: Progress }) {
  const sum = (action: Action) => rows.filter((row) => row.action === action).reduce((n, row) => n + row.count, 0)
  return (
    <>
      <Stat color={colors.delete} label="deleted" value={sum('delete')} />
      <Stat color={colors.archive} label="archived" value={sum('archive')} />
      <Stat color={colors.folder} label="filed in folders" value={sum('folder')} />
      <Stat color={colors.keep} label="kept in inbox" value={sum('keep')} />
    </>
  )
}

export function Quad({ width, height, lit }: { width: number; height: number; lit?: string }) {
  const tint = (zone: 'archive' | 'keep' | 'folder' | 'delete') => colors[zone] + (!lit || lit === zone ? '' : '4d')
  return (
    <View
      style={{
        width: 0,
        height: 0,
        borderTopWidth: height / 2,
        borderBottomWidth: height / 2,
        borderLeftWidth: width / 2,
        borderRightWidth: width / 2,
        borderTopColor: tint('archive'),
        borderRightColor: tint('keep'),
        borderBottomColor: tint('folder'),
        borderLeftColor: tint('delete'),
      }}
    />
  )
}

export function Find({
  value,
  onChange,
  onNew,
}: {
  value: string
  onChange: (text: string) => void
  onNew?: () => void
}) {
  return (
    <View style={styles.find}>
      <View style={styles.field}>
        <Search size={18} color={colors.muted} />
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={onChange}
          placeholder="find a folder"
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>
      {onNew && (
        <Pressable style={styles.new} onPress={onNew}>
          <Plus size={16} color={colors.text} />
          <Text style={styles.newtext}>new folder</Text>
        </Pressable>
      )}
    </View>
  )
}

export function FolderRow({
  name,
  depth = 0,
  open,
  icon: Icon = FolderIcon,
  color = colors.folder,
  right,
  onToggle,
  onPress,
}: {
  name: string
  depth?: number
  open?: boolean
  icon?: LucideIcon
  color?: string
  right?: ReactNode
  onToggle?: () => void
  onPress?: () => void
}) {
  const parts = name.split('/')
  return (
    <View style={[styles.folder, { paddingLeft: depth * 24 }]}>
      <Pressable style={styles.toggle} disabled={!onToggle} onPress={onToggle}>
        {onToggle &&
          (open ? <ChevronDown size={16} color={colors.muted} /> : <ChevronRight size={16} color={colors.muted} />)}
      </Pressable>
      <Pressable style={styles.entry} disabled={!onPress} onPress={onPress}>
        <Icon size={20} color={color} />
        <Text style={styles.name} numberOfLines={1}>
          <Text style={styles.parents}>{parts.slice(0, -1).map((part) => `${part} / `)}</Text>
          {parts.at(-1)}
        </Text>
        {right}
      </Pressable>
    </View>
  )
}

export function Tree({
  folders,
  find = '',
  right,
  onPress,
  onAdd,
}: {
  folders: Folder[]
  find?: string
  right: (folder: Folder) => ReactNode
  onPress: (folder: Folder) => void
  onAdd?: (folder: Folder) => void
}) {
  const [open, setOpen] = useState<string[]>([])
  const key = (folder: Folder) => folder.name.replaceAll('/', '\u0000')
  return folders
    .toSorted((a, b) => key(a).localeCompare(key(b)))
    .map((folder) => {
      const above = folders.filter((other) => folder.name.startsWith(`${other.name}/`))
      const parent = Math.max(0, ...above.map((other) => other.name.length + 1))
      if (find ? !folder.name.toLowerCase().includes(find.toLowerCase()) : above.some((a) => !open.includes(a.id)))
        return null
      return (
        <Fragment key={folder.id}>
          <FolderRow
            name={find ? folder.name : folder.name.slice(parent)}
            depth={find ? 0 : above.length}
            open={open.includes(folder.id)}
            right={right(folder)}
            onPress={() => onPress(folder)}
            onToggle={
              !find && folders.some((other) => other.name.startsWith(`${folder.name}/`))
                ? () => setOpen(open.includes(folder.id) ? open.filter((id) => id !== folder.id) : [...open, folder.id])
                : undefined
            }
          />
          {onAdd && open.includes(folder.id) && (
            <FolderRow name="new folder" depth={above.length + 1} icon={Plus} onPress={() => onAdd(folder)} />
          )}
        </Fragment>
      )
    })
}

const styles = StyleSheet.create((theme, rt) => ({
  screen: {
    flex: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: rt.insets.top + 9,
    paddingBottom: Math.max(rt.insets.bottom, rt.insets.ime) + 12,
    backgroundColor: theme.colors.background,
  },
  bar: { flexDirection: 'row', alignItems: 'center', height: 44 },
  back: { width: 44, height: 44, marginLeft: -14, alignItems: 'center', justifyContent: 'center' },
  where: { flex: 1, fontSize: 14, color: theme.colors.muted },
  title: { fontSize: 26, lineHeight: 32, fontWeight: '800', letterSpacing: -0.26, color: theme.colors.text },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 56,
    paddingHorizontal: 8,
    borderRadius: 18,
  },
  outline: { borderWidth: 1, borderColor: theme.colors.edge },
  off: { opacity: 0.4 },
  label: { fontSize: 17, fontWeight: '800' },
  light: { fontSize: 15, fontWeight: '700' },
  tabs: {
    flexDirection: 'row',
    gap: 4,
    height: 52,
    padding: 4,
    borderRadius: 14,
    backgroundColor: theme.colors.card,
  },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 10 },
  tabtext: { fontSize: 15, fontWeight: '700', color: theme.colors.soft },
  dark: { color: theme.colors.background },
  badge: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    overflow: 'hidden',
    borderRadius: 9,
    backgroundColor: theme.colors.text,
    color: theme.colors.background,
    fontSize: 11,
    lineHeight: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  badgedark: { backgroundColor: theme.colors.background, color: theme.colors.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    overflow: 'hidden',
    borderRadius: 8,
    backgroundColor: theme.colors.line,
    color: theme.colors.text,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  muted: { color: theme.colors.muted },
  mail: { gap: 2, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: theme.colors.line },
  mailtop: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  subject: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: '600', color: theme.colors.text },
  sender: { flexShrink: 1, fontSize: 13, lineHeight: 18, color: theme.colors.muted },
  date: { flexShrink: 0, fontSize: 13, lineHeight: 20, color: theme.colors.muted },
  sample: { marginVertical: 14, borderTopWidth: 1, borderTopColor: theme.colors.line },
  all: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 44 },
  alltext: { fontSize: 14, fontWeight: '700', color: theme.colors.text },
  tick: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: theme.colors.faint,
    borderRadius: 7,
  },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44 },
  choicetext: { flex: 1, fontSize: 14, color: theme.colors.text },
  stat: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 44 },
  dot: { width: 14, height: 14, borderRadius: 4 },
  statname: { flex: 1, fontSize: 16, fontWeight: '600', color: theme.colors.text },
  statvalue: { fontSize: 16, fontWeight: '600', color: theme.colors.text },
  find: { flexDirection: 'row', gap: 8 },
  field: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: theme.colors.card,
  },
  input: { flex: 1, minWidth: 0, padding: 0, fontSize: 16, color: theme.colors.text },
  new: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: theme.colors.card,
  },
  newtext: { fontSize: 15, fontWeight: '700', color: theme.colors.text },
  folder: { flexDirection: 'row', alignItems: 'center', height: 46 },
  toggle: { width: 44, height: 44, marginLeft: -14, alignItems: 'center', justifyContent: 'center' },
  entry: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, height: 46 },
  name: { flex: 1, fontSize: 16, fontWeight: '600', color: theme.colors.text },
  parents: { fontWeight: '400', color: theme.colors.muted },
}))
