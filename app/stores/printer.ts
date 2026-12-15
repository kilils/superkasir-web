import { defineStore } from 'pinia'
import { dotsWidth, encodeEscPos } from '#shared/escpos'
import type { ReceiptDoc } from '#shared/receipt'
import {
  BleTransport, PrinterError, SerialTransport, UsbTransport, logoToMono, printerMessage, printerSupport, qrToMono,
  type PrinterKind, type Transport,
} from '~/utils/printer'

/** Pengaturan printer per perangkat (disimpan di perangkat ini saja). */
export interface PrinterConfig {
  kind: PrinterKind
  name: string
  bleId?: string
  usb?: { vendorId: number; productId: number; serialNumber?: string | null }
  serial?: { usbVendorId?: number; usbProductId?: number }
  baudRate: number
  cut: boolean
  drawer: boolean
  logo: boolean
  qr: boolean
}

const KEY = 'sk.printer'
const DEFAULT: PrinterConfig = { kind: 'browser', name: '', baudRate: 9600, cut: true, drawer: false, logo: true, qr: true }
export type PrinterStatus = 'browser' | 'disconnected' | 'connecting' | 'ready' | 'printing'
interface PrinterState { config: PrinterConfig; status: PrinterStatus; error: string }

export interface PrintJob {
  doc: ReceiptDoc
  /** Cetak logo toko di atas (struk & tagihan). */
  withLogo?: boolean
  /** Link struk digital → dicetak sebagai QR. */
  qrUrl?: string | null
  copies?: number
  /** Buka laci kas (hanya struk baru dengan pembayaran tunai). */
  openDrawer?: boolean
}

let transport: Transport | null = null

export const usePrinter = defineStore('printer', {
  state: (): PrinterState => ({
    config: { ...DEFAULT },
    status: 'browser',
    error: '',
  }),
  getters: {
    direct: (s) => s.config.kind !== 'browser',
    support: () => printerSupport(),
  },
  actions: {
    load() {
      try { this.config = { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { this.config = { ...DEFAULT } }
      this.status = this.direct ? 'disconnected' : 'browser'
    },
    save() { localStorage.setItem(KEY, JSON.stringify(this.config)) },

    /** Sambungkan ulang tanpa dialog (printer yang sudah pernah diizinkan). Diam bila tidak bisa. */
    async restore() {
      if (!this.direct || transport?.connected) return
      try {
        const c = this.config
        let t: Transport | null = null
        if (c.kind === 'usb' && c.usb && printerSupport().usb) t = await UsbTransport.known(c.usb)
        if (c.kind === 'serial' && printerSupport().serial) t = await SerialTransport.known(c.serial ?? {}, c.baudRate)
        if (c.kind === 'bluetooth' && c.bleId && printerSupport().bluetooth) t = await BleTransport.known(c.bleId)
        if (!t) return
        this.status = 'connecting'
        await (t as UsbTransport | SerialTransport | BleTransport).connect()
        transport = t
        this.status = 'ready'
      } catch { this.status = 'disconnected' }
    },

    /** Pilih & sambungkan printer (harus dari ketukan pengguna karena browser menampilkan dialog). */
    async pair(kind: Exclude<PrinterKind, 'browser'>) {
      this.error = ''
      await this.disconnect()
      this.status = 'connecting'
      try {
        let t: Transport
        if (kind === 'bluetooth') {
          const b = await BleTransport.request()
          this.config.bleId = b.device.id
          t = b
        } else if (kind === 'usb') {
          const u = await UsbTransport.request()
          this.config.usb = { vendorId: u.device.vendorId, productId: u.device.productId, serialNumber: u.device.serialNumber }
          t = u
        } else {
          const s = await SerialTransport.request(this.config.baudRate)
          const i = s.port.getInfo()
          this.config.serial = { usbVendorId: i.usbVendorId, usbProductId: i.usbProductId }
          t = s
        }
        transport = t
        this.config.kind = kind
        this.config.name = t.name
        this.save()
        this.status = 'ready'
      } catch (e) {
        this.status = this.direct ? 'disconnected' : 'browser'
        if (e instanceof DOMException && e.name === 'NotFoundError') return // dialog ditutup tanpa memilih
        this.error = printerMessage(e)
        throw new PrinterError(this.error)
      }
    },

    async disconnect() {
      const t = transport
      transport = null
      if (t) await t.close()
      this.status = this.direct ? 'disconnected' : 'browser'
    },

    async useBrowser() {
      await this.disconnect()
      this.config = { ...this.config, kind: 'browser', name: '', bleId: undefined, usb: undefined, serial: undefined }
      this.save()
      this.status = 'browser'
    },

    /** Kirim byte mentah ke printer. */
    async send(data: Uint8Array) {
      if (!transport) await this.restore()
      if (!transport) {
        throw new PrinterError(this.config.kind === 'bluetooth'
          ? 'Printer Bluetooth belum tersambung. Ketuk "Sambungkan printer".'
          : 'Printer belum tersambung. Buka Lainnya › Printer.')
      }
      this.status = 'printing'
      try {
        await transport.write(data)
        this.status = 'ready'
      } catch (e) {
        this.status = transport?.connected ? 'ready' : 'disconnected'
        throw new PrinterError(`Gagal mencetak: ${printerMessage(e)}`)
      }
    },

    /** Cetak dokumen struk ke printer thermal. */
    async print(job: PrintJob) {
      const session = useSession()
      const s = session.settings
      const dots = dotsWidth(s.paperWidthMm)
      const logo = job.withLogo && this.config.logo && s.logoUrl ? await logoToMono(s.logoUrl, dots) : null
      const qr = job.qrUrl && this.config.qr ? { image: qrToMono(job.qrUrl, dots), caption: 'Pindai untuk struk digital' } : null
      const copies = Math.min(5, Math.max(1, job.copies ?? 1))
      for (let i = 0; i < copies; i++) {
        await this.send(encodeEscPos(job.doc, { logo, qr, cut: this.config.cut, drawer: i === 0 && !!job.openDrawer && this.config.drawer }))
      }
    },
  },
})
