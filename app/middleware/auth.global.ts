import type { Role } from '~/utils/settings'

declare module '#app' {
  interface PageMeta {
    minRole?: Role
    public?: boolean
    /** Hanya kantor pusat (Owner / Admin semua cabang). */
    hq?: boolean
  }
}

/** Halaman awal: perangkat dapur/TV atau peran Dapur -> layar dapur, selain itu kasir. */
export function homeFor(role: Role | undefined) {
  const kind = useDevice().device.value?.kind
  return role === 'KITCHEN' || kind === 'KITCHEN' || kind === 'TV' ? '/dapur' : '/kasir'
}

export default defineNuxtRouteMiddleware(async (to) => {
  if (to.meta.public) return
  const session = useSession()
  if (!session.ready) await session.restore()
  const { device } = useDevice()
  if (!device.value) return navigateTo('/perangkat')
  if (!session.staff) return to.path === '/login' ? undefined : navigateTo('/login')
  if (to.path === '/login' || to.path === '/') return navigateTo(homeFor(session.staff.role))
  if (to.meta.minRole && !session.can(to.meta.minRole)) return navigateTo(homeFor(session.staff.role))
  if (to.meta.hq && !session.hq) return navigateTo('/lainnya')
})
