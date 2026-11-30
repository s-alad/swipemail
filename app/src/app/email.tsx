import { router, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { email } from '../api'
import { Reader } from '../deck'
import { day, Loading } from '../ui'

export default function Email() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { data } = useQuery(email(id))
  return data ? <Reader email={data} note={day(data.date)} onClose={router.back} /> : <Loading />
}
