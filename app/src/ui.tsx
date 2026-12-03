import { Fragment, useState, type ReactNode } from 'react'
import { ActivityIndicator, PixelRatio, Pressable, Text, TextInput, View } from 'react-native'
import { router } from 'expo-router'
import { StyleSheet } from 'react-native-unistyles'
import Svg, { Polygon } from 'react-native-svg'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Folder as FolderIcon,
  Layers,
  Plus,
  Search,
} from 'lucide-react-native'
import type { LucideIcon } from 'lucide-react-native'
import type { Folder, Progress, Row, Rule } from './api'
import { conditions, count, day, flip, tally } from './util'
import { colors, page } from './theme'

export function Screen({
  back,
  title,
  action,
  onBack = router.back,
  onAction,
  children,
}: {
  back?: string
  title?: string
  action?: string
  onBack?: () => void
  onAction?: () => void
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
          {title && <Text style={styles.here}> / {title}</Text>}
        </Text>
        {action && (
          <Text style={styles.action} onPress={onAction}>
            {action}
          </Text>
        )}
      </View>
      {children}
    </View>
  )
}

export const Sheet = ({ children, below }: { children: ReactNode; below?: ReactNode }) => (
  <View style={styles.frame}>
    <View style={styles.sheet}>{children}</View>
    {below}
  </View>
)

export const Loading = () => <ActivityIndicator style={styles.loading} size="large" color={colors.text} />

export const Title = ({ children }: { children: ReactNode }) => <Text style={styles.title}>{children}</Text>

export function Button({
  label,
  color = colors.text,
  outline,
  icon: Icon,
  disabled,
  busy,
  onPress,
}: {
  label: string
  color?: string
  outline?: boolean
  icon?: LucideIcon
  disabled?: boolean
  busy?: boolean
  onPress: () => void
}) {
  const ink = outline ? color : colors.background
  return (
    <Pressable
      style={[styles.button, outline ? styles.outline : { backgroundColor: color }, disabled && styles.off]}
      disabled={disabled || busy}
      onPress={onPress}
    >
      {busy ? <ActivityIndicator color={ink} /> : Icon && <Icon size={18} color={ink} />}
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

export const Band = ({
  color,
  ink = colors.background,
  children,
}: {
  color: string
  ink?: string
  children?: ReactNode
}) => (
  <View style={[styles.band, { backgroundColor: color }]}>
    <Layers size={16} color={ink} />
    <Text style={[styles.bandtext, { color: ink }]}>bulk cleanup</Text>
    {children}
  </View>
)

export const Avatar = ({ name, size, font, quiet }: { name?: string; size: number; font: number; quiet?: boolean }) => (
  <Text
    style={[
      styles.avatar,
      quiet && styles.quiet,
      { width: size, height: size, borderRadius: size / 2, fontSize: font, lineHeight: size },
    ]}
  >
    {name?.[0]}
  </Text>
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

export const tall = 27 + 58 * PixelRatio.getFontScale()

export function Mail({ email, wide }: { email?: Row; wide?: boolean }) {
  if (!email)
    return (
      <View style={[styles.mail, styles.ghost]}>
        <View style={[styles.bone, styles.short]} />
        <View style={styles.bone} />
      </View>
    )
  return (
    <Pressable
      style={styles.mail}
      disabled={!wide}
      onPress={() => router.push({ pathname: '/email', params: { id: email.id } })}
    >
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
    </Pressable>
  )
}

export const Sample = ({ emails, total, onAll }: { emails?: Row[]; total: number; onAll: () => void }) => (
  <View style={styles.sample}>
    <View style={styles.fit}>
      {emails?.map((email) => (
        <Mail key={email.id} email={email} />
      ))}
    </View>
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
    <Text style={[styles.name, muted && styles.muted]}>{label}</Text>
    <Text style={[styles.statvalue, muted && styles.muted]}>{count(value)}</Text>
  </View>
)

export const Stats = ({ rows }: { rows: Progress }) => (
  <>
    <Stat color={colors.delete} label="deleted" value={tally(rows, 'delete')} />
    <Stat color={colors.archive} label="archived" value={tally(rows, 'archive')} />
    <Stat color={colors.folder} label="filed in folders" value={tally(rows, 'folder')} />
    <Stat color={colors.keep} label="kept in inbox" value={tally(rows, 'keep') + tally(rows, 'read')} />
  </>
)

export function Quad({
  width,
  height,
  lit,
  quiet,
  split,
}: {
  width: number
  height: number
  lit?: string
  quiet?: boolean
  split?: boolean
}) {
  return (
    <Svg width={width} height={height}>
      {(
        [
          ['unsubscribe', [0, 0, width, 0]],
          ['keep', [width, 0, width, split ? height / 2 : height]],
          ...(split ? ([['read', [width, height / 2, width, height]]] as const) : []),
          ['delete', [0, height, 0, 0]],
          ['archive', [0, height, width / 2, height]],
          ['folder', [width, height, width / 2, height]],
        ] as const
      ).map(([zone, edge]) => (
        <Polygon
          key={zone}
          points={`${width / 2},${height / 2} ${edge}`}
          fill={colors[zone]}
          opacity={(lit && lit !== zone) || (quiet && zone === 'unsubscribe') ? 0.3 : 1}
        />
      ))}
    </Svg>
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
      <View style={[styles.pill, styles.field]}>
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
        <Pressable style={[styles.pill, styles.new]} onPress={onNew}>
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
      <Pressable style={styles.entry} disabled={!onPress} onPress={onPress}>
        <Icon size={20} color={color} />
        <Text style={styles.foldername} numberOfLines={1}>
          <Text style={styles.parents}>{parts.slice(0, -1).map((part) => `${part} / `)}</Text>
          {parts.at(-1)}
        </Text>
      </Pressable>
      {onToggle && (
        <Pressable style={styles.toggle} onPress={onToggle} accessibilityLabel={open ? 'Close folder' : 'Open folder'}>
          {open ? <ChevronDown size={18} color={colors.muted} /> : <ChevronRight size={18} color={colors.muted} />}
        </Pressable>
      )}
      <Pressable style={styles.rest} disabled={!onPress} onPress={onPress}>
        {right}
      </Pressable>
    </View>
  )
}

export function Tree({
  folders,
  find,
  right,
  onPress,
  onAdd,
}: {
  folders: Folder[]
  find: string
  right: (folder: Folder) => ReactNode
  onPress: (folder: Folder) => void
  onAdd?: (folder: Folder) => void
}) {
  const [open, setOpen] = useState<string[]>([])
  const key = (folder: Folder) => folder.name.replaceAll('/', '\t')
  return [...folders]
    .sort((a, b) => key(a).localeCompare(key(b)))
    .map((folder) => {
      const above = folders.filter((other) => folder.name.startsWith(`${other.name}/`))
      if (find ? !folder.name.toLowerCase().includes(find.toLowerCase()) : above.some((a) => !open.includes(a.id)))
        return null
      return (
        <Fragment key={folder.id}>
          <FolderRow
            name={find ? folder.name : folder.name.slice(Math.max(0, ...above.map((other) => other.name.length + 1)))}
            depth={find ? 0 : above.length}
            open={open.includes(folder.id)}
            right={right(folder)}
            onPress={() => onPress(folder)}
            onToggle={
              !find && folders.some((other) => other.name.startsWith(`${folder.name}/`))
                ? () => setOpen(flip(open, folder.id))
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
    ...page,
    paddingHorizontal: 20,
    paddingTop: rt.insets.top + 9,
    paddingBottom: Math.max(rt.insets.bottom, rt.insets.ime) + 12,
  },
  bar: { flexDirection: 'row', alignItems: 'center', height: 44 },
  back: { width: 44, height: 44, marginLeft: -14, alignItems: 'center', justifyContent: 'center' },
  where: { flex: 1, fontSize: 14, color: theme.colors.muted },
  here: { fontWeight: '700', color: theme.colors.text },
  action: { paddingLeft: 12, fontSize: 15, lineHeight: 44, fontWeight: '700', color: theme.colors.text },
  frame: { ...page, paddingTop: rt.insets.top + 9, paddingHorizontal: 12, paddingBottom: rt.insets.bottom + 12 },
  sheet: {
    flex: 1,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 24,
    backgroundColor: theme.colors.card,
  },
  loading: { flex: 1 },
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
  tabs: { flexDirection: 'row', gap: 4, height: 52, padding: 4, borderRadius: 14, backgroundColor: theme.colors.card },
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
  band: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingLeft: 20, paddingRight: 4 },
  bandtext: { flex: 1, fontSize: 13, fontWeight: '800' },
  avatar: {
    overflow: 'hidden',
    backgroundColor: theme.colors.text,
    color: theme.colors.background,
    fontWeight: '800',
    textAlign: 'center',
    textTransform: 'uppercase',
  },
  quiet: { backgroundColor: theme.colors.line, color: theme.colors.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, maxWidth: '100%' },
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
  mail: { width: '100%', gap: 2, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: theme.colors.line },
  ghost: { height: tall, justifyContent: 'center', gap: 12 },
  bone: { height: 10, borderRadius: 5, backgroundColor: theme.colors.line },
  short: { width: '45%' },
  mailtop: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  subject: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: '600', color: theme.colors.text },
  sender: { flexShrink: 1, fontSize: 13, lineHeight: 18, color: theme.colors.muted },
  date: { flexShrink: 0, fontSize: 13, lineHeight: 20, color: theme.colors.muted },
  sample: { flex: 1, marginVertical: 14, borderTopWidth: 1, borderTopColor: theme.colors.line },
  fit: { flex: 1, flexWrap: 'wrap', overflow: 'hidden' },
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
  stat: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 44 },
  dot: { width: 14, height: 14, borderRadius: 4 },
  statvalue: { fontSize: 16, fontWeight: '600', color: theme.colors.text },
  find: { flexDirection: 'row', gap: 8 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: theme.colors.card,
  },
  field: { flex: 1, gap: 10 },
  input: { flex: 1, minWidth: 0, padding: 0, fontSize: 16, color: theme.colors.text },
  new: { gap: 6 },
  newtext: { fontSize: 15, fontWeight: '700', color: theme.colors.text },
  folder: { flexDirection: 'row', alignItems: 'center', height: 46 },
  entry: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 10, height: 46 },
  toggle: { width: 40, height: 46, alignItems: 'center', justifyContent: 'center' },
  rest: { flex: 1, minWidth: 44, height: 46, alignItems: 'flex-end', justifyContent: 'center' },
  foldername: { flexShrink: 1, fontSize: 16, fontWeight: '600', color: theme.colors.text },
  name: { flex: 1, fontSize: 16, fontWeight: '600', color: theme.colors.text },
  parents: { fontWeight: '400', color: theme.colors.muted },
}))
