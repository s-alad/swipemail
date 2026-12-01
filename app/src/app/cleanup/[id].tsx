import { Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { StyleSheet } from 'react-native-unistyles'
import { cleanups, client, folders, group } from '../../api'
import { Button, Chips, Sample, Screen, Title } from '../../ui'
import { cap, count, past, where } from '../../util'
import { colors } from '../../theme'

export default function Done() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const cache = useQueryClient()
  const names = useQuery(folders).data
  const list = useQuery(cleanups)
  const done = list.data?.done.find((row) => row.id === +id)
  const emails = useInfiniteQuery(group({ cleanup: +id })).data?.pages[0].emails
  const restore = useMutation({
    mutationFn: () => client.cleanups[':id'].$delete({ param: { id } }),
    onSuccess: () => {
      cache.invalidateQueries()
      router.back()
    },
  })
  if (!done) return null
  const ran = new Date(done.ranAt!)
  const until = done.action === 'delete' && new Date(ran.getTime() + 30 * 86400000)
  const gone = until && until.getTime() < list.dataUpdatedAt
  return (
    <Screen back="cleanups">
      <View style={styles.head}>
        <View style={[styles.dot, { backgroundColor: colors[done.action] }]} />
        <View style={styles.grow}>
          <Title>
            {cap(past[done.action])} {count(done.count)} emails
            {done.folders.length > 0 && ` in ${where(done.folders, names)}`}
          </Title>
        </View>
      </View>
      <Text style={styles.when}>
        {ran.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.
        {until &&
          !gone &&
          ` In Gmail's trash until ${until.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}.`}
      </Text>
      <Chips rule={done.rule} />
      {!gone && (
        <>
          <Sample
            emails={emails}
            total={done.count}
            onAll={() => router.push({ pathname: '/group', params: { cleanup: id } })}
          />
          <Button
            label={
              done.action === 'keep'
                ? 'sort them again'
                : `put them back in ${done.rule.in ? where([done.rule.in], names) : 'my inbox'}`
            }
            outline
            busy={restore.isPending}
            onPress={() => restore.mutate()}
          />
        </>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create((theme) => ({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 18, height: 18, borderRadius: 5 },
  grow: { flex: 1 },
  when: { marginTop: 4, marginBottom: 14, fontSize: 14, lineHeight: 20, color: theme.colors.muted },
}))
