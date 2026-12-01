import { useState } from 'react'
import { Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { StyleSheet } from 'react-native-unistyles'
import { client, folders, type Rule } from '../../../api'
import { Conditions } from '../../../conditions'
import { Button, Screen, Title } from '../../../ui'
import { clean, path } from '../../../util'
import { colors } from '../../../theme'

export default function Rules() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const cache = useQueryClient()
  const folder = useQuery(folders).data?.find((folder) => folder.id === id)
  const [draft, setDraft] = useState<Rule>()
  const save = useMutation({
    mutationFn: (rule: Rule | null) => client.folders[':id'].rule.$put({ param: { id }, json: { rule } }),
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: folders.queryKey })
      router.back()
    },
  })
  if (!folder) return null
  const rule = draft ?? folder.rule ?? {}
  return (
    <Screen
      back={path(folder.name)}
      action="done"
      onAction={() => {
        if (!draft) return router.back()
        const next = clean(draft)
        save.mutate(next.from || next.subject ? next : null)
      }}
    >
      <Title>New mail for {folder.name.split('/').at(-1)}</Title>
      <View style={styles.when}>
        <Conditions rule={rule} keys={['from', 'subject']} add="add a condition" onChange={setDraft} />
      </View>
      <Text style={styles.unless}>unless</Text>
      <Conditions rule={rule} keys={['not']} add="add an exception" onChange={setDraft} />
      {folder.rule && (
        <View style={styles.stop}>
          <Button
            label="stop sending new mail here"
            color={colors.delete}
            outline
            busy={save.isPending}
            onPress={() => save.mutate(null)}
          />
        </View>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create((theme) => ({
  when: { marginTop: 16 },
  unless: { marginTop: 16, marginBottom: 8, fontSize: 13, fontWeight: '700', color: theme.colors.muted },
  stop: { marginTop: 24 },
}))
