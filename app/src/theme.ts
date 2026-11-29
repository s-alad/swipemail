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
  unsubscribe: '#ffb300',
}

const dark = { colors }

type themes = { dark: typeof dark }

declare module 'react-native-unistyles' {
  export interface UnistylesThemes extends themes {}
}

StyleSheet.configure({ themes: { dark }, settings: { initialTheme: 'dark' } })
