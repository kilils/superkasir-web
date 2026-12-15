export default defineEventHandler(async () => {
  const db = supabaseAdmin()
  const { count, error } = await db.from('staff').select('id', { count: 'exact', head: true }).eq('role', 'OWNER')
  if (error) dbError(error)
  return { needsSetup: !count, needsCode: !!useRuntimeConfig().setupCode }
})
