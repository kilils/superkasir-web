/**
 * Ubah ReceiptDoc menjadi perintah ESC/POS untuk printer thermal 58/80 mm — sama dengan EscPos.kt di Android.
 * Murni (tanpa API browser) agar bisa diuji unit; gambar diberikan sebagai MonoImage yang sudah dikonversi.
 */
import type { ReceiptDoc } from './receipt'

/** Gambar hitam-putih 1 bit per piksel, baris dikemas per 8 piksel (MSB = kiri). Lebar kelipatan 8. */
export interface MonoImage { width: number; height: number; data: Uint8Array }

export interface EscPosOptions {
  /** Gambar di atas struk (logo), sudah dikonversi ke MonoImage. */
  logo?: MonoImage | null
  /** Gambar di bawah struk (mis. QR struk digital) beserta keterangannya. */
  qr?: { image: MonoImage; caption: string } | null
  /** Potong kertas otomatis di akhir (GS V). */
  cut?: boolean
  /** Buka laci kas (ESC p) sebelum mencetak. */
  drawer?: boolean
}

/** Lebar area cetak dalam titik (203 dpi): 58 mm = 384, 80 mm = 576. */
export const dotsWidth = (paperWidthMm: number) => (paperWidthMm >= 80 ? 576 : 384)

const ESC = 0x1b
const GS = 0x1d
const LF = 0x0a

const REPLACE: Record<string, string> = {
  '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', '•': '*', '×': 'x', '÷': '/',
  ' ': ' ', '€': 'E', '°': 'o', '²': '2', '³': '3', '½': '1/2',
}

/** Teks aman untuk printer (ASCII): huruf beraksen dihilangkan aksennya, karakter lain jadi '?'. */
export function toPrinterText(s: string): string {
  let out = ''
  for (const ch of s.normalize('NFKD')) {
    if (/[̀-ͯ]/.test(ch)) continue
    const code = ch.codePointAt(0)!
    if (code >= 0x20 && code <= 0x7e) out += ch
    else out += REPLACE[ch] ?? '?'
  }
  return out
}

class Bytes {
  private chunks: number[] = []
  push(...b: number[]) { for (const x of b) this.chunks.push(x & 0xff) }
  pushArray(a: ArrayLike<number>) { for (let i = 0; i < a.length; i++) this.chunks.push(a[i]! & 0xff) }
  text(s: string) { for (const ch of toPrinterText(s)) this.chunks.push(ch.charCodeAt(0)) }
  get result() { return Uint8Array.from(this.chunks) }
}

/** Perintah raster GS v 0, dipecah per pita agar buffer printer murah tidak penuh. */
export function rasterCommands(img: MonoImage, band = 128): Uint8Array {
  const out = new Bytes()
  const bpr = img.width / 8
  for (let y0 = 0; y0 < img.height; y0 += band) {
    const h = Math.min(band, img.height - y0)
    out.push(GS, 0x76, 0x30, 0x00, bpr & 0xff, (bpr >> 8) & 0xff, h & 0xff, (h >> 8) & 0xff)
    out.pushArray(img.data.subarray(y0 * bpr, (y0 + h) * bpr))
  }
  return out.result
}

export function encodeEscPos(doc: ReceiptDoc, opts: EscPosOptions = {}): Uint8Array {
  const b = new Bytes()
  b.push(ESC, 0x40) // inisialisasi
  if (opts.drawer) b.push(ESC, 0x70, 0x00, 0x19, 0xfa)
  const align = (a: 0 | 1 | 2) => b.push(ESC, 0x61, a)
  if (opts.logo) { align(1); b.pushArray(rasterCommands(opts.logo)); b.push(LF); align(0) }
  for (const l of doc.lines) {
    if (l.align === 'center') align(1)
    if (l.bold) b.push(ESC, 0x45, 1)
    if (l.big) b.push(GS, 0x21, 0x11)
    b.text(l.align === 'center' ? l.text.trim() : l.text.replace(/\s+$/, ''))
    b.push(LF)
    if (l.big) b.push(GS, 0x21, 0x00)
    if (l.bold) b.push(ESC, 0x45, 0)
    if (l.align === 'center') align(0)
  }
  if (opts.qr) {
    b.push(LF); align(1)
    b.pushArray(rasterCommands(opts.qr.image))
    b.text(opts.qr.caption); b.push(LF)
    align(0)
  }
  b.push(ESC, 0x64, 3) // maju 3 baris agar teks terakhir melewati pisau
  if (opts.cut) b.push(GS, 0x56, 0x42, 0x00)
  return b.result
}

/**
 * Konversi piksel RGBA (sudah diperkecil ke lebar target) ke MonoImage dengan dithering Floyd–Steinberg.
 * Piksel transparan dianggap putih. Lebar dibulatkan ke atas ke kelipatan 8 (sisa diisi putih).
 */
export function rgbaToMono(rgba: ArrayLike<number>, width: number, height: number): MonoImage {
  const w8 = Math.ceil(width / 8) * 8
  const gray = new Float32Array(w8 * height).fill(255)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4
    const a = rgba[i + 3]! / 255
    const l = 0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!
    gray[y * w8 + x] = l * a + 255 * (1 - a)
  }
  const bpr = w8 / 8
  const data = new Uint8Array(bpr * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < w8; x++) {
    const i = y * w8 + x
    const old = gray[i]!
    const black = old < 128
    const err = old - (black ? 0 : 255)
    if (black) data[y * bpr + (x >> 3)]! |= 0x80 >> (x & 7)
    if (x + 1 < w8) gray[i + 1]! += (err * 7) / 16
    if (y + 1 < height) {
      if (x > 0) gray[i + w8 - 1]! += (err * 3) / 16
      gray[i + w8]! += (err * 5) / 16
      if (x + 1 < w8) gray[i + w8 + 1]! += err / 16
    }
  }
  return { width: w8, height, data }
}

/** Matriks QR (true = modul hitam) menjadi MonoImage, tiap modul `scale` titik, tanpa dithering. */
export function matrixToMono(matrix: boolean[][], scale: number): MonoImage {
  const n = matrix.length
  const w = n * scale
  const w8 = Math.ceil(w / 8) * 8
  const pad = Math.floor((w8 - w) / 2)
  const bpr = w8 / 8
  const data = new Uint8Array(bpr * w)
  for (let y = 0; y < w; y++) {
    const row = matrix[Math.floor(y / scale)]!
    for (let x = 0; x < w; x++) {
      if (row[Math.floor(x / scale)]) { const px = x + pad; data[y * bpr + (px >> 3)]! |= 0x80 >> (px & 7) }
    }
  }
  return { width: w8, height: w, data }
}
