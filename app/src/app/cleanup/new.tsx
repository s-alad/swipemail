import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useInfiniteQuery } from '@tanstack/react-query'
import { StyleSheet } from 'react-native-unistyles'
import { group, useSweep, type Rule } from '../../api'
import { Conditions } from '../../conditions'
import { Button, clean, conditions, count, Sample, Screen, Tabs, Title } from '../../ui'
import { colors } from '../../theme'

export default function New() {
  const { from } = useLocalSearchParams<{ from?: string }>()
  const sweep = useSweep()
  const [tab, setTab] = useState<'delete' | 'archive' | 'file'>('delete')
  const [draft, setDraft] = useState<Rule>({ from: from ?? '' })
  const action = tab === 'file' ? 'folder' : tab
  const rule = clean(draft)
  const page = useInfiniteQuery({ ...group({ rule }), enabled: conditions(rule).length > 0 }).data?.pages[0]
  return (
    <Screen back="cleanups">
      <ScrollView keyboardShouldPersistTaps="handled">
        <Title>New cleanup</Title>
        <View style={styles.rule}>
          <Tabs options={['delete', 'archive', 'file']} value={tab} color={colors[action]} onChange={setTab} />
          <Conditions rule={draft} keys={['from', 'subject', 'older']} add="add a condition" onChange={setDraft} />
        </View>
        {!!page?.count && (
          <Sample
            emails={page.emails.slice(0, 3)}
            total={page.count}
            onAll={() => router.push({ pathname: '/group', params: { rule: JSON.stringify(rule) } })}
          />
        )}
        <Button
          label={page ? `${tab} ${count(page.count)}` : tab}
          color={colors[action]}
          disabled={!page?.count}
          onPress={() => {
            if (action === 'folder')
              return router.push({
                pathname: '/pick',
                params: { run: JSON.stringify({ action, rule }), count: page!.count },
              })
            sweep.mutate({ action, rule })
            router.dismissAll()
          }}
        />
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({
  rule: { gap: 8, marginVertical: 16 },
})
