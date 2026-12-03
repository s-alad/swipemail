import { StyleSheet } from 'react-native-unistyles'

export const colors = {
  background: '#09090b',
  card: '#18181b',
  line: '#27272a',
  edge: '#3f3f46',
  faint: '#52525b',
  muted: '#a1a1aa',
  soft: '#d4d4d8',
  text: '#fafafa',
  delete: '#ff1f3d',
  archive: '#2f7bff',
  folder: '#9b5cff',
  keep: '#00c46a',
  read: '#00bcd4',
  unsubscribe: '#ffb300',
}

export const page = { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center' } as const

declare module 'react-native-unistyles' {
  export interface UnistylesThemes {
    dark: { colors: typeof colors }
  }
}

StyleSheet.configure({ themes: { dark: { colors } }, settings: { initialTheme: 'dark' } })
