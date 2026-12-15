/** Panggil route server yang butuh perangkat terdaftar + sesi staf (mis. kelola pengguna). */
export async function staffFetch<T>(url: string, opts: { method?: 'GET' | 'POST' | 'PATCH'; body?: Record<string, unknown> } = {}): Promise<T> {
  const { headers } = useDevice()
  const token = (await useSupabase().auth.getSession()).data.session?.access_token
  if (!token) throw new Error('Sesi tidak valid. Silakan masuk lagi.')
  try {
    return await $fetch<T>(url, { method: opts.method ?? 'GET', body: opts.body, headers: { ...headers(), Authorization: `Bearer ${token}` } })
  } catch (e) {
    throw new Error(errorMessage(e))
  }
}

/** Pesan ramah untuk pelanggaran unik/aturan dari Postgres. */
export function dbMessage(e: unknown, unique = 'Data dengan nama/kode ini sudah ada'): string {
  const any = e as { code?: string; message?: string }
  if (any?.code === '23505' || /duplicate key/.test(any?.message ?? '')) return unique
  if (/violates check constraint/.test(any?.message ?? '')) return 'Isian tidak valid'
  return errorMessage(e)
}
