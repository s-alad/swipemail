import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { StyleSheet } from 'react-native-unistyles'
import { Archive, ChevronRight, Plus, Trash2 } from 'lucide-react-native'
import { auth, cleanups, folders, mail, progress, type Action } from '../api'
import {
  cap,
  Chips,
  count,
  evidence,
  Find,
  FolderRow,
  past,
  phrase,
  Screen,
  Stat,
  Stats,
  Tabs,
  Tree,
  verb,
  where,
} from '../ui'
import { colors } from '../theme'

const tabs = ['progress', 'folders', 'cleanups'] as const

const sum = (rows: { count: number }[]) => rows.reduce((n, row) => n + row.count, 0)

export default function Hub() {
  const params = useLocalSearchParams<{ tab?: (typeof tabs)[number] }>()
  const [tab, setTab] = useState(params.tab ?? 'progress')
  const waiting = useQuery(cleanups).data?.suggested.length
  return (
    <Screen back="back to sorting">
      <View style={styles.tabs}>
        <Tabs options={tabs} value={tab} badges={{ cleanups: waiting }} onChange={setTab} />
      </View>
      <ScrollView key={tab} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {tab === 'progress' && <Progress />}
        {tab === 'folders' && <Folders />}
        {tab === 'cleanups' && <Cleanups />}
      </ScrollView>
    </Screen>
  )
}

function Progress() {
  const inbox = useQuery(mail).data
  const rows = useQuery(progress).data?.filter((row) => row.action !== 'unsubscribe') ?? []
  const email = auth.useSession().data?.user.email
  if (!inbox) return null
  const sorted = sum(rows)
  const round = Math.floor(inbox.cards / 100) + 1
  return (
    <>
      <View style={styles.percent}>
        <Text style={styles.huge}>{Math.floor((sorted / (sorted + inbox.left)) * 100)}%</Text>
        <Text style={styles.unit}>sorted</Text>
      </View>
      <Text style={styles.text}>
        {count(sorted)} of {count(sorted + inbox.left)} emails
      </Text>
      <View style={styles.bar}>
        {(['delete', 'archive', 'folder', 'keep'] as const).map((action) => {
          const n = sum(rows.filter((row) => row.action === action))
          return !!n && <View key={action} style={{ flex: n, minWidth: 5, backgroundColor: colors[action] }} />
        })}
        <View style={{ flex: inbox.left, backgroundColor: colors.edge }} />
      </View>
      <Stats rows={rows} />
      <Stat color={colors.edge} label="still to sort" value={inbox.left} muted />
      <View style={styles.rounds}>
        {Array.from({ length: round }, (_, i) => round - i).map((n) => (
          <View key={n} style={styles.row}>
            <Text style={styles.name}>round {n}</Text>
            <Text style={styles.muted}>
              {n === round
                ? `${inbox.cards % 100} of 100`
                : `${count(sum(rows.filter((row) => row.round === n)))} sorted`}
            </Text>
          </View>
        ))}
      </View>
      <Pressable style={[styles.row, styles.account]} onPress={() => router.push('/account')}>
        <Text style={styles.avatar}>{email?.[0]}</Text>
        <Text style={[styles.strong, styles.grow]} numberOfLines={1}>
          {email}
        </Text>
        <ChevronRight size={18} color={colors.text} />
      </Pressable>
    </>
  )
}

function Folders() {
  const [find, setFind] = useState('')
  const rows = useQuery(progress).data ?? []
  const list = useQuery(folders).data ?? []
  const total = (action: Action) => count(sum(rows.filter((row) => row.action === action)))
  return (
    <>
      <View style={styles.find}>
        <Find value={find} onChange={setFind} onNew={() => router.push('/folder/new')} />
      </View>
      <FolderRow
        name="trash"
        icon={Trash2}
        color={colors.delete}
        right={<Text style={styles.muted}>{total('delete')}</Text>}
      />
      <FolderRow
        name="archive"
        icon={Archive}
        color={colors.archive}
        right={<Text style={styles.muted}>{total('archive')}</Text>}
      />
      <View style={styles.divider} />
      <Tree
        folders={list}
        find={find}
        right={(folder) => <Text style={styles.muted}>{count(folder.total)}</Text>}
        onPress={(folder) => router.push({ pathname: '/folder/[id]', params: { id: folder.id } })}
        onAdd={(folder) => router.push({ pathname: '/folder/new', params: { inside: folder.name } })}
      />
    </>
  )
}

function Cleanups() {
  const names = useQuery(folders).data
  const data = useQuery(cleanups).data
  return (
    <>
      <View style={styles.head}>
        <Text style={styles.label}>suggested</Text>
        <Pressable style={styles.add} onPress={() => router.push('/cleanup/new')}>
          <Plus size={16} color={colors.text} strokeWidth={2.6} />
          <Text style={styles.addtext}>new cleanup</Text>
        </Pressable>
      </View>
      {data?.suggested.map((s) => (
        <Pressable
          key={s.from}
          style={styles.card}
          onPress={() =>
            router.push({
              pathname: '/group',
              params: { run: JSON.stringify({ action: s.action, rule: { from: s.from }, folders: s.folders }) },
            })
          }
        >
          <View style={styles.top}>
            <View style={[styles.dot, { backgroundColor: colors[s.action] }]} />
            <Text style={styles.title}>
              {cap(verb(s.action))} {count(s.count)} emails{s.action === 'folder' && ` in ${where(s.folders, names)}`}
            </Text>
            {s.later && <Text style={styles.tag}>saved for later</Text>}
            <ChevronRight size={18} color={colors.muted} />
          </View>
          <Chips rule={{ from: s.from }} />
          <Text style={styles.evidence}>{evidence(s)}</Text>
        </Pressable>
      ))}
      {!!data?.done.length && <Text style={[styles.label, styles.done]}>done</Text>}
      {data?.done.map((d) => (
        <Pressable
          key={d.id}
          style={styles.row}
          onPress={() => router.push({ pathname: '/cleanup/[id]', params: { id: d.id } })}
        >
          <View style={[styles.dot, { backgroundColor: colors[d.action] }]} />
          <View style={styles.grow}>
            <Text style={styles.strong} numberOfLines={1}>
              {cap(past[d.action])} {count(d.count)}{' '}
              {d.action === 'folder' ? `in ${where(d.folders, names)}` : 'emails'}
            </Text>
            <Text style={styles.evidence} numberOfLines={1}>
              {phrase(d.rule)}
            </Text>
          </View>
          <ChevronRight size={18} color={colors.muted} />
        </Pressable>
      ))}
    </>
  )
}

const styles = StyleSheet.create((theme) => ({
  tabs: { marginTop: 14 },
  grow: { flex: 1 },
  percent: { flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 18 },
  huge: { fontSize: 72, lineHeight: 76, fontWeight: '900', letterSpacing: -2.88, color: theme.colors.text },
  unit: { fontSize: 18, fontWeight: '700', color: theme.colors.muted },
  text: { fontSize: 16, lineHeight: 24, color: theme.colors.text },
  bar: {
    flexDirection: 'row',
    gap: 2,
    height: 14,
    marginTop: 16,
    marginBottom: 10,
    overflow: 'hidden',
    borderRadius: 7,
  },
  rounds: { marginTop: 10, borderTopWidth: 1, borderTopColor: theme.colors.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 56 },
  name: { flex: 1, fontSize: 16, fontWeight: '600', color: theme.colors.text },
  muted: { fontSize: 14, color: theme.colors.muted },
  account: { marginTop: 8, paddingHorizontal: 14, borderRadius: 14, backgroundColor: theme.colors.card },
  avatar: {
    width: 28,
    height: 28,
    overflow: 'hidden',
    borderRadius: 14,
    backgroundColor: theme.colors.text,
    color: theme.colors.background,
    fontSize: 13,
    lineHeight: 28,
    fontWeight: '800',
    textAlign: 'center',
    textTransform: 'uppercase',
  },
  strong: { fontSize: 15, fontWeight: '600', color: theme.colors.text },
  find: { marginTop: 12, marginBottom: 8 },
  divider: { height: 1, marginVertical: 8, backgroundColor: theme.colors.line },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 44, marginTop: 6 },
  label: { fontSize: 13, fontWeight: '700', color: theme.colors.muted },
  add: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 44 },
  addtext: { fontSize: 14, fontWeight: '700', color: theme.colors.text },
  card: { gap: 8, marginBottom: 8, padding: 14, borderRadius: 16, backgroundColor: theme.colors.card },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 14, height: 14, borderRadius: 4 },
  title: { flex: 1, fontSize: 16, lineHeight: 20, fontWeight: '700', color: theme.colors.text },
  tag: {
    paddingVertical: 2,
    paddingHorizontal: 8,
    overflow: 'hidden',
    borderRadius: 6,
    backgroundColor: theme.colors.line,
    color: theme.colors.soft,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '700',
  },
  evidence: { fontSize: 13, lineHeight: 18, color: theme.colors.muted },
  done: { marginTop: 10, marginBottom: 2 },
}))
