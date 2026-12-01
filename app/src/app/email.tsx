import { router, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { email } from '../api'
import { Reader } from '../deck'
import { Loading } from '../ui'

export default function Email() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { data } = useQuery(email(id))
  return data ? <Reader email={data} onClose={router.back} /> : <Loading />
}
