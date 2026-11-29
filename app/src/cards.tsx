import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { router } from 'expo-router'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { StyleSheet } from 'react-native-unistyles'
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronRight,
  Folder,
  Layers,
  MailOpen,
  Undo2,
  WifiOff,
} from 'lucide-react-native'
import { folders, group, progress, useSweep, type Cleanups } from './api'
import { Header, sorts, Stage, type Head } from './stage'
import { Button, cap, Chips, Choice, count, evidence, Mail, path, Quad, Stats, verb } from './ui'
import { colors } from './theme'

const lessons = [
  {
    action: 'delete',
    icon: ArrowLeft,
    title: 'Swipe left to delete',
    text: "It goes to Gmail's trash and stays there for 30 days.",
  },
  {
    action: 'keep',
    icon: ArrowRight,
    title: 'Swipe right to keep',
    text: "It stays in your inbox and won't come up again.",
  },
  {
    action: 'archive',
    icon: ArrowUp,
    title: 'Swipe up to archive',
    text: 'It leaves your inbox but stays in Gmail, under All Mail.',
  },
  {
    action: 'folder',
    icon: ArrowDown,
    title: 'Swipe down to file it',
    text: 'It moves into a folder. Your folders are your Gmail labels.',
  },
  {
    action: 'unsubscribe',
    icon: ArrowDownLeft,
    title: 'Swipe to the corner to unsubscribe',
    text: 'The sender is asked to stop emailing you. The corner is faded when an email has no unsubscribe link.',
  },
] as const

const tips = [
  [MailOpen, 'Tap a card to read it.'],
  [Undo2, "Tap undo to take a swipe back. Unsubscribing can't be undone."],
  [Folder, 'The folder button holds your progress, folders and cleanups.'],
] as const

export function Intro({ left, onStart, onSkip }: { left: number; onStart: () => void; onSkip: () => void }) {
  return (
    <View style={[styles.screen, styles.padded]}>
      <Text style={[styles.lead, styles.muted]}>You have</Text>
      <Text style={styles.huge}>{count(left)}</Text>
      <Text style={styles.lead}>emails in your inbox.</Text>
      <Text style={[styles.text, styles.gap]}>
        You sort 100 at a time. swipemail learns from them and offers to clear the rest in bulk.
      </Text>
      <View style={styles.grow} />
      <Button label="show me how" onPress={onStart} />
      <Pressable style={styles.skip} onPress={onSkip}>
        <Text style={styles.text}>skip</Text>
      </Pressable>
    </View>
  )
}

export function Lesson({ step, left, onDone }: { step: number; left: number; onDone: () => void }) {
  const { action, icon: Icon, title, text } = lessons[step - 1]
  return (
    <Stage
      id={action}
      head={{ left, note: `practice ${step} of 5`, part: step / 5, bare: true }}
      lit={action}
      reach={[action]}
      onSwipe={onDone}
    >
      <View style={[styles.card, styles.centered]}>
        <View style={[styles.tile, { backgroundColor: colors[action] }]}>
          <Icon size={32} color={colors.background} />
        </View>
        <Text style={[styles.big, styles.gap]}>{title}</Text>
        <Text style={styles.text}>{text}</Text>
      </View>
    </Stage>
  )
}

export function Tips({ head, onDone }: { head: Head; onDone: () => void }) {
  return (
    <Stage id="tips" head={head} reach={sorts} onSwipe={onDone}>
      <View style={styles.card}>
        <Text style={styles.big}>Before you start</Text>
        {tips.map(([Icon, text]) => (
          <View key={text} style={styles.tip}>
            <Icon size={22} color={colors.text} />
            <Text style={styles.tiptext}>{text}</Text>
          </View>
        ))}
        <View style={styles.grow} />
        <Text style={styles.start}>Swipe to start.</Text>
      </View>
    </Stage>
  )
}

export function Bulk({ bulk, head }: { bulk: Cleanups['suggested'][number]; head: Head }) {
  const sweep = useSweep()
  const names = useQuery(folders).data
  const rule = { from: bulk.from }
  const sample = useInfiniteQuery(group({ rule })).data?.pages[0].emails.slice(0, 3)
  const filing = bulk.action === 'folder'
  const [extra, setExtra] = useState(filing)
  const pick = () =>
    router.push({ pathname: '/pick', params: { rule: JSON.stringify(rule), count: bulk.count, future: `${extra}` } })
  const run = (action: (typeof sorts)[number]) =>
    action === 'folder' && !filing
      ? pick()
      : sweep.mutate({
          action,
          rule,
          folders: action === 'folder' ? bulk.folders : [],
          unsubscribe: !filing && extra,
          future: action === 'folder' && extra,
        })
  return (
    <Stage id={bulk.from} head={head} lit={bulk.action} reach={sorts} hold={filing ? [] : ['folder']} all onSwipe={run}>
      <View style={[styles.band, { backgroundColor: colors[bulk.action] }]}>
        <Layers size={16} color={colors.background} />
        <Text style={styles.bandtext}>bulk cleanup</Text>
      </View>
      <View style={styles.bulk}>
        <Text style={styles.verb}>{cap(verb(bulk.action))} all</Text>
        <Text style={styles.total}>{count(bulk.count)}</Text>
        <View style={styles.what}>
          <Text style={styles.verb}>emails</Text>
          <Chips rule={rule} />
        </View>
        {filing && (
          <Pressable style={styles.target} onPress={pick}>
            <Folder size={20} color={colors.text} />
            <Text style={styles.targettext} numberOfLines={1}>
              in {bulk.folders.map((id) => path(names?.find((folder) => folder.id === id)?.name ?? '')).join(', ')}
            </Text>
            <Text style={styles.muted}>change</Text>
          </Pressable>
        )}
        <Text style={styles.evidence}>{evidence(bulk)}</Text>
        <View style={styles.sample}>
          {sample?.map((email) => (
            <Mail key={email.id} email={email} />
          ))}
          <Pressable
            style={styles.all}
            onPress={() =>
              router.push({ pathname: '/group', params: { rule: JSON.stringify(rule), action: bulk.action } })
            }
          >
            <Text style={styles.alltext}>see all {count(bulk.count)}</Text>
            <ChevronRight size={16} color={colors.text} />
          </Pressable>
        </View>
        <View style={styles.grow} />
        {(filing || bulk.unsubscribe) && (
          <Choice
            label={filing ? 'Send new mail like this here too' : 'Unsubscribe from this sender too'}
            on={extra}
            color={colors[bulk.action]}
            onPress={() => setExtra(!extra)}
          />
        )}
        <View style={styles.buttons}>
          <View style={styles.grow}>
            <Button label="later" outline onPress={() => sweep.mutate({ action: bulk.action, rule, later: true })} />
          </View>
          <View style={styles.wide}>
            <Button label={`${verb(bulk.action)} all`} color={colors[bulk.action]} onPress={() => run(bulk.action)} />
          </View>
        </View>
      </View>
    </Stage>
  )
}

export function Round({ left, round, onNext }: { left: number; round: number; onNext: () => void }) {
  const rows = useQuery(progress).data?.filter((row) => row.round === round) ?? []
  const sum = (key: 'count' | 'cleanups', unsubscribes: boolean) =>
    rows.filter((row) => (row.action === 'unsubscribe') === unsubscribes).reduce((n, row) => n + row[key], 0)
  return (
    <View style={styles.screen}>
      <Header left={left} note="100 of 100" part={1} />
      <View style={styles.padded}>
        <Text style={styles.huge}>{count(sum('count', false))}</Text>
        <Text style={[styles.lead, styles.muted]}>emails sorted in round {round}</Text>
        <View style={styles.gap}>
          <Stats rows={rows} />
        </View>
        <Text style={[styles.evidence, styles.muted]}>
          {sum('cleanups', false)} bulk cleanups, {sum('count', true)} unsubscribes
        </Text>
        <View style={styles.grow} />
        <Button label="next 100" onPress={onNext} />
      </View>
    </View>
  )
}

export function CaughtUp() {
  const rows = useQuery(progress).data ?? []
  const sorted = rows.filter((row) => row.action !== 'unsubscribe').reduce((n, row) => n + row.count, 0)
  return (
    <View style={styles.screen}>
      <Header left={0} />
      <View style={styles.padded}>
        <View style={styles.logo}>
          <Quad width={132} height={132} />
          <View style={styles.done}>
            <Check size={30} color={colors.text} />
          </View>
        </View>
        <Text style={[styles.big, styles.gap]}>You're all caught up.</Text>
        <Text style={styles.text}>{count(sorted)} emails sorted. New mail shows up here.</Text>
      </View>
    </View>
  )
}

export function Offline({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={[styles.screen, styles.padded]}>
      <View style={styles.grow} />
      <View style={[styles.tile, { backgroundColor: colors.card }]}>
        <WifiOff size={30} color={colors.text} />
      </View>
      <Text style={[styles.big, styles.gap]}>Can't reach Gmail</Text>
      <View style={styles.grow} />
      <Button label="try again" onPress={onRetry} />
    </View>
  )
}

const styles = StyleSheet.create((theme, rt) => ({
  screen: {
    flex: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    backgroundColor: theme.colors.background,
  },
  padded: { flex: 1, paddingHorizontal: 28, paddingTop: rt.insets.top + 56, paddingBottom: rt.insets.bottom + 28 },
  grow: { flex: 1 },
  wide: { flex: 2 },
  gap: { marginTop: 22 },
  muted: { color: theme.colors.muted },
  lead: { fontSize: 22, lineHeight: 29, fontWeight: '700', color: theme.colors.text },
  huge: { fontSize: 88, lineHeight: 96, fontWeight: '900', letterSpacing: -3.5, color: theme.colors.text },
  big: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.28, color: theme.colors.text },
  text: { marginTop: 12, fontSize: 17, lineHeight: 26, color: theme.colors.soft },
  skip: { height: 48, alignItems: 'center' },
  card: { flex: 1, paddingTop: 24, paddingHorizontal: 20, paddingBottom: 20 },
  centered: { justifyContent: 'center' },
  tile: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  tip: { flexDirection: 'row', gap: 14, marginTop: 20 },
  tiptext: { flex: 1, fontSize: 17, lineHeight: 24, fontWeight: '700', color: theme.colors.text },
  start: {
    overflow: 'hidden',
    borderRadius: 16,
    backgroundColor: theme.colors.line,
    color: theme.colors.text,
    fontSize: 16,
    lineHeight: 52,
    fontWeight: '700',
    textAlign: 'center',
  },
  band: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 20 },
  bandtext: { fontSize: 13, fontWeight: '800', color: theme.colors.background },
  bulk: { flex: 1, paddingTop: 14, paddingHorizontal: 20, paddingBottom: 20 },
  verb: { fontSize: 18, lineHeight: 28, fontWeight: '700', color: theme.colors.text },
  total: { fontSize: 68, lineHeight: 72, fontWeight: '900', letterSpacing: -2, color: theme.colors.text },
  what: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  target: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    marginTop: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: theme.colors.edge,
    borderRadius: 14,
  },
  targettext: { flex: 1, fontSize: 15, fontWeight: '600', color: theme.colors.text },
  evidence: { marginTop: 10, fontSize: 15, lineHeight: 22, color: theme.colors.soft },
  sample: { marginTop: 12, borderTopWidth: 1, borderTopColor: theme.colors.line },
  all: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 44 },
  alltext: { fontSize: 14, fontWeight: '700', color: theme.colors.text },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 4 },
  logo: { width: 132, height: 132, overflow: 'hidden', borderRadius: 34 },
  done: {
    position: 'absolute',
    top: 36,
    left: 36,
    width: 60,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 30,
    backgroundColor: theme.colors.background,
  },
}))
