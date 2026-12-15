/**
 * Sambungan ke printer thermal langsung dari browser (Chrome/Edge):
 * - Bluetooth (BLE) lewat Web Bluetooth — Chrome Android & PC.
 * - USB lewat WebUSB — Chrome/Edge PC (di Windows kadang perlu driver WinUSB).
 * - Serial lewat Web Serial — printer USB-serial atau Bluetooth klasik yang muncul sebagai port COM.
 */
import { matrixToMono, rgbaToMono, type MonoImage } from '#shared/escpos'
import { encode as qrEncode } from 'uqr'

export type PrinterKind = 'browser' | 'bluetooth' | 'usb' | 'serial'
export const PRINTER_KINDS: Record<PrinterKind, { label: string; hint: string }> = {
  browser: { label: 'Cetak lewat browser', hint: 'Dialog cetak bawaan browser. Jalan di semua perangkat, termasuk iPhone/iPad.' },
  bluetooth: { label: 'Bluetooth', hint: 'Printer Bluetooth (BLE). Chrome di Android atau PC. Tidak didukung di iPhone/iPad.' },
  usb: { label: 'USB', hint: 'Printer USB ke PC/laptop. Chrome atau Edge.' },
  serial: { label: 'Serial / COM', hint: 'Printer USB-serial atau Bluetooth yang sudah dipasangkan di Windows (muncul sebagai port COM).' },
}

export interface Transport {
  readonly name: string
  write(data: Uint8Array): Promise<void>
  close(): Promise<void>
  readonly connected: boolean
}

export class PrinterError extends Error {}

export function printerMessage(e: unknown): string {
  if (e instanceof PrinterError) return e.message
  if (e instanceof DOMException) {
    if (e.name === 'SecurityError') return 'Browser menolak akses printer. Buka situs lewat HTTPS dan izinkan akses.'
    if (e.name === 'NetworkError') return 'Printer tidak terjangkau. Pastikan printer menyala dan dekat.'
    if (e.name === 'NotFoundError') return 'Printer tidak ditemukan'
    return e.message || e.name
  }
  return e instanceof Error ? e.message : String(e)
}


const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function printerSupport() {
  const n = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { serial?: unknown; usb?: unknown; bluetooth?: unknown })
  return { bluetooth: !!n?.bluetooth, usb: !!n?.usb, serial: !!n?.serial }
}

// ------------------------------------------------------------------ Bluetooth (BLE)

/** Layanan BLE yang umum dipakai printer thermal murah (EPPOS, Panda, Xprinter, dsb.). */
export const BLE_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
]

export class BleTransport implements Transport {
  private ch: BluetoothRemoteGATTCharacteristic | null = null
  private chunk = 128
  constructor(readonly device: BluetoothDevice) {}
  get name() { return this.device.name || 'Printer Bluetooth' }
  get connected() { return !!this.device.gatt?.connected && !!this.ch }

  static async request(): Promise<BleTransport> {
    const device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES })
    const t = new BleTransport(device)
    await t.connect()
    return t
  }

  /** Perangkat yang sudah pernah diizinkan (hanya bila browser mendukung getDevices). */
  static async known(id: string): Promise<BleTransport | null> {
    const bt = navigator.bluetooth as Bluetooth & { getDevices?: () => Promise<BluetoothDevice[]> }
    if (!bt.getDevices) return null
    const d = (await bt.getDevices()).find((x) => x.id === id)
    return d ? new BleTransport(d) : null
  }

  async connect() {
    if (!this.device.gatt) throw new PrinterError('Perangkat ini bukan printer Bluetooth LE')
    const server = await this.device.gatt.connect()
    const services = await server.getPrimaryServices().catch(() => [] as BluetoothRemoteGATTService[])
    for (const s of services) {
      const chars = await s.getCharacteristics().catch(() => [] as BluetoothRemoteGATTCharacteristic[])
      const c = chars.find((x) => x.properties.writeWithoutResponse) ?? chars.find((x) => x.properties.write)
      if (c) { this.ch = c; return }
    }
    this.device.gatt.disconnect()
    throw new PrinterError('Printer tidak dikenali. Pastikan printer mendukung Bluetooth LE (BLE).')
  }

  async write(data: Uint8Array) {
    if (!this.connected) await this.connect()
    const ch = this.ch!
    const noResp = ch.properties.writeWithoutResponse
    for (let i = 0; i < data.length;) {
      const part = data.slice(i, i + this.chunk)
      try {
        if (noResp) await ch.writeValueWithoutResponse(part)
        else await ch.writeValueWithResponse(part)
        i += part.length
        if (noResp) await sleep(12)
      } catch (e) {
        // Beberapa printer hanya menerima paket kecil (MTU 23): ulangi potongan ini dengan 20 byte.
        if (this.chunk > 20) { this.chunk = 20; continue }
        throw e
      }
    }
  }

  async close() { this.device.gatt?.disconnect(); this.ch = null }
}

// ------------------------------------------------------------------ USB

export class UsbTransport implements Transport {
  private ep = 0
  private iface = 0
  constructor(readonly device: USBDevice) {}
  get name() { return this.device.productName || 'Printer USB' }
  get connected() { return this.device.opened && this.ep > 0 }

  static async request() {
    const t = new UsbTransport(await navigator.usb.requestDevice({ filters: [] }))
    await t.connect()
    return t
  }

  static async known(serial: { vendorId: number; productId: number; serialNumber?: string | null }) {
    const list = await navigator.usb.getDevices()
    const d = list.find((x) => x.vendorId === serial.vendorId && x.productId === serial.productId
      && (!serial.serialNumber || x.serialNumber === serial.serialNumber))
    return d ? new UsbTransport(d) : null
  }

  async connect() {
    const d = this.device
    if (!d.opened) await d.open()
    if (!d.configuration) await d.selectConfiguration(1)
    for (const itf of d.configuration!.interfaces) {
      for (const alt of itf.alternates) {
        const out = alt.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk')
        if (!out) continue
        try {
          await d.claimInterface(itf.interfaceNumber)
        } catch {
          throw new PrinterError('Printer dipakai driver lain. Di Windows: pasang driver WinUSB (Zadig) untuk printer ini, atau pakai pilihan Serial/cetak browser.')
        }
        if (alt.alternateSetting !== 0) await d.selectAlternateInterface(itf.interfaceNumber, alt.alternateSetting)
        this.iface = itf.interfaceNumber
        this.ep = out.endpointNumber
        return
      }
    }
    throw new PrinterError('Perangkat USB ini bukan printer')
  }

  async write(data: Uint8Array) {
    if (!this.connected) await this.connect()
    for (let i = 0; i < data.length; i += 4096) {
      const r = await this.device.transferOut(this.ep, data.slice(i, i + 4096))
      if (r.status !== 'ok') throw new PrinterError('Printer USB menolak data')
    }
  }

  async close() {
    try { if (this.ep) await this.device.releaseInterface(this.iface); await this.device.close() } catch { /* sudah tertutup */ }
    this.ep = 0
  }
}

// ------------------------------------------------------------------ Serial

export class SerialTransport implements Transport {
  private open = false
  constructor(readonly port: SerialPort, readonly baudRate: number) {}
  get name() {
    const i = this.port.getInfo()
    return i.usbVendorId ? `Port serial USB ${i.usbVendorId.toString(16).padStart(4, '0')}:${(i.usbProductId ?? 0).toString(16).padStart(4, '0')}` : 'Port serial / COM'
  }
  get connected() { return this.open }

  static async request(baudRate: number) {
    const t = new SerialTransport(await navigator.serial.requestPort(), baudRate)
    await t.connect()
    return t
  }

  static async known(info: { usbVendorId?: number; usbProductId?: number }, baudRate: number) {
    const ports = await navigator.serial.getPorts()
    const p = ports.find((x) => { const i = x.getInfo(); return i.usbVendorId === info.usbVendorId && i.usbProductId === info.usbProductId }) ?? (ports.length === 1 ? ports[0] : undefined)
    return p ? new SerialTransport(p, baudRate) : null
  }

  async connect() {
    if (this.open) return
    try {
      await this.port.open({ baudRate: this.baudRate })
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'InvalidStateError')) throw e // sudah terbuka
    }
    this.open = true
  }

  async write(data: Uint8Array) {
    if (!this.open) await this.connect()
    if (!this.port.writable) throw new PrinterError('Port serial tidak bisa ditulis')
    const w = this.port.writable.getWriter()
    try {
      for (let i = 0; i < data.length; i += 1024) await w.write(data.slice(i, i + 1024))
    } finally { w.releaseLock() }
  }

  async close() { try { await this.port.close() } catch { /* sudah tertutup */ } this.open = false }
}

// ------------------------------------------------------------------ gambar

const logoCache = new Map<string, MonoImage>()

/** Logo toko (data URL) → MonoImage, maks. 60% lebar kertas (sama dengan tampilan struk). */
export async function logoToMono(src: string, maxDots: number): Promise<MonoImage | null> {
  const key = `${maxDots}:${src.length}:${src.slice(-64)}`
  if (logoCache.has(key)) return logoCache.get(key)!
  const img = new Image()
  img.src = src
  try { await img.decode() } catch { return null }
  const w = Math.max(8, Math.min(Math.floor(maxDots * 0.6), img.naturalWidth))
  const h = Math.max(1, Math.min(Math.round((img.naturalHeight * w) / img.naturalWidth), 200))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)
  const mono = rgbaToMono(ctx.getImageData(0, 0, w, h).data, w, h)
  logoCache.set(key, mono)
  return mono
}

/** QR untuk link struk digital, ±26 mm seperti di layar. */
export function qrToMono(url: string, maxDots: number): MonoImage {
  const { data } = qrEncode(url, { ecc: 'M', border: 1 })
  const scale = Math.max(2, Math.floor(Math.min(208, maxDots * 0.6) / data.length))
  return matrixToMono(data, scale)
}
