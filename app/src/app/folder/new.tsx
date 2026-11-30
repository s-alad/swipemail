import { useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { parseResponse } from 'hono/client'
import { StyleSheet } from 'react-native-unistyles'
import { ChevronRight, Folder, Plus, X } from 'lucide-react-native'
import { client, folders, mail, useSweep, useSwipe, type Sweep } from '../../api'
import { Button, count, Find, path, Screen, Title, Tree } from '../../ui'
import { colors } from '../../theme'

export default function New() {
  const params = useLocalSearchParams<{ id?: string; run?: string; picked?: string; inside?: string; edit?: string }>()
  const cache = useQueryClient()
  const swipe = useSwipe()
  const sweep = useSweep()
  const email = useQuery(mail).data?.emails.find((email) => email.id === params.id)
  const run: Sweep | undefined = params.run && JSON.parse(params.run)
  const all = useQuery(folders).data ?? []
  const old = all.find((folder) => folder.id === params.edit)
  const [parent, setParent] = useState(old ? old.name.split('/').slice(0, -1).join('/') : params.inside)
  const [names, setNames] = useState([old?.name.split('/').at(-1) ?? ''])
  const [choosing, setChoosing] = useState(false)
  const [find, setFind] = useState('')
  const [focus, setFocus] = useState(0)
  const depth = parent ? 1 : 0
  const parts = names.map((name) => name.trim())
  const create = useMutation({
    mutationFn: () => {
      const json = { name: [parent, ...parts].filter(Boolean).join('/') }
      return parseResponse(
        old ? client.folders[':id'].$put({ param: { id: old.id }, json }) : client.folders.$post({ json }),
      )
    },
    onSuccess: ({ id }) => {
      cache.invalidateQueries({ queryKey: folders.queryKey })
      const into: string[] = [...JSON.parse(params.picked ?? '[]'), id]
      if (email) swipe.mutate({ email, action: 'folder', folders: into })
      if (run) sweep.mutate({ ...run, folders: into })
      return email || run ? router.dismissAll() : router.back()
    },
  })
  if (choosing)
    return (
      <Screen back={old ? 'edit folder' : 'new folder'} onBack={() => setChoosing(false)}>
        <Title>Put it inside</Title>
        <View style={styles.find}>
          <Find value={find} onChange={setFind} />
        </View>
        <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
          <Tree
            folders={all.filter((folder) => !old || !`${folder.name}/`.startsWith(`${old.name}/`))}
            find={find}
            right={(folder) => <Text style={styles.total}>{count(folder.total)}</Text>}
            onPress={(folder) => {
              setParent(folder.name)
              setChoosing(false)
            }}
          />
        </ScrollView>
      </Screen>
    )
  return (
    <Screen back="back">
      <Title>{old ? 'Edit folder' : 'New folder'}</Title>
      <Pressable style={[styles.row, styles.gap]} onPress={() => setChoosing(true)}>
        <Folder size={20} color={colors.folder} />
        <Text style={parent ? styles.name : styles.soft}>{parent ? path(parent) : 'put it inside a folder'}</Text>
        {parent ? (
          <Pressable style={styles.drop} onPress={() => setParent(undefined)}>
            <X size={16} color={colors.muted} />
          </Pressable>
        ) : (
          <ChevronRight size={16} color={colors.muted} />
        )}
      </Pressable>
      {names.map((name, i) => (
        <View key={i} style={[styles.field, i === focus && styles.lit, { marginLeft: (depth + i) * 24 }]}>
          <Folder size={20} color={colors.folder} />
          <TextInput
            style={styles.name}
            value={name}
            onChangeText={(text) => setNames(names.with(i, text))}
            onFocus={() => setFocus(i)}
            accessibilityLabel="Folder name"
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
          />
          {i > 0 && (
            <Pressable style={styles.drop} onPress={() => setNames(names.toSpliced(i, 1))}>
              <X size={16} color={colors.muted} />
            </Pressable>
          )}
        </View>
      ))}
      {!old && (
        <Pressable
          style={[styles.row, { marginLeft: (depth + names.length) * 24 }]}
          onPress={() => setNames([...names, ''])}
        >
          <Plus size={20} color={colors.folder} />
          <Text style={styles.soft}>add a subfolder</Text>
        </Pressable>
      )}
      <View style={styles.gap}>
        <Button
          label={old ? 'save' : email || run ? 'create and file' : 'create'}
          color={colors.folder}
          disabled={parts.includes('')}
          busy={create.isPending}
          onPress={() => create.mutate()}
        />
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create((theme) => ({
  find: { marginTop: 16 },
  list: { paddingTop: 8 },
  total: { fontSize: 14, color: theme.colors.muted },
  gap: { marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, paddingHorizontal: 16 },
  soft: { flex: 1, fontSize: 16, fontWeight: '600', color: theme.colors.soft },
  name: { flex: 1, minWidth: 0, padding: 0, fontSize: 17, fontWeight: '600', color: theme.colors.text },
  drop: { width: 40, height: 44, marginRight: -10, alignItems: 'center', justifyContent: 'center' },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 56,
    marginTop: 8,
    paddingHorizontal: 14,
    borderWidth: 2,
    borderColor: theme.colors.line,
    borderRadius: 14,
    backgroundColor: theme.colors.card,
  },
  lit: { borderColor: theme.colors.folder },
}))
