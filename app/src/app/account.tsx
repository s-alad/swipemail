import { Pressable, Text, View } from 'react-native'
import { router } from 'expo-router'
import { StyleSheet } from 'react-native-unistyles'
import { ChevronRight } from 'lucide-react-native'
import { auth, useLeave } from '../api'
import { Avatar, Button, Screen, Title } from '../ui'
import { colors } from '../theme'

export default function Account() {
  const leave = useLeave(router.dismissAll)
  const email = auth.useSession().data?.user.email
  return (
    <Screen back="progress">
      <Title>Your account</Title>
      <View style={[styles.card, styles.who]}>
        <Avatar name={email} size={44} font={18} />
        <Text style={styles.name} numberOfLines={1}>
          {email}
        </Text>
      </View>
      <View style={styles.card}>
        <Pressable
          style={styles.row}
          onPress={() => {
            router.dismissAll()
            router.replace({ pathname: '/', params: { intro: '1' } })
          }}
        >
          <Text style={styles.name}>Show me the intro again</Text>
          <ChevronRight size={18} color={colors.soft} />
        </Pressable>
        <Pressable style={[styles.row, styles.line]} onPress={leave.out}>
          <Text style={styles.name}>Sign out</Text>
          <ChevronRight size={18} color={colors.soft} />
        </Pressable>
      </View>
      <Text style={styles.text}>
        swipemail keeps who each email is from, its subject, its date, a one-sentence description and what you did with
        it. It never stores the body.
      </Text>
      <Button label="erase everything swipemail knows about me" color={colors.delete} outline onPress={leave.erase} />
      <Text style={styles.small}>This signs you out. Your Gmail isn't touched.</Text>
    </Screen>
  )
}

const styles = StyleSheet.create((theme) => ({
  card: { marginTop: 12, paddingHorizontal: 14, borderRadius: 16, backgroundColor: theme.colors.card },
  who: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 18, paddingVertical: 14 },
  name: { flex: 1, fontSize: 16, fontWeight: '600', color: theme.colors.text },
  row: { flexDirection: 'row', alignItems: 'center', height: 52 },
  line: { borderTopWidth: 1, borderTopColor: theme.colors.line },
  text: { marginVertical: 22, fontSize: 15, lineHeight: 23, color: theme.colors.soft },
  small: { marginTop: 10, fontSize: 13, lineHeight: 19, color: theme.colors.muted },
}))
