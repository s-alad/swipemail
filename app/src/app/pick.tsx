import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { skipToken, useQuery } from '@tanstack/react-query'
import { parseResponse } from 'hono/client'
import { StyleSheet } from 'react-native-unistyles'
import { ChevronDown } from 'lucide-react-native'
import { client, folders, mail, useSweep, useSwipe, type Folder, type Sweep } from '../api'
import { Button, count, Find, FolderRow, path, Screen, Tick, Tree } from '../ui'
import { colors } from '../theme'

export default function Pick() {
  const params = useLocalSearchParams<{ id?: string; run?: string; count?: string }>()
  const swipe = useSwipe()
  const sweep = useSweep()
  const email = useQuery(mail).data?.emails.find((email) => email.id === params.id)
  const run: Sweep | undefined = params.run && JSON.parse(params.run)
  const from = email?.from ?? run?.rule.from
  const all = useQuery(folders).data ?? []
  const suggested = (
    useQuery({
      queryKey: ['suggested', from],
      queryFn: from ? () => parseResponse(client.folders.suggested.$get({ query: { from } })) : skipToken,
    }).data ?? []
  ).flatMap(({ id, same }) => all.filter((folder) => folder.id === id).map((folder) => ({ ...folder, same })))
  const [find, setFind] = useState('')
  const [more, setMore] = useState(false)
  const [picked, setPicked] = useState<string[]>()
  const chosen = picked ?? (suggested[0]?.same ? [suggested[0].id] : [])
  const names = all.filter((folder) => chosen.includes(folder.id)).map((folder) => path(folder.name))
  const tick = ({ id }: Folder) => <Tick on={chosen.includes(id)} />
  const toggle = ({ id }: Folder) =>
    setPicked(chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id])
  return (
    <Screen back="back to sorting">
      <View style={styles.find}>
        <Find value={find} onChange={setFind} onNew={() => router.push({ pathname: '/folder/new', params })} />
      </View>
      <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
        {!find && !!suggested.length && (
          <>
            <Text style={styles.heading}>suggested</Text>
            {suggested.slice(0, more ? undefined : 4).map((folder) => (
              <FolderRow key={folder.id} name={folder.name} right={tick(folder)} onPress={() => toggle(folder)} />
            ))}
            {!more && suggested.length > 4 && (
              <Pressable style={styles.more} onPress={() => setMore(true)}>
                <Text style={styles.moretext}>{suggested.length - 4} more</Text>
                <ChevronDown size={16} color={colors.soft} />
              </Pressable>
            )}
            <View style={styles.line} />
          </>
        )}
        <Tree folders={all} find={find} right={tick} onPress={toggle} />
      </ScrollView>
      {!!names.length && (
        <Button
          label={`file ${run ? `${count(Number(params.count))} ` : ''}in ${names.length === 1 ? names[0] : `${names.length} folders`}`}
          color={colors.folder}
          onPress={() => {
            if (email) swipe.mutate({ email, action: 'folder', folders: chosen })
            if (run) sweep.mutate({ ...run, folders: chosen })
            return run ? router.dismissAll() : router.back()
          }}
        />
      )}
    </Screen>
  )
}

const styles = StyleSheet.create((theme) => ({
  find: { marginTop: 6 },
  list: { paddingTop: 8, paddingBottom: 12 },
  heading: { marginTop: 8, marginBottom: 4, fontSize: 13, fontWeight: '700', color: theme.colors.muted },
  more: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, marginLeft: 30 },
  moretext: { fontSize: 15, fontWeight: '600', color: theme.colors.soft },
  line: { height: 1, marginVertical: 8, backgroundColor: theme.colors.line },
}))
