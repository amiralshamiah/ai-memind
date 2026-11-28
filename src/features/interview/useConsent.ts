import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

/** Current state of consents for UI decisions; the server checks again on every call. */
export function useConsents(circleId: string, keys: string[]) {
  const [state, setState] = useState<Record<string, boolean> | null>(null)
  const k = keys.join(',')
  useEffect(() => {
    void supabase
      .from('consents_current')
      .select('key, granted')
      .eq('circle_id', circleId)
      .in('key', k.split(','))
      .then(({ data }) => setState(Object.fromEntries((data ?? []).map((r) => [r.key as string, Boolean(r.granted)]))))
  }, [circleId, k])
  return state
}
