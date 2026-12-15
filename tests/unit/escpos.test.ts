import { describe, it, expect } from 'vitest'
import { dotsWidth, encodeEscPos, matrixToMono, rasterCommands, rgbaToMono, toPrinterText } from '#shared/escpos'
import { ReceiptDoc, buildKitchenTicket, buildTestPage } from '#shared/receipt'

const ascii = (b: Uint8Array) => Array.from(b, (x) => (x >= 0x20 && x <= 0x7e ? String.fromCharCode(x) : x === 0x0a ? '\n' : '·')).join('')
const has = (b: Uint8Array, seq: number[]) => {
  outer: for (let i = 0; i <= b.length - seq.length; i++) {
    for (let j = 0; j < seq.length; j++) if (b[i + j] !== seq[j]) continue outer
    return true
  }
  return false
}

describe('ESC/POS', () => {
  it('lebar titik per kertas', () => {
    expect(dotsWidth(58)).toBe(384)
    expect(dotsWidth(80)).toBe(576)
  })

  it('teks jadi ASCII aman', () => {
    expect(toPrinterText('Café – “Sofiah” 😀')).toBe('Cafe - "Sofiah" ?')
    expect(toPrinterText('Rp15.000')).toBe('Rp15.000')
  })

  it('format baris: tebal, tengah, besar, potong, laci', () => {
    const d = new ReceiptDoc(32)
    d.center('AYAM WARKOP', { bold: true, big: true })
    d.row('TOTAL', 'Rp15.000', { bold: true })
    const b = encodeEscPos(d, { cut: true, drawer: true })
    expect(Array.from(b.slice(0, 2))).toEqual([0x1b, 0x40])
    expect(has(b, [0x1b, 0x70, 0x00, 0x19, 0xfa])).toBe(true) // laci
    expect(has(b, [0x1b, 0x61, 1])).toBe(true) // rata tengah
    expect(has(b, [0x1d, 0x21, 0x11])).toBe(true) // huruf besar
    expect(has(b, [0x1b, 0x45, 1])).toBe(true) // tebal
    expect(Array.from(b.slice(-4))).toEqual([0x1d, 0x56, 0x42, 0x00]) // potong
    const text = ascii(b)
    expect(text).toContain('AYAM WARKOP')
    expect(text).toMatch(/TOTAL {2,}Rp15\.000/)
  })

  it('tanpa potong & laci bila dimatikan', () => {
    const d = new ReceiptDoc(32)
    d.text('x')
    const b = encodeEscPos(d, { cut: false, drawer: false })
    expect(has(b, [0x1d, 0x56])).toBe(false)
    expect(has(b, [0x1b, 0x70])).toBe(false)
  })

  it('gambar: dithering, kelipatan 8, pita raster', () => {
    const w = 10, h = 3
    const rgba = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < w * h; i++) rgba.set(i % w < 5 ? [0, 0, 0, 255] : [255, 255, 255, 255], i * 4)
    const m = rgbaToMono(rgba, w, h)
    expect(m.width).toBe(16)
    expect(m.data.length).toBe(2 * 3)
    expect(m.data[0]).toBe(0b11111000) // 5 piksel hitam di kiri
    expect(m.data[1]).toBe(0) // sisa padding putih
    const cmd = rasterCommands({ width: 8, height: 300, data: new Uint8Array(300) }, 128)
    // 3 pita: 128 + 128 + 44 baris, masing-masing 8 byte header + data
    expect(cmd.length).toBe(3 * 8 + 300)
    expect(Array.from(cmd.slice(0, 8))).toEqual([0x1d, 0x76, 0x30, 0, 1, 0, 128, 0])
  })

  it('QR → gambar dengan skala modul', () => {
    const m = matrixToMono([[true, false], [false, true]], 4)
    expect(m.width).toBe(8)
    expect(m.height).toBe(8)
    expect(m.data[0]).toBe(0b11110000)
    expect(m.data[7]).toBe(0b00001111)
  })

  it('logo & QR ikut terkirim', () => {
    const d = new ReceiptDoc(32)
    d.text('isi')
    const img = { width: 8, height: 1, data: new Uint8Array([0xff]) }
    const b = encodeEscPos(d, { logo: img, qr: { image: img, caption: 'Pindai untuk struk digital' } })
    expect(ascii(b)).toContain('Pindai untuk struk digital')
    expect(b.filter((x, i) => x === 0x1d && b[i + 1] === 0x76).length).toBe(2)
  })
})

describe('tiket dapur & halaman tes', () => {
  it('tiket tambahan dengan meja, add-on, catatan', () => {
    const doc = buildKitchenTicket({
      paperWidthMm: 58, number: 'INV261215-K1-0001', channelName: 'Dine In', customerName: 'Budi', tableNo: '7', cashierName: 'Rina',
      isAddition: true, note: 'cepat', at: '2026-12-15T05:00:00Z',
      items: [{ name: 'Ayam Geprek', qty: 2, modifiers: ['Level 3'], note: 'tanpa nasi' }],
    }, 'Asia/Jakarta')
    const t = doc.lines.map((l) => l.text).join('\n')
    expect(t).toContain('TAMBAHAN')
    expect(t).toContain('MEJA 7')
    expect(t).toContain('2 x Ayam Geprek')
    expect(t).toContain('+ Level 3')
    expect(t).toContain('* tanpa nasi')
    expect(t).toContain('Catatan: cepat')
    expect(t).toContain('15/12/26 12:00')
    expect(doc.lines.every((l) => l.text.length <= 32)).toBe(true)
  })
  it('halaman tes 80 mm = 48 kolom', () => {
    const doc = buildTestPage('Ayam Warkop Sofiah', 80, 'EPPOS')
    expect(doc.cols).toBe(48)
    expect(doc.lines.some((l) => l.text === '1234567890'.repeat(5).slice(0, 48))).toBe(true)
  })
})
