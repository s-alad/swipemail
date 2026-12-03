import { useState, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from 'react-native'
import { router } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { useQuery } from '@tanstack/react-query'
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler'
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  type SharedValue,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { StyleSheet } from 'react-native-unistyles'
import { Archive, BellOff, Check, CheckCheck, Folder, Trash2 } from 'lucide-react-native'
import { cleanups, type Action } from './api'
import { Badge, Quad } from './ui'
import { count, name, verb } from './util'
import { colors, page } from './theme'

const zones = ['read', 'folder', null, 'archive', 'delete', null, 'unsubscribe', 'keep'] as const

export const icons = {
  keep: Check,
  read: CheckCheck,
  folder: Folder,
  unsubscribe: BellOff,
  delete: Trash2,
  archive: Archive,
}

const pull = { mass: 1, stiffness: 300, damping: 20 }
const bounce = { mass: 1, stiffness: 200, damping: 15 }

const sector = (x: number, y: number) => {
  'worklet'
  const turn = Math.atan2(y, x) / (Math.PI / 4)
  if (turn >= 0) return turn < 1 ? 0 : turn < 2 ? 1 : turn < 3.5 ? 3 : 4
  return turn >= -1.5 ? 7 : (Math.round(turn) + 8) % 8
}

const zoned = (i: number, split: boolean) => {
  'worklet'
  return i === 0 && !split ? 'keep' : zones[i]
}

const axis = (i: number, split: boolean) => {
  'worklet'
  return ((i === 0 && split ? 0.5 : i) * Math.PI) / 4
}

type Words = Partial<Record<Action, string>>

const word = (action: Action, split: boolean, all?: boolean, words?: Words) =>
  (words ? (words[action] ?? '') : all ? `${verb(action)} all` : name(action, split)).toUpperCase()

export type Head = { left: number; note?: string; part?: number; bare?: boolean; status?: ReactNode }

type Props<T extends Action> = {
  head: Head
  reach: readonly T[]
  hold?: readonly T[]
  lit?: Action
  split?: boolean
  all?: boolean
  words?: Words
  onSwipe: (action: T) => void
  onTap?: () => void
  children: ReactNode
}

export function Stage<T extends Action>({ id, ...props }: Props<T> & { id: string }) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  const can = props.reach.some((action) => action === 'unsubscribe')
  const split = props.split ?? props.reach.some((action) => action === 'read')
  const ink = (action: Action) => ({
    color: (!props.lit || props.lit === action) && (can || action !== 'unsubscribe') ? colors.background : colors.text,
  })
  return (
    <View style={styles.screen}>
      <Header {...props.head} />
      <View style={styles.stage} onLayout={(e) => setSize(e.nativeEvent.layout)}>
        <Quad {...size} lit={props.lit} quiet={!can} split={split} />
        {!props.all && <Text style={[styles.edge, styles.up, ink('unsubscribe')]}>UNSUBSCRIBE</Text>}
        <Text style={[styles.edge, styles.down, styles.west, ink('archive')]} numberOfLines={1}>
          {word('archive', split, props.all, props.words)}
        </Text>
        <Text style={[styles.edge, styles.down, styles.east, ink('folder')]} numberOfLines={1}>
          {word('folder', split, props.all, props.words)}
        </Text>
        <View style={[styles.side, styles.west]}>
          <Text style={[styles.edge, styles.turned, ink('delete')]}>
            {word('delete', split, props.all, props.words)}
          </Text>
        </View>
        <View style={[styles.side, styles.east, split && styles.halves]}>
          <Text style={[styles.edge, styles.turn, ink('keep')]}>{word('keep', split, props.all, props.words)}</Text>
          {split && (
            <Text style={[styles.edge, styles.turn, ink('read')]}>{word('read', split, props.all, props.words)}</Text>
          )}
        </View>
        {props.all && <View style={[styles.sliver, styles.far]} />}
        {props.all && <View style={styles.sliver} />}
      </View>
      <Swipe key={id} {...props} split={split} />
    </View>
  )
}

function Swipe<T extends Action>({
  head,
  reach,
  hold = [],
  split = false,
  all,
  words,
  onSwipe,
  onTap,
  children,
}: Props<T>) {
  const { width, height } = useWindowDimensions()
  const x = useSharedValue(0)
  const y = useSharedValue(0)
  const ox = useSharedValue(0)
  const oy = useSharedValue(0)
  const hover = useSharedValue(-1)
  const zone = useSharedValue(-1)
  const near = useDerivedValue(() => Math.min(Math.hypot(x.get(), y.get()) / 100, 1))

  const pan = usePanGesture({
    onUpdate: (e) => {
      x.set(e.translationX)
      y.set(e.translationY)
      const i = sector(e.translationX, e.translationY)
      const angle = axis(i, split)
      const along = (e.translationX * Math.cos(angle) + e.translationY * Math.sin(angle)) * 0.75 + 50
      hover.set(reach.some((action) => action === zoned(i, split)) ? i : -1)
      const next = Math.hypot(e.translationX, e.translationY) > (zone.get() === i ? 70 : 100) ? hover.get() : -1
      ox.set(withSpring(next < 0 ? 0 : Math.cos(angle) * along - e.translationX * 0.75, pull))
      oy.set(withSpring(next < 0 ? 0 : Math.sin(angle) * along - e.translationY * 0.75, pull))
      if (next === zone.get()) return
      zone.set(next)
      scheduleOnRN(Haptics.impactAsync, Haptics.ImpactFeedbackStyle[next < 0 ? 'Light' : 'Medium'])
    },
    onDeactivate: (e) => {
      const flick = sector(e.velocityX, e.velocityY)
      const fast = Math.hypot(e.velocityX, e.velocityY) > 800 && hover.get() === flick && near.get() > 0.3
      const i = zone.get() >= 0 ? zone.get() : fast ? flick : -1
      const action = reach.find((action) => action === zoned(i, split))
      if (action) scheduleOnRN(Haptics.impactAsync, Haptics.ImpactFeedbackStyle.Heavy)
      if (action && !hold.includes(action)) {
        const out = { duration: 260, easing: Easing.out(Easing.cubic) }
        const angle = axis(i, split)
        hover.set(i)
        x.set(withTiming(x.get() + Math.round(Math.cos(angle)) * width * 1.4, out, () => scheduleOnRN(onSwipe, action)))
        y.set(withTiming(y.get() + Math.round(Math.sin(angle)) * height, out))
        return
      }
      if (action) scheduleOnRN(onSwipe, action)
      hover.set(-1)
      zone.set(-1)
      x.set(withSpring(0, { ...bounce, velocity: e.velocityX }))
      y.set(withSpring(0, { ...bounce, velocity: e.velocityY }))
      ox.set(withSpring(0, bounce))
      oy.set(withSpring(0, bounce))
    },
  })
  const tap = useTapGesture({ enabled: !!onTap, runOnJS: true, onActivate: onTap })

  const paint = useAnimatedStyle(() => ({
    backgroundColor: colors[zoned(hover.get(), split) ?? 'keep'],
    opacity: hover.get() < 0 ? 0 : near.get(),
  }))
  const moving = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.get() + ox.get() },
      { translateY: y.get() + oy.get() },
      { rotate: `${(x.get() + ox.get()) / 18}deg` },
      { scale: 1 - Math.min(Math.hypot(x.get(), y.get()) / 260, 1) * 0.4 },
    ],
  }))

  return (
    <>
      <Animated.View style={[styles.paint, paint]} pointerEvents="none">
        <Header {...head} dark />
        {reach.map((action) => (
          <Mark
            key={action}
            action={action}
            label={word(action, split, all, words)}
            split={split}
            hover={hover}
            zone={zone}
          />
        ))}
      </Animated.View>
      <GestureDetector gesture={useCompetingGestures(pan, tap)}>
        <Animated.View entering={FadeIn.duration(160)} style={[styles.card, all && styles.lower, moving]}>
          {children}
        </Animated.View>
      </GestureDetector>
    </>
  )
}

function Mark({
  action,
  label,
  split,
  hover,
  zone,
}: {
  action: Action
  label: string
  split: boolean
  hover: SharedValue<number>
  zone: SharedValue<number>
}) {
  const Icon = icons[action]
  const style = useAnimatedStyle(() => ({
    opacity: zoned(hover.get(), split) === action ? 1 : 0,
    transform: [{ scale: withSpring(zoned(zone.get(), split) === action ? 1 : 0.8, pull) }],
  }))
  return (
    <Animated.View style={[['folder', 'archive', 'read'].includes(action) ? styles.high : styles.low, style]}>
      <Icon size={40} color={colors.background} />
      <Text style={[styles.mark, label.length > 7 && styles.long]}>{label}</Text>
      {action === 'unsubscribe' && <Text style={styles.warn}>Can't be undone.</Text>}
    </Animated.View>
  )
}

export function Status({
  action,
  text,
  busy,
  onUndo,
}: {
  action: Action
  text: string
  busy?: boolean
  onUndo?: () => void
}) {
  const Icon = icons[action]
  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      exiting={FadeOut.duration(300)}
      style={[styles.status, { backgroundColor: colors[action] }]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={colors.background} />
      ) : (
        <Icon size={16} color={colors.background} strokeWidth={2.4} />
      )}
      <Text style={styles.statustext} numberOfLines={1}>
        {text}
      </Text>
      {onUndo && (
        <Pressable hitSlop={12} onPress={onUndo}>
          <Text style={styles.undo}>undo</Text>
        </Pressable>
      )}
    </Animated.View>
  )
}

export function Header({ left, note, part = 0, bare, dark, status }: Head & { dark?: boolean }) {
  const waiting = useQuery(cleanups).data?.suggested.length
  const ink = { color: dark ? colors.background : colors.text }
  return (
    <View style={styles.header}>
      <View style={styles.top}>
        <Text style={[styles.left, ink]}>{count(left)}</Text>
        <Text style={[styles.unit, dark && ink]}>emails to sort</Text>
        {!bare && (
          <Pressable
            style={[styles.hub, dark && styles.tinted]}
            onPress={() => router.push('/hub')}
            accessibilityLabel="Progress, folders and cleanups"
          >
            <Folder size={20} color={ink.color} />
            {!!waiting && (
              <View style={styles.waiting}>
                <Badge dark={dark}>{waiting}</Badge>
              </View>
            )}
          </Pressable>
        )}
      </View>
      {note && (
        <View style={styles.round}>
          <Text style={[styles.note, ink]}>{note}</Text>
          <View style={styles.bar}>
            <View style={[styles.track, dark && styles.tinted]}>
              <View style={{ width: `${part * 100}%`, height: 6, borderRadius: 3, backgroundColor: ink.color }} />
            </View>
            {!dark && status}
          </View>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create((theme, rt) => ({
  screen: { ...page, overflow: 'hidden' },
  header: { gap: 12, height: 88, marginTop: rt.insets.top + 9, paddingHorizontal: 20 },
  top: { flexDirection: 'row', alignItems: 'baseline', gap: 8, height: 44 },
  left: { fontSize: 36, lineHeight: 44, fontWeight: '900', letterSpacing: -0.72 },
  unit: { flex: 1, fontSize: 15, fontWeight: '600', color: theme.colors.muted },
  hub: {
    alignSelf: 'center',
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: theme.colors.card,
  },
  tinted: { backgroundColor: 'rgba(9, 9, 11, 0.2)' },
  waiting: { position: 'absolute', top: -5, right: -5 },
  round: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  note: { fontSize: 13, lineHeight: 18, fontWeight: '700' },
  bar: { flex: 1, height: 18, justifyContent: 'center' },
  status: {
    position: 'absolute',
    top: -5,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 14,
  },
  statustext: { flex: 1, fontSize: 13, fontWeight: '800', color: theme.colors.background },
  undo: { fontSize: 13, fontWeight: '800', textDecorationLine: 'underline', color: theme.colors.background },
  track: { height: 6, overflow: 'hidden', borderRadius: 3, backgroundColor: theme.colors.line },
  stage: { flex: 1, marginBottom: rt.insets.bottom, overflow: 'hidden' },
  edge: { fontSize: 12, fontWeight: '800', letterSpacing: 1, textAlign: 'center' },
  up: { position: 'absolute', top: 0, left: 0, right: 0, lineHeight: 28 },
  down: { position: 'absolute', bottom: 0, width: '50%', lineHeight: 28 },
  side: { position: 'absolute', top: 0, bottom: 0, width: 28, alignItems: 'center', justifyContent: 'center' },
  halves: { justifyContent: 'space-around' },
  west: { left: 0 },
  east: { right: 0 },
  turn: { width: 200, transform: [{ rotate: '90deg' }] },
  turned: { width: 200, transform: [{ rotate: '-90deg' }] },
  sliver: {
    position: 'absolute',
    top: 38,
    left: 36,
    right: 36,
    height: 60,
    borderWidth: 1,
    borderColor: theme.colors.edge,
    borderRadius: 22,
    backgroundColor: theme.colors.line,
  },
  far: { top: 30, left: 44, right: 44, borderColor: theme.colors.faint, backgroundColor: theme.colors.edge },
  paint: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  card: {
    position: 'absolute',
    top: rt.insets.top + 125,
    bottom: rt.insets.bottom + 28,
    left: 28,
    right: 28,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 24,
    backgroundColor: theme.colors.card,
    boxShadow: '0 16px 40px rgba(0, 0, 0, 0.5)',
    userSelect: 'none',
  },
  lower: { top: rt.insets.top + 143 },
  low: { position: 'absolute', bottom: 48, left: 0, right: 0, alignItems: 'center', gap: 4 },
  high: { position: 'absolute', top: rt.insets.top + 125, left: 28, right: 28, gap: 8 },
  mark: { fontSize: 52, lineHeight: 56, fontWeight: '900', letterSpacing: -1, color: theme.colors.background },
  long: { fontSize: 40, lineHeight: 44 },
  warn: { fontSize: 16, lineHeight: 23, fontWeight: '600', color: theme.colors.background },
}))
