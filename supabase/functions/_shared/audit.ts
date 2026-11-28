import type { SupabaseClient } from "@supabase/supabase-js"

export interface AuditEntry {
  circle_id: string
  actor_user_id: string | null
  action: string
  target_table?: string
  target_id?: string
  details?: Record<string, unknown>
}

export async function writeAudit(admin: SupabaseClient, entry: AuditEntry) {
  const { error } = await admin.from('audit_log').insert({ details: {}, ...entry })
  if (error) throw new Error(`audit write failed: ${error.message}`)
}
