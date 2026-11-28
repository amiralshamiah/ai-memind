import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

export interface Dose {
  event_id: string
  medication_id: string
  name: string
  dose: string | null
  due_at: string
  confirmed_at: string | null
  confirmed_by: string | null
  state: 'confirmed' | 'missed' | 'due' | 'later'
}

/** Today's doses (created idempotently by medication_day) and confirming one. */
export function useDoses(circleId: string) {
  const [doses, setDoses] = useState<Dose[]>([])
  const load = useCallback(async () => {
    const { data } = await supabase.rpc('medication_day', { p_circle_id: circleId })
    setDoses((data ?? []) as Dose[])
  }, [circleId])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])
  const confirm = async (id: string) => {
    await supabase.rpc('confirm_medication', { p_event_id: id })
    await load()
  }
  return { doses, confirm, reload: load }
}
