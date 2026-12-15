/** Perangkat terdaftar (token disimpan di browser ini saja). */
export interface DeviceInfo { id: string; name: string; code: string; kind: 'POS' | 'KITCHEN' | 'TV' }

const KEY = 'sk-device'

export function useDevice() {
  const device = useState<(DeviceInfo & { token: string }) | null>('device', () => {
    if (import.meta.server) return null
    try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null }
  })
  function save(token: string, info: DeviceInfo) {
    device.value = { ...info, token }
    localStorage.setItem(KEY, JSON.stringify(device.value))
  }
  function forget() {
    device.value = null
    localStorage.removeItem(KEY)
  }
  const headers = (): Record<string, string> => (device.value ? { 'x-device-token': device.value.token } : {})
  return { device, save, forget, headers }
}
