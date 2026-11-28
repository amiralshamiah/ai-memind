import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { MyCircle } from './types'

interface State {
  circles: MyCircle[]
  loading: boolean
  error: boolean
}

export function useMyCircles() {
  const [state, setState] = useState<State>({ circles: [], loading: true, error: false })

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: false }))
    const { data, error } = await supabase.rpc('my_circles')
    if (error) {
      setState({ circles: [], loading: false, error: true })
      return
    }
    setState({ circles: (data ?? []) as MyCircle[], loading: false, error: false })
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on mount
    void load()
  }, [load])

  return { ...state, reload: load }
}
