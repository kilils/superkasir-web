/** Filter realtime Supabase ke cabang kerja (bila diketahui). */
export function branchFilter(): { filter?: string } {
  const id = useSession().branch?.id
  return id ? { filter: `branch_id=eq.${id}` } : {}
}
