import { useEffect, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import * as Linking from 'expo-linking'
import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query'
import { GestureDetector, useTapGesture } from 'react-native-gesture-handler'
import { StyleSheet } from 'react-native-unistyles'
import { Check, ChevronRight } from 'lucide-react-native'
import { cleanups, client, folders, mail, shift, useSwipe, type Action, type Email, type Swiped } from './api'
import { Bulk, CaughtUp, Intro, Lesson, Offline, Round, Tips } from './cards'
import { icons, sorts, Stage, type Head } from './stage'
import EmailView from './email-view'
import { cap, count, day, past, path } from './ui'
import { colors } from './theme'

export function Deck() {
  const { intro } = useLocalSearchParams<{ intro?: string }>()
  const inbox = useQuery(mail)
  const bulk = useQuery(cleanups).data?.suggested.find((s) => s.sure && !s.later)
  const [step, setStep] = useState<number>()
  const [rested, setRested] = useState(0)

  if (inbox.isError) return <Offline onRetry={() => inbox.refetch()} />
  if (!inbox.data) return <View style={styles.screen} />
  const { emails, left, cards } = inbox.data
  const at = step ?? (intro || !cards ? 0 : 7)
  const head = { left, note: `${cards % 100} of 100`, part: (cards % 100) / 100 }
  if (at === 0) return <Intro left={left} onStart={() => setStep(1)} onSkip={() => setStep(7)} />
  if (at < 6) return <Lesson step={at} left={left} onDone={() => setStep(at + 1)} />
  if (at === 6) return <Tips head={head} onDone={() => setStep(7)} />
  if (cards && cards % 100 === 0 && rested !== cards)
    return <Round left={left} round={cards / 100} onNext={() => setRested(cards)} />
  if (bulk) return <Bulk key={bulk.from} bulk={bulk} head={head} />
  if (emails.length) return <Sorting email={emails[0]} head={head} />
  return left > 0 ? <View style={styles.screen} /> : <CaughtUp />
}

function Sorting({ email, head }: { email: Email; head: Head }) {
  const cache = useQueryClient()
  const swipe = useSwipe()
  const undo = useMutation({
    mutationFn: (email: Email) => client.mail[':id'].$delete({ param: { id: email.id } }),
    onSuccess: (_, email) => shift(cache, email, -1),
  })
  const swipes = useMutationState({
    filters: { mutationKey: ['swipe'], status: 'success' },
    select: (mutation) => ({ id: mutation.mutationId, ...(mutation.state.variables as Swiped) }),
  })
  const [undone, setUndone] = useState(0)
  const [open, setOpen] = useState(false)
  const stopped = swipes.some((s) => s.action === 'unsubscribe' && s.email.id === email.id)
  const last = swipes.findLast((s) => s.action !== 'unsubscribe')
  const act = (action: Action) => {
    if (action !== 'unsubscribe') setOpen(false)
    if (action === 'folder') return router.push({ pathname: '/pick', params: { id: email.id } })
    swipe.mutate({ email, action })
  }
  if (open) return <Reader email={email} stopped={stopped} onAct={act} onClose={() => setOpen(false)} />
  return (
    <>
      <Stage
        id={email.id}
        head={head}
        reach={email.unsubscribe && !stopped ? [...sorts, 'unsubscribe'] : sorts}
        hold={['folder', 'unsubscribe']}
        onSwipe={act}
        onTap={() => setOpen(true)}
      >
        <Letter email={email} stopped={stopped} />
      </Stage>
      {last && last.id !== undone && (
        <Undo
          key={last.id}
          swipe={last}
          onUndo={() => {
            setUndone(last.id)
            undo.mutate(last.email)
          }}
        />
      )}
    </>
  )
}

function Letter({ email, stopped }: { email: Email; stopped: boolean }) {
  const like = useTapGesture({
    runOnJS: true,
    onActivate: () => router.push({ pathname: '/cleanup/new', params: { from: email.from } }),
  })
  return (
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
      <View style={styles.row}>
        {stopped && (
          <View style={[styles.chip, styles.stamp]}>
            <Check size={12} color={colors.background} strokeWidth={3} />
            <Text style={[styles.chiptext, styles.dark]}>unsubscribed</Text>
          </View>
        )}
        {email.like > 1 && (
          <GestureDetector gesture={like}>
            <View style={styles.chip}>
              <Text style={styles.chiptext}>{count(email.like)} like this</Text>
              <ChevronRight size={14} color={colors.text} strokeWidth={2.6} />
            </View>
          </GestureDetector>
        )}
      </View>
      <Body email={email} />
    </View>
  )
}

function Reader({
  email,
  stopped,
  onAct,
  onClose,
}: {
  email: Email
  stopped: boolean
  onAct: (action: Action) => void
  onClose: () => void
}) {
  return (
    <View style={[styles.screen, styles.reader]}>
      <View style={styles.sheet}>
        <View style={styles.row}>
          <Text style={[styles.muted, styles.grow]} numberOfLines={1}>
            {email.from}
          </Text>
          {email.unsubscribe && !stopped && (
            <Pressable style={styles.link} onPress={() => onAct('unsubscribe')}>
              <Text style={[styles.linktext, styles.warn]}>unsubscribe</Text>
            </Pressable>
          )}
          <Pressable style={styles.link} onPress={onClose}>
            <Text style={styles.linktext}>close</Text>
          </Pressable>
        </View>
        <Text style={styles.subject}>{email.subject}</Text>
        <Text style={[styles.muted, styles.when]}>
          {day(email.date)} · {count(email.like)} from this sender
        </Text>
        <Body email={email} open />
      </View>
      <View style={styles.actions}>
        {(['delete', 'archive', 'folder', 'keep'] as const).map((action) => {
          const Icon = icons[action]
          return (
            <Pressable
              key={action}
              style={[styles.action, { backgroundColor: colors[action] }]}
              onPress={() => onAct(action)}
            >
              <Icon size={20} color={colors.background} />
              <Text style={[styles.chiptext, styles.dark]}>{action}</Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

function Body({ email, open }: { email: Email; open?: boolean }) {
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

function Undo({ swipe, onUndo }: { swipe: Swiped; onUndo: () => void }) {
  const names = useQuery(folders).data
  const [shown, setShown] = useState(true)
  const Icon = icons[swipe.action]
  useEffect(() => {
    const timer = setTimeout(() => setShown(false), 6000)
    return () => clearTimeout(timer)
  }, [])
  if (!shown) return null
  return (
    <View style={styles.undo}>
      <Icon size={18} color={colors.text} />
      <Text style={[styles.undotext, styles.grow]} numberOfLines={1}>
        {cap(past[swipe.action])}
        {swipe.folders?.length
          ? ` in ${swipe.folders.map((id) => path(names?.find((folder) => folder.id === id)?.name ?? '')).join(', ')}`
          : ''}
      </Text>
      <Pressable style={styles.link} onPress={onUndo}>
        <Text style={[styles.undotext, styles.underline]}>undo</Text>
      </Pressable>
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
  link: { height: 44, justifyContent: 'center', paddingHorizontal: 10 },
  linktext: { fontSize: 14, fontWeight: '700', color: theme.colors.text },
  warn: { color: theme.colors.unsubscribe },
  when: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 10, fontSize: 13 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  action: { flex: 1, height: 64, alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 18 },
  undo: {
    position: 'absolute',
    bottom: 74,
    left: 40,
    right: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    paddingLeft: 14,
    paddingRight: 4,
    borderRadius: 16,
    backgroundColor: theme.colors.background,
    boxShadow: '0 10px 24px rgba(0, 0, 0, 0.4)',
  },
  undotext: { fontSize: 15, fontWeight: '600', color: theme.colors.text },
  underline: { fontWeight: '800', textDecorationLine: 'underline' },
}))
