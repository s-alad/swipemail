import { Stack } from 'expo-router'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { colors } from '../theme'

const client = new QueryClient()

export default function Layout() {
  return (
    <QueryClientProvider client={client}>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.background }}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
      </GestureHandlerRootView>
    </QueryClientProvider>
  )
}
