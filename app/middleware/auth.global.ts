import type { Role } from '~/utils/settings'

declare module '#app' {
  interface PageMeta { minRole?: Role; public?: boolean }
}

export const homeFor = (role: Role | undefined) => (role === 'KITCHEN' ? '/dapur' : '/kasir')

export default defineNuxtRouteMiddleware(async (to) => {
  if (to.meta.public) return
  const session = useSession()
  if (!session.ready) await session.restore()
  const { device } = useDevice()
  if (!device.value) return navigateTo('/perangkat')
  if (!session.staff) return to.path === '/login' ? undefined : navigateTo('/login')
  if (to.path === '/login' || to.path === '/') return navigateTo(homeFor(session.staff.role))
  if (to.meta.minRole && !session.can(to.meta.minRole)) return navigateTo(homeFor(session.staff.role))
})
