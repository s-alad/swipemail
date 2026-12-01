import { useState } from 'react'
import { View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { useInfiniteQuery } from '@tanstack/react-query'
import { StyleSheet } from 'react-native-unistyles'
import { group, useSweep, type Rule } from '../../api'
import { Conditions } from '../../conditions'
import { Button, Sample, Screen, Tabs } from '../../ui'
import { clean, conditions, count } from '../../util'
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
    <Screen back={from ? 'home' : 'cleanups'} title="new cleanup">
      <View style={styles.rule}>
        <Tabs options={['delete', 'archive', 'file']} value={tab} color={colors[action]} onChange={setTab} />
        <Conditions rule={draft} keys={['from', 'subject', 'older']} add="add a condition" onChange={setDraft} />
      </View>
      {page?.count ? (
        <Sample
          emails={page.emails}
          total={page.count}
          onAll={() => router.push({ pathname: '/group', params: { rule: JSON.stringify(rule) } })}
        />
      ) : (
        <View style={styles.grow} />
      )}
      <Button
        label={page ? `${tab} ${count(page.count)}` : tab}
        color={colors[action]}
        disabled={!page?.count}
        busy={conditions(rule).length > 0 && !page}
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
    </Screen>
  )
}

const styles = StyleSheet.create({ rule: { gap: 8, marginTop: 16 }, grow: { flex: 1 } })
