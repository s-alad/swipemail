import { FlatList, Pressable, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { StyleSheet } from 'react-native-unistyles'
import { Layers } from 'lucide-react-native'
import { cleanups, group, rows, useSweep, type Row, type Rule, type Sweep } from '../api'
import { Button, count, Loading, Mail, phrase, tall, verb } from '../ui'
import { colors } from '../theme'

export default function Group() {
  const params = useLocalSearchParams<{ rule?: string; cleanup?: string; run?: string }>()
  const sweep = useSweep()
  const cache = useQueryClient()
  const run: Sweep | undefined = params.run && JSON.parse(params.run)
  const cleanup = params.cleanup ? +params.cleanup : undefined
  const done = useQuery(cleanups).data?.done.find((row) => row.id === cleanup)
  const rule: Rule = run?.rule ?? (params.rule ? JSON.parse(params.rule) : (done?.rule ?? {}))
  const page = useInfiniteQuery(group(cleanup ? { cleanup } : { rule })).data?.pages[0]
  if (!page) return <Loading />
  const { ids, count: total, since } = page
  const chunks = Array.from({ length: Math.ceil(total / 20) }, (_, i) => ids.slice(i * 20, i * 20 + 20))
  const ink = run ? colors.background : colors.text
  return (
    <View style={styles.screen}>
      <View style={styles.sheet}>
        <View style={[styles.band, { backgroundColor: run ? colors[run.action] : colors.line }]}>
          <Layers size={16} color={ink} />
          <Text style={[styles.bandtext, { color: ink }]}>bulk cleanup</Text>
          <Pressable style={styles.close} onPress={() => router.back()}>
            <Text style={[styles.closetext, { color: ink }]}>close</Text>
          </Pressable>
        </View>
        <View style={styles.head}>
          <Text style={styles.title}>
            {count(total)} emails {phrase(rule)}
          </Text>
          {since && (
            <Text style={styles.since}>
              {new Date(since).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} to today
            </Text>
          )}
        </View>
        <FlatList
          contentContainerStyle={styles.list}
          data={ids.map((id, i) => ({ id, pages: chunks.slice(Math.floor(i / 20), Math.floor(i / 20) + 2) }))}
          windowSize={5}
          getItemLayout={(_, index) => ({ length: tall, offset: tall * index, index })}
          viewabilityConfig={{ minimumViewTime: 250, itemVisiblePercentThreshold: 0 }}
          onViewableItemsChanged={({ viewableItems }) =>
            viewableItems.forEach(({ item }) => item.pages.forEach((ids: string[]) => cache.prefetchQuery(rows(ids))))
          }
          renderItem={({ item, index }) => <Line ids={item.pages[0]} index={index} first={page.emails} />}
        />
      </View>
      {run && (
        <View style={styles.buttons}>
          <View style={styles.grow}>
            <Button
              label="later"
              outline
              onPress={() => {
                sweep.mutate({ ...run, later: true })
                router.back()
              }}
            />
          </View>
          <View style={styles.wide}>
            <Button
              label={`${verb(run.action)} all ${count(total)}`}
              color={colors[run.action]}
              onPress={() => {
                if (run.action === 'folder' && !run.folders?.length)
                  return router.push({ pathname: '/pick', params: { run: params.run, count: total } })
                sweep.mutate(run)
                router.dismissAll()
              }}
            />
          </View>
        </View>
      )}
    </View>
  )
}

function Line({ ids, index, first }: { ids: string[]; index: number; first: Row[] }) {
  const page = useQuery({ ...rows(ids), initialData: index < 20 ? first : undefined, enabled: false }).data
  return <Mail email={page?.[index % 20]} wide />
}

const styles = StyleSheet.create((theme, rt) => ({
  screen: {
    flex: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    paddingTop: rt.insets.top + 9,
    paddingHorizontal: 12,
    paddingBottom: rt.insets.bottom + 12,
  },
  sheet: {
    flex: 1,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 24,
    backgroundColor: theme.colors.card,
  },
  band: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingLeft: 20, paddingRight: 4 },
  bandtext: { flex: 1, fontSize: 13, fontWeight: '800' },
  close: { height: 44, justifyContent: 'center', paddingHorizontal: 14 },
  closetext: { fontSize: 14, fontWeight: '800' },
  head: {
    gap: 4,
    paddingTop: 16,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '800', color: theme.colors.text },
  since: { fontSize: 14, lineHeight: 20, color: theme.colors.muted },
  list: { paddingHorizontal: 20 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 12 },
  grow: { flex: 1 },
  wide: { flex: 2 },
}))
