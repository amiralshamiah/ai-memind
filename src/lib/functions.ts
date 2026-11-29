import { supabase } from './supabase'

export class FunctionError extends Error {
  constructor(
    public status: number,
    public code: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(code)
  }
}

/** Calls an Edge Function. Errors come back as stable codes (see src/locales/de/manage.json "errors"). */
export async function callFunction<T>(name: string, body: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${name}`
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        ...(data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {}),
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY ?? '',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
  } catch {
    throw new FunctionError(0, 'network')
  }
  const json = (await res.json().catch(() => null)) as (Record<string, unknown> & { error?: string }) | null
  if (!res.ok) {
    const { error, ...extra } = json ?? {}
    throw new FunctionError(res.status, typeof error === 'string' ? error : 'internal', extra)
  }
  return json as T
}

/** Error code from an RPC (Postgres exception message) or a function call. */
export function errorCode(err: unknown): string {
  if (err instanceof FunctionError) return err.code
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    const m = err.message
    return /^[a-z_]+$/.test(m) ? m : 'generic'
  }
  return 'generic'
}

/** Calls an Edge Function that answers with a file (audio, PDF). Errors as in callFunction. */
export async function callFunctionBlob(name: string, body: unknown): Promise<Blob> {
  const { data } = await supabase.auth.getSession()
  let res: Response
  try {
    res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${name}`, {
      method: 'POST',
      headers: {
        ...(data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {}),
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY ?? '',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
  } catch {
    throw new FunctionError(0, 'network')
  }
  if (!res.ok) {
    const json = (await res.json().catch(() => null)) as { error?: string } | null
    throw new FunctionError(res.status, json?.error ?? 'internal')
  }
  return res.blob()
}

/** The cloned voice answers with audio. */
export const callFunctionAudio = callFunctionBlob
