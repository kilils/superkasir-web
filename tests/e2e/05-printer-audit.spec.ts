import { test, expect, type Page } from '@playwright/test'
import { OWNER, addProduct, db, newDevice } from './helpers'

/**
 * Printer thermal tiruan lewat Web Serial: semua byte yang dikirim aplikasi disimpan di window.__printed.
 * Izin port "diingat" di localStorage agar sambung ulang otomatis setelah muat ulang bisa diuji.
 */
const fakeSerial = () => {
  const w = window as unknown as { __printed: number[] }
  w.__printed = []
  const port = {
    writable: new WritableStream<Uint8Array>({ write(chunk) { for (const b of chunk) w.__printed.push(b) } }),
    getInfo: () => ({ usbVendorId: 0x0416, usbProductId: 0x5011 }),
    open: async () => {},
    close: async () => {},
  }
  Object.defineProperty(navigator, 'serial', {
    configurable: true,
    value: {
      requestPort: async () => { localStorage.setItem('fake-serial', '1'); return port },
      getPorts: async () => (localStorage.getItem('fake-serial') ? [port] : []),
    },
  })
}
/** Teks yang sudah dikirim ke printer (byte ASCII). */
const printed = (page: Page) => page.evaluate(() => String.fromCharCode(...(window as unknown as { __printed: number[] }).__printed))
const toast = (page: Page, text: string | RegExp) => expect(page.getByText(text).first()).toBeVisible()

test('printer thermal langsung, tiket dapur, riwayat shift, log aktivitas', async ({ browser }) => {
  test.setTimeout(150_000)
  const { ctx, page, errors } = await newDevice(browser, { name: 'Kasir Printer', kind: 'Kasir', staff: /^O Owner/, pin: OWNER.pin })
  await ctx.addInitScript(fakeSerial)
  const [dev] = await db(`select code from devices where name = 'Kasir Printer'`)

  // ---- Sambungkan printer serial & tes cetak
  await page.goto('/lainnya')
  await expect(page.getByTestId('printer-status')).toHaveText('Cetak lewat browser')
  await page.getByRole('link', { name: /^Printer/ }).click()
  await page.waitForURL(/printer/)
  await page.getByTestId('printer-kind-serial').click()
  await toast(page, /Tersambung: Port serial USB 0416:5011/)
  await expect(page.getByTestId('printer-state')).toHaveText('Tersambung')
  await page.getByTestId('printer-test').click()
  await toast(page, 'Halaman tes dikirim ke printer')
  expect(await printed(page)).toContain('TES PRINTER')
  expect(await printed(page)).toContain('Kertas 58mm - 32 karakter')

  // ---- Pengaturan: cetak otomatis, 2 salinan, cetak tiket dapur
  await page.goto('/pengaturan')
  await page.getByRole('switch', { name: 'Cetak struk otomatis setelah bayar' }).click()
  await page.getByRole('button', { name: 'Tambah salinan' }).click()
  await expect(page.getByTestId('receipt-copies')).toHaveText('2')
  await page.getByRole('switch', { name: 'Cetak tiket dapur' }).click()
  await page.getByRole('status').getByRole('button', { name: 'Simpan' }).click()
  await toast(page, 'Pengaturan disimpan')

  // ---- Muat ulang: printer tersambung otomatis
  await page.goto('/lainnya')
  await expect(page.getByTestId('printer-status')).toContainText('tersambung')
  await expect(page.getByTestId('printer-status')).not.toContainText('belum')

  // ---- Bayar: tiket dapur + 2 salinan struk dicetak otomatis
  await page.goto('/kasir')
  await page.getByRole('button', { name: 'Buka shift' }).click()
  await page.getByLabel('Modal awal').fill('50000')
  await page.getByRole('button', { name: 'Buka Shift' }).last().click()
  await toast(page, 'Shift dibuka')
  await addProduct(page, 'Teh', 'Es')
  await page.getByRole('button', { name: /^Bayar Rp/ }).click()
  await page.getByLabel('No. meja').fill('12')
  await page.getByRole('button', { name: 'Lanjutkan' }).click()
  await page.waitForURL(/bayar/)
  await page.getByRole('button', { name: 'Uang Pas' }).click()
  await page.getByRole('button', { name: 'Selesaikan Pembayaran' }).click()
  await page.waitForURL(/struk/, { timeout: 20_000 })
  const orderId = page.url().split('/struk/')[1]!.split('?')[0]!
  const [order] = await db(`select number, total from orders where id = $1`, [orderId])
  await expect.poll(async () => (await printed(page)).split(order.number).length - 1, { timeout: 15_000 }).toBe(3) // tiket + 2 struk
  const out = await printed(page)
  expect(out).toContain('TIKET DAPUR')
  expect(out).toContain('MEJA 12')
  expect(out.split('Pindai untuk struk digital').length - 1).toBe(2)
  expect(out).not.toContain('\x1bp\x00') // laci kas tidak dibuka (opsi mati)
  await expect(page.getByTestId('printer-chip')).toContainText('siap')

  // ---- Tutup shift kurang Rp2.000 -> laporan tercetak
  await page.goto('/shift')
  const expected = 50000 + Number(order.total)
  await page.getByLabel('Uang tunai dihitung').fill(String(expected - 2000))
  await page.getByRole('button', { name: 'Tutup Shift & Cetak Laporan' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Tutup Shift' }).click()
  await toast(page, 'Shift ditutup')
  await expect.poll(async () => (await printed(page)).includes('LAPORAN TUTUP SHIFT')).toBe(true)

  // ---- Riwayat shift
  await page.goto('/lainnya')
  await page.getByRole('link', { name: /^Riwayat Shift/ }).click()
  await page.waitForURL(/riwayat-shift/)
  const row = page.getByTestId('shift-table').getByRole('row').filter({ hasText: 'Kasir Printer' })
  await expect(row).toContainText('-Rp2.000')
  await row.click()
  await expect(page.getByTestId('shift-diff')).toHaveText('-Rp2.000')
  await page.getByRole('dialog').getByRole('button', { name: 'Cetak laporan' }).click()
  await expect.poll(async () => (await printed(page)).split('LAPORAN TUTUP SHIFT').length - 1).toBe(1) // buffer tiruan direset tiap muat halaman
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // ---- Log aktivitas (Owner)
  await page.goto('/lainnya')
  await page.getByRole('link', { name: /^Log Aktivitas/ }).click()
  await page.waitForURL(/log-aktivitas/)
  const list = page.getByTestId('audit-list')
  await expect(list).toContainText(`Tutup shift ${dev.code} (Owner): kas`)
  await expect(list).toContainText('Pengaturan diubah: cetak otomatis, cetak tiket dapur, salinan struk')
  await expect(list).toContainText(`Perangkat baru didaftarkan: Kasir Printer (${dev.code})`)
  await page.getByRole('button', { name: 'Shift', exact: true }).click()
  await expect(list.getByTestId('audit-summary').first()).toContainText('Tutup shift')
  await expect(list).not.toContainText('Pengaturan diubah')
  await page.getByRole('button', { name: 'Semua', exact: true }).click()
  await page.getByRole('button', { name: /^Pengaturan diubah: cetak otomatis, cetak tiket dapur, salinan struk / }).click()
  await expect(list).toContainText('Pengaturan diubah: gambar QRIS, teks bawah struk') // dari tes 04: hanya yang berubah
  await expect(list).toContainText('Salinan struk')

  // Pindah ke cetak browser
  await page.goto('/printer')
  await page.getByTestId('printer-kind-browser').click()
  await toast(page, 'Memakai cetak lewat browser')
  // Kembalikan pengaturan agar tes lain tidak terpengaruh
  await db(`update stores set settings = settings || '{"autoPrintReceipt": false, "receiptCopies": 1, "printKitchenOnSave": false}'::jsonb`)
  expect(errors).toEqual([])
  await ctx.close()
})
