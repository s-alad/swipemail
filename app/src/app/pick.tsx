import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { skipToken, useQuery } from '@tanstack/react-query'
import { parseResponse } from 'hono/client'
import { StyleSheet } from 'react-native-unistyles'
import { client, folders, mail, useSweep, useSwipe, type Folder, type Sweep } from '../api'
import { Button, count, Find, path, Screen, Tick, Tree, where } from '../ui'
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
  const [picked, setPicked] = useState<string[]>()
  const chosen = picked ?? (suggested[0]?.same ? [suggested[0].id] : [])
  const tick = ({ id }: Folder) => <Tick on={chosen.includes(id)} />
  const toggle = ({ id }: Folder) =>
    setPicked(chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id])
  return (
    <Screen back="home" title="file">
      <View style={styles.find}>
        <Find
          value={find}
          onChange={setFind}
          onNew={() => router.push({ pathname: '/folder/new', params: { ...params, picked: JSON.stringify(chosen) } })}
        />
      </View>
      <ScrollView
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {!find && !!suggested.length && (
          <>
            <Text style={styles.heading}>suggested</Text>
            <View style={styles.chips}>
              {suggested.slice(0, 6).map((folder) => (
                <Pressable
                  key={folder.id}
                  style={[styles.chip, chosen.includes(folder.id) && styles.on]}
                  onPress={() => toggle(folder)}
                >
                  <Text style={[styles.chiptext, chosen.includes(folder.id) && styles.dark]} numberOfLines={1}>
                    {path(folder.name)}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.heading}>all folders</Text>
          </>
        )}
        <Tree folders={all} find={find} right={tick} onPress={toggle} />
      </ScrollView>
      {!!chosen.length && (
        <Button
          label={`file ${run ? `${count(Number(params.count))} ` : ''}in ${chosen.length === 1 ? where(chosen, all) : `${chosen.length} folders`}`}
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
  heading: { marginTop: 12, marginBottom: 8, fontSize: 13, fontWeight: '700', color: theme.colors.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
  chip: {
    maxWidth: '100%',
    height: 38,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 19,
    backgroundColor: theme.colors.card,
  },
  on: { backgroundColor: theme.colors.folder },
  chiptext: { fontSize: 15, fontWeight: '600', color: theme.colors.text },
  dark: { fontWeight: '800', color: theme.colors.background },
}))
