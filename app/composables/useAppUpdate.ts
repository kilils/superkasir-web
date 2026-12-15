/** Service worker versi baru yang menunggu dipasang (tampil sebagai tombol "Perbarui"). */
export const useAppUpdate = () => useState<ServiceWorker | null>('sk-app-update', () => null)

export function applyAppUpdate() {
  useAppUpdate().value?.postMessage({ type: 'SKIP_WAITING' })
}
