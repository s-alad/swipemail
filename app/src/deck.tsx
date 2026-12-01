import { useEffect, useState, type ReactNode } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import * as Linking from 'expo-linking'
import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query'
import { GestureDetector, useTapGesture } from 'react-native-gesture-handler'
import { StyleSheet } from 'react-native-unistyles'
import { BellOff, Check, ChevronDown, ChevronRight } from 'lucide-react-native'
import {
  cleanups,
  client,
  folders,
  mail,
  shift,
  useSwipe,
  type Action,
  type Email,
  type Sweep,
  type Swiped,
} from './api'
import { Bulk, CaughtUp, Intro, Lesson, Offline, Round, Splitting, Tips } from './cards'
import { Header, icons, sorts, Stage, Status, type Head } from './stage'
import EmailView from './email-view'
import { cap, count, day, Loading, past, where } from './ui'
import { colors } from './theme'

export function Deck() {
  const { intro } = useLocalSearchParams<{ intro?: string }>()
  const inbox = useQuery(mail)
  const { suggested, split } = useQuery(cleanups).data ?? {}
  const bulk = suggested?.find((s) => s.sure && !s.later)
  const [busy] = useMutationState({
    filters: { mutationKey: ['sweep'], status: 'pending' },
    select: (mutation) => mutation.state.variables as Sweep,
  }).filter((job) => !job.later)
  const [later, setLater] = useState<string>()
  const [step, setStep] = useState<number>()
  const [rested, setRested] = useState(0)

  if (inbox.isError) return <Offline onRetry={() => inbox.refetch()} />
  if (!inbox.data) return <Loading />
  const { emails, left, cards } = inbox.data
  const at = step ?? (intro || !cards ? 0 : 7)
  const head = {
    left,
    note: `${cards % 100} of 100`,
    part: (cards % 100) / 100,
    status: busy && <Status action={busy.action} text="Cleaning up…" busy />,
  }
  if (at === 0) return <Intro left={left} onStart={() => setStep(1)} onSkip={() => setStep(7)} />
  if (at < 6) return <Lesson step={at} left={left} onDone={() => setStep(at + 1)} />
  if (at === 6) return <Tips head={head} onDone={() => setStep(7)} />
  if (cards && cards % 100 === 0 && rested !== cards)
    return <Round left={left} round={cards / 100} onNext={() => setRested(cards)} />
  if (bulk) return <Bulk key={bulk.from} bulk={bulk} head={head} />
  if (split && split.folder !== later)
    return <Splitting key={split.folder} split={split} head={head} onLater={() => setLater(split.folder)} />
  if (emails.length) return <Sorting email={emails[0]} head={head} />
  if (!left) return <CaughtUp />
  return (
    <View style={styles.screen}>
      <Header {...head} />
      <Loading />
    </View>
  )
}

function Sorting({ email, head }: { email: Email; head: Head }) {
  const cache = useQueryClient()
  const swipe = useSwipe()
  const undo = useMutation({
    mutationFn: (email: Email) => client.mail[':id'].$delete({ param: { id: email.id } }),
    onSuccess: (_, email) => shift(cache, email, -1),
  })
  const swipes = useMutationState({
    filters: { mutationKey: ['swipe'], predicate: (mutation) => mutation.state.status !== 'error' },
    select: (mutation) => ({
      id: mutation.mutationId,
      done: mutation.state.status === 'success',
      ...(mutation.state.variables as Swiped),
    }),
  })
  const [undone, setUndone] = useState(0)
  const [open, setOpen] = useState(false)
  const last = swipes.at(-1)
  const stamp = swipes.some((s) => s.action === 'unsubscribe' && s.email.id === email.id) && (
    <View style={[styles.chip, styles.stamp]}>
      <Check size={12} color={colors.background} strokeWidth={3} />
      <Text style={[styles.chiptext, styles.dark]}>unsubscribed</Text>
    </View>
  )
  const act = (action: Action) => {
    if (action !== 'unsubscribe') setOpen(false)
    if (action === 'folder') return router.push({ pathname: '/pick', params: { id: email.id } })
    swipe.mutate({ email, action })
  }
  const like = useTapGesture({
    runOnJS: true,
    onActivate: () => router.push({ pathname: '/cleanup/new', params: { from: email.from } }),
  })
  const chips = (
    <View style={styles.row}>
      {stamp ||
        (open && email.unsubscribe && (
          <Pressable style={[styles.chip, styles.ask]} onPress={() => act('unsubscribe')}>
            <BellOff size={13} color={colors.unsubscribe} strokeWidth={2.6} />
            <Text style={[styles.chiptext, styles.warn]}>unsubscribe</Text>
          </Pressable>
        ))}
      {email.like > 1 && (
        <GestureDetector gesture={like}>
          <View style={styles.chip}>
            <Text style={styles.chiptext}>{count(email.like)} like this</Text>
            <ChevronRight size={14} color={colors.text} strokeWidth={2.6} />
          </View>
        </GestureDetector>
      )}
    </View>
  )
  if (open)
    return (
      <Reader email={email} chips={chips} onClose={() => setOpen(false)}>
        <View style={styles.actions}>
          {(['delete', 'archive', 'folder', 'keep'] as const).map((action) => {
            const Icon = icons[action]
            return (
              <Pressable
                key={action}
                style={[styles.action, { backgroundColor: colors[action] }]}
                onPress={() => act(action)}
              >
                <Icon size={20} color={colors.background} />
                <Text style={[styles.chiptext, styles.dark]}>{action}</Text>
              </Pressable>
            )
          })}
        </View>
      </Reader>
    )
  return (
    <Stage
      id={email.id}
      head={{
        ...head,
        status: (
          <>
            {head.status}
            {last && last.id !== undone && (
              <Notice
                key={last.id}
                swipe={last}
                onUndo={() => {
                  setUndone(last.id)
                  undo.mutate(last.email)
                }}
              />
            )}
          </>
        ),
      }}
      reach={email.unsubscribe && !stamp ? [...sorts, 'unsubscribe'] : sorts}
      hold={['folder', 'unsubscribe']}
      onSwipe={act}
      onTap={() => setOpen(true)}
    >
      <View style={styles.letter}>
        <View style={styles.row}>
          <Text style={[styles.muted, styles.grow]} numberOfLines={1}>
            {email.from}
          </Text>
          <Text style={styles.muted}>{day(email.date)}</Text>
        </View>
        <Text style={styles.subject} numberOfLines={3}>
          {email.subject}
        </Text>
        {chips}
        <Body email={email} />
      </View>
    </Stage>
  )
}

export function Reader({
  email,
  chips,
  onClose,
  children,
}: {
  email: Letter
  chips?: ReactNode
  onClose: () => void
  children?: ReactNode
}) {
  const sender = email.name || email.from
  return (
    <View style={[styles.screen, styles.reader]}>
      <View style={styles.sheet}>
        <Pressable style={styles.close} onPress={onClose} accessibilityLabel="Close">
          <ChevronDown size={22} color={colors.text} />
        </Pressable>
        <Text style={styles.subject} numberOfLines={3}>
          {email.subject}
        </Text>
        <View style={[styles.row, styles.sender]}>
          <Text style={styles.avatar}>{sender[0]}</Text>
          <View style={styles.grow}>
            <Text style={styles.name} numberOfLines={1}>
              {sender}
            </Text>
            <Text style={styles.muted} numberOfLines={1}>
              {email.from}
            </Text>
          </View>
          <View style={styles.when}>
            <Text style={styles.muted}>{day(email.date)}</Text>
            <Text style={styles.muted}>
              {new Date(email.date).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
            </Text>
          </View>
        </View>
        {chips}
        <Body email={email} open />
      </View>
      {children}
    </View>
  )
}

type Letter = Pick<Email, 'from' | 'name' | 'subject' | 'date' | 'html' | 'text'>

function Body({ email, open }: { email: Letter; open?: boolean }) {
  return email.html ? (
    <View style={styles.body} pointerEvents={open ? 'auto' : 'none'}>
      <EmailView
        html={email.html}
        dom={{ scrollEnabled: false, onOpenWindow: (e) => Linking.openURL(e.nativeEvent.targetUrl) }}
      />
    </View>
  ) : (
    <ScrollView style={styles.body} contentContainerStyle={styles.plain} scrollEnabled={!!open}>
      <Text style={styles.text}>{email.text}</Text>
    </ScrollView>
  )
}

function Notice({ swipe, onUndo }: { swipe: Swiped & { done: boolean }; onUndo: () => void }) {
  const names = useQuery(folders).data
  const [shown, setShown] = useState(true)
  useEffect(() => {
    const timer = setTimeout(() => setShown(false), 6000)
    return () => clearTimeout(timer)
  }, [])
  if (!shown) return null
  return (
    <Status
      action={swipe.action}
      text={cap(past[swipe.action]) + (swipe.folders?.length ? ` in ${where(swipe.folders, names)}` : '')}
      onUndo={swipe.done && swipe.action !== 'unsubscribe' ? onUndo : undefined}
    />
  )
}

const styles = StyleSheet.create((theme, rt) => ({
  screen: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center' },
  letter: { flex: 1, gap: 10, paddingTop: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20 },
  grow: { flex: 1 },
  muted: { fontSize: 14, color: theme.colors.muted },
  subject: { paddingHorizontal: 20, fontSize: 20, lineHeight: 26, fontWeight: '700', color: theme.colors.text },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: 28,
    paddingLeft: 10,
    paddingRight: 6,
    borderRadius: 14,
    backgroundColor: theme.colors.line,
  },
  stamp: { gap: 4, paddingRight: 10, backgroundColor: theme.colors.unsubscribe },
  ask: {
    gap: 4,
    paddingRight: 10,
    borderWidth: 1,
    borderColor: theme.colors.unsubscribe,
    backgroundColor: 'transparent',
  },
  chiptext: { fontSize: 12, fontWeight: '700', color: theme.colors.text },
  dark: { fontWeight: '800', color: theme.colors.background },
  body: { flex: 1, marginTop: 6, backgroundColor: '#ffffff' },
  plain: { padding: 20 },
  text: { fontSize: 15, lineHeight: 22, color: theme.colors.card },
  reader: { paddingTop: rt.insets.top + 9, paddingHorizontal: 12, paddingBottom: rt.insets.bottom + 12 },
  sheet: {
    flex: 1,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 24,
    backgroundColor: theme.colors.card,
  },
  close: { width: 56, height: 44, alignItems: 'center', justifyContent: 'center' },
  sender: { gap: 12, marginVertical: 12 },
  avatar: {
    width: 40,
    height: 40,
    overflow: 'hidden',
    borderRadius: 20,
    backgroundColor: theme.colors.line,
    color: theme.colors.text,
    fontSize: 17,
    lineHeight: 40,
    fontWeight: '800',
    textAlign: 'center',
    textTransform: 'uppercase',
  },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: theme.colors.text },
  when: { alignItems: 'flex-end' },
  warn: { color: theme.colors.unsubscribe },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  action: { flex: 1, height: 64, alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 18 },
}))
