import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

export interface LegacyState {
  status: 'reported' | 'confirmed'
  reported_by: string | null
  reported_at: string
  date_of_death: string
  confirmations: { user_id: string; role: string; at: string }[]
  applied_option: 'delete' | 'archive' | 'twin' | null
  twin_until: string | null
  delete_after: string | null
}

export function useLegacyState(circleId: string) {
  const [state, setState] = useState<LegacyState | null>(null)
  const reload = useCallback(async () => {
    const { data } = await supabase
      .from('legacy_state')
      .select('status, reported_by, reported_at, date_of_death, confirmations, applied_option, twin_until, delete_after')
      .eq('circle_id', circleId)
      .maybeSingle()
    setState((data as LegacyState | null) ?? null)
  }, [circleId])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void reload()
  }, [reload])
  return { state, reload }
}
