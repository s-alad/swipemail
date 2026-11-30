import { Pressable, Text, TextInput, View } from 'react-native'
import { StyleSheet } from 'react-native-unistyles'
import { Plus, X } from 'lucide-react-native'
import type { Rule } from './api'
import { ages } from './ui'
import { colors } from './theme'

const names = { from: 'from', subject: 'subject has', not: 'subject has', older: 'older than' }
const fresh = { from: '', subject: [''], not: [''], older: '1y' } as const

export function Conditions({
  rule,
  keys,
  add,
  onChange,
}: {
  rule: Rule
  keys: readonly (keyof Rule)[]
  add: string
  onChange: (rule: Rule) => void
}) {
  const free = keys.find((key) => rule[key] === undefined)
  const next = (age: keyof typeof ages) => (age === '1y' ? '1m' : age === '1m' ? '6m' : '1y')
  return (
    <View style={styles.group}>
      {keys.map((key) => {
        const value = rule[key]
        if (value === undefined) return null
        return (
          <View key={key} style={styles.row}>
            <Text style={styles.name}>{names[key]}</Text>
            {key === 'older' ? (
              <Pressable style={styles.grow} onPress={() => onChange({ ...rule, older: next(rule.older!) })}>
                <Text style={styles.value}>{ages[rule.older!]}</Text>
              </Pressable>
            ) : (
              <TextInput
                style={[styles.value, styles.grow]}
                value={typeof value === 'string' ? value : value.join(', ')}
                onChangeText={(text) => onChange({ ...rule, [key]: key === 'from' ? text : text.split(/,\s*/) })}
                placeholder={key === 'from' ? 'address or domain' : 'words, with commas between'}
                placeholderTextColor={colors.muted}
                autoCapitalize="none"
                autoCorrect={false}
                autoFocus={!value.length || value[0] === ''}
              />
            )}
            <Pressable style={styles.drop} onPress={() => onChange({ ...rule, [key]: undefined })}>
              <X size={16} color={colors.muted} />
            </Pressable>
          </View>
        )
      })}
      {free && (
        <Pressable style={styles.row} onPress={() => onChange({ ...rule, [free]: fresh[free] })}>
          <Plus size={16} color={colors.text} />
          <Text style={styles.add}>{add}</Text>
        </Pressable>
      )}
    </View>
  )
}

const styles = StyleSheet.create((theme) => ({
  group: { gap: 1, overflow: 'hidden', borderRadius: 16, backgroundColor: theme.colors.line },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 48,
    paddingHorizontal: 14,
    backgroundColor: theme.colors.card,
  },
  name: { width: 84, fontSize: 14, color: theme.colors.soft },
  grow: { flex: 1, minWidth: 0 },
  value: {
    alignSelf: 'center',
    paddingVertical: 5,
    paddingHorizontal: 10,
    overflow: 'hidden',
    borderRadius: 8,
    backgroundColor: theme.colors.line,
    color: theme.colors.text,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  drop: { width: 40, height: 44, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  add: { fontSize: 14, fontWeight: '700', color: theme.colors.text },
}))
