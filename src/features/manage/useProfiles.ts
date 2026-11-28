import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

/** Display names for user ids the viewer may see (RLS: people who share a circle). */
export function useProfiles(ids: (string | null | undefined)[]) {
  const [names, setNames] = useState<Record<string, string>>({})
  const key = [...new Set(ids.filter(Boolean))].sort().join(',')
  useEffect(() => {
    if (!key) return
    let active = true
    void supabase
      .from('profiles')
      .select('user_id, display_name')
      .in('user_id', key.split(','))
      .then(({ data }) => {
        if (!active || !data) return
        setNames(Object.fromEntries(data.map((p) => [p.user_id as string, (p.display_name as string | null) ?? ''])))
      })
    return () => {
      active = false
    }
  }, [key])
  return names
}
