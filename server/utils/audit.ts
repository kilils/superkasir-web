import type { SupabaseClient } from '@supabase/supabase-js'

export interface AuditEntry {
  storeId: string
  actor: { id: string; name: string; role: string } | null
  deviceId?: string | null
  action: string
  summary: string
  details?: Record<string, unknown>
}

export const ROLE_ID: Record<string, string> = { OWNER: 'Owner', ADMIN: 'Admin', CASHIER: 'Kasir', KITCHEN: 'Dapur' }

/** Catat aksi dari server ke log aktivitas. Gagal mencatat tidak membatalkan aksinya. */
export async function audit(db: SupabaseClient, e: AuditEntry) {
  const { error } = await db.from('audit_log').insert({
    store_id: e.storeId, staff_id: e.actor?.id ?? null, staff_name: e.actor?.name ?? '', staff_role: e.actor?.role ?? '',
    device_id: e.deviceId ?? null, action: e.action, summary: e.summary.slice(0, 300), details: e.details ?? {},
  })
  if (error) console.error('[audit]', e.action, error.message)
}
