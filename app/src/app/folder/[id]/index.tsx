import { FlatList, Pressable, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { StyleSheet } from 'react-native-unistyles'
import { ChevronRight } from 'lucide-react-native'
import { folders, group } from '../../../api'
import { Chips, count, Loading, Mail, path, Screen } from '../../../ui'
import { colors } from '../../../theme'

export default function Folder() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const folder = useQuery(folders).data?.find((folder) => folder.id === id)
  const emails = useInfiniteQuery(group({ folder: id }))
  if (!folder) return <Loading />
  const parts = folder.name.split('/')
  return (
    <Screen
      back={path(['folders', ...parts.slice(0, -1)].join('/'))}
      right={
        <Text style={styles.edit} onPress={() => router.push({ pathname: '/folder/new', params: { edit: id } })}>
          edit
        </Text>
      }
    >
      <View style={styles.head}>
        <Text style={styles.name}>{parts.at(-1)}</Text>
        <Text style={styles.total}>{count(folder.total)} emails</Text>
      </View>
      <View style={[styles.card, folder.rule && styles.full]}>
        <Pressable style={styles.row} onPress={() => router.push({ pathname: '/folder/[id]/rule', params: { id } })}>
          <Text style={styles.label}>{folder.rule ? "New mail comes here when it's" : 'send new mail here'}</Text>
          {folder.rule ? <Text style={styles.change}>change</Text> : <ChevronRight size={16} color={colors.muted} />}
        </Pressable>
        {folder.rule && <Chips rule={folder.rule} />}
      </View>
      {emails.isPending ? (
        <Loading />
      ) : (
        <FlatList
          style={styles.list}
          data={emails.data?.pages.flatMap((page) => page.emails)}
          renderItem={({ item }) => <Mail email={item} wide />}
          onEndReached={() => emails.fetchNextPage()}
        />
      )}
    </Screen>
  )
}

const styles = StyleSheet.create((theme) => ({
  edit: { paddingLeft: 12, fontSize: 15, lineHeight: 44, fontWeight: '700', color: theme.colors.text },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  name: { fontSize: 34, lineHeight: 40, fontWeight: '900', letterSpacing: -0.68, color: theme.colors.text },
  total: { fontSize: 16, color: theme.colors.muted },
  card: { gap: 4, marginTop: 14, paddingHorizontal: 14, borderRadius: 16, backgroundColor: theme.colors.card },
  full: { paddingBottom: 14 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, height: 52 },
  label: { fontSize: 15, fontWeight: '600', color: theme.colors.text },
  change: { fontSize: 14, fontWeight: '700', color: theme.colors.text },
  list: { marginTop: 12, borderTopWidth: 1, borderTopColor: theme.colors.line },
}))
