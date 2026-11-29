import { Text, View } from 'react-native'
import { StyleSheet } from 'react-native-unistyles'
import * as Linking from 'expo-linking'
import { auth } from '../api'
import { Deck } from '../deck'
import { Button, Quad } from '../ui'

export default function Index() {
  const { data, isPending } = auth.useSession()
  if (isPending) return <View style={styles.screen} />
  if (data) return <Deck />
  return (
    <View style={styles.screen}>
      <View style={styles.logo}>
        <Quad width={220} height={220} />
        <View style={styles.card}>
          {[46, 86, 70, 84, 58].map((width, i) => (
            <View key={width} style={[styles.line, i === 1 && styles.bold, { width }]} />
          ))}
        </View>
      </View>
      <Text style={styles.title}>swipemail</Text>
      <Text style={styles.subtitle}>Clean up your inbox by swiping.</Text>
      <View style={styles.grow} />
      <Button
        label="continue with google"
        onPress={() => auth.signIn.social({ provider: 'google', callbackURL: Linking.createURL('/') })}
      />
      <Text style={styles.small}>swipemail never saves what's inside your emails.</Text>
    </View>
  )
}

const styles = StyleSheet.create((theme, rt) => ({
  screen: {
    flex: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    paddingHorizontal: 28,
    paddingTop: rt.insets.top + 73,
    paddingBottom: rt.insets.bottom + 28,
    backgroundColor: theme.colors.background,
  },
  logo: { alignSelf: 'center', width: 220, height: 220, overflow: 'hidden', borderRadius: 52 },
  card: {
    position: 'absolute',
    top: 40,
    left: 52,
    width: 116,
    height: 140,
    gap: 8,
    paddingVertical: 16,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: theme.colors.card,
    transform: [{ rotate: '-7deg' }],
  },
  line: { height: 6, borderRadius: 3, backgroundColor: theme.colors.edge },
  bold: { height: 9, marginBottom: 6, backgroundColor: theme.colors.text },
  title: {
    marginTop: 56,
    fontSize: 44,
    lineHeight: 48,
    fontWeight: '900',
    letterSpacing: -1.3,
    color: theme.colors.text,
  },
  subtitle: { marginTop: 12, fontSize: 22, lineHeight: 29, fontWeight: '700', color: theme.colors.text },
  grow: { flex: 1 },
  small: { marginTop: 22, fontSize: 13, lineHeight: 19, textAlign: 'center', color: theme.colors.muted },
}))
