import { test, expect } from '@playwright/test'
import { addProduct, db, newDevice, KASIR_PIN, DAPUR_PIN } from './helpers'

test('Tahap 2: dapur realtime, siap diantar, open bill, tambahan, batal, menu habis', async ({ browser }) => {
  const kasir = await newDevice(browser, { name: 'Kasir Depan', kind: 'Kasir', staff: /^K Kasir/, pin: KASIR_PIN })
  const dapur = await newDevice(browser, { name: 'Tablet Dapur', kind: 'Tablet Dapur', staff: /^D Dapur/, pin: DAPUR_PIN })
  const k = kasir.page
  const d = dapur.page
  await expect(d).toHaveURL(/dapur/)
  await expect(d.getByText('Tersambung')).toBeVisible()

  // Kasir: simpan open bill -> langsung muncul di dapur
  await addProduct(k, 'Ayam Geprek', 'Level 2')
  await k.getByRole('button', { name: 'Simpan' }).click()
  await k.getByRole('dialog', { name: 'Buka Shift' }).getByRole('button', { name: 'Buka Shift' }).click()
  await k.getByLabel('No. meja').fill('12')
  await k.getByRole('textbox', { name: 'Nama pemesan' }).fill('Sari')
  await k.getByRole('button', { name: 'Lanjutkan' }).click()
  await expect(k.getByText(/disimpan & dikirim ke dapur/)).toBeVisible()

  const ticket = d.locator('article', { hasText: 'Meja 12 • Sari' })
  await expect(ticket).toBeVisible({ timeout: 10_000 })
  await expect(ticket.getByText('1× Ayam Geprek')).toBeVisible()
  await expect(ticket.getByText('+ Level 2')).toBeVisible()
  await ticket.getByRole('button', { name: /Ayam Geprek/ }).click() // centang item
  await expect(ticket.getByRole('button', { name: /Ayam Geprek/ })).toHaveAttribute('aria-pressed', 'true')
  await ticket.getByRole('button', { name: 'Mulai Masak' }).click()
  await ticket.getByRole('button', { name: 'Siap Diantar' }).click()

  // Kasir: banner "Siap diantar"
  const banner = k.getByTestId('ready-banner')
  await expect(banner).toContainText('Siap diantar: Meja 12 • Sari', { timeout: 10_000 })
  await banner.getByRole('button', { name: 'Sudah Diantar' }).click()
  await expect(banner).toHaveCount(0)
  await expect(ticket).toHaveCount(0)

  // Pesanan terbuka: buka lagi, tambah item, kirim tambahan ke dapur
  await k.getByRole('link', { name: /Pesanan/ }).first().click()
  const card = k.locator('[data-order]', { hasText: 'Meja 12' })
  await expect(card).toContainText('Dapur: Sudah diantar')
  await card.click()
  await k.waitForURL(/kasir$/)
  await expect(k.getByText('Open Bill')).toBeVisible()
  await addProduct(k, 'Teh', 'Es')
  await k.getByRole('button', { name: 'Kirim ke dapur' }).click()
  await expect(k.getByText('Dikirim ke layar dapur')).toBeVisible()
  const extra = d.locator('article', { hasText: 'TAMBAHAN' })
  await expect(extra).toContainText('1× Teh')
  await expect(extra).not.toContainText('Ayam Geprek')

  // Bayar open bill
  await k.getByRole('button', { name: /^Bayar Rp/ }).click()
  await k.waitForURL(/bayar/)
  await k.getByRole('button', { name: 'Rp50.000' }).click()
  await k.getByRole('button', { name: 'Selesaikan Pembayaran' }).click()
  await k.waitForURL(/struk/)
  await expect(k.getByText('Pembayaran Berhasil')).toBeVisible()

  // Open bill kedua lalu dibatalkan -> dapur diberi tahu
  await k.getByRole('link', { name: 'Transaksi Baru' }).click()
  await addProduct(k, 'Ayam Geprek', 'Level 1')
  await k.getByRole('button', { name: 'Simpan' }).click()
  await k.getByLabel('No. meja').fill('4')
  await k.getByRole('button', { name: 'Lanjutkan' }).click()
  await expect(d.locator('article', { hasText: 'Meja 4' })).toBeVisible()
  await k.getByRole('link', { name: /Pesanan/ }).first().click()
  const meja4 = k.getByRole('listitem').filter({ hasText: 'Meja 4' })
  await meja4.getByRole('button', { name: /^Opsi INV/ }).click()
  await k.getByRole('menuitem', { name: 'Batalkan pesanan' }).click()
  await k.getByLabel('Alasan').fill('Pelanggan pergi')
  await k.getByRole('button', { name: 'Batalkan Pesanan' }).click()
  await expect(k.getByText(/dibatalkan/)).toBeVisible()
  await expect(meja4).toHaveCount(0)
  const cancelled = d.locator('article', { hasText: 'Meja 4' })
  await expect(cancelled).toContainText('DIBATALKAN KASIR — JANGAN DIBUAT')
  await cancelled.getByRole('button', { name: 'Hapus dari Layar' }).click()
  await expect(cancelled).toHaveCount(0)

  // Menu habis dari dapur -> terkunci di kasir
  await d.getByRole('tab', { name: /Menu Habis/ }).click()
  await d.getByLabel('Nasi Putih habis').check()
  await k.getByRole('link', { name: 'Kasir' }).first().click()
  await expect(k.getByRole('button', { name: /^Nasi Putih/ })).toContainText('Habis')
  await d.getByLabel('Nasi Putih habis').uncheck()
  await expect(k.getByRole('button', { name: /^Nasi Putih/ })).not.toContainText('Habis')

  const [o] = await db(`select count(*) filter (where status = 'PAID')::int paid, count(*) filter (where status = 'VOID')::int void from orders`)
  expect(o.paid).toBeGreaterThanOrEqual(2)
  expect(o.void).toBe(1)
  expect(kasir.errors).toEqual([])
  expect(dapur.errors).toEqual([])
  await kasir.ctx.close()
  await dapur.ctx.close()
})

test('TV dapur: tampilan saja', async ({ browser }) => {
  const tv = await newDevice(browser, { name: 'TV Dapur', kind: 'TV Dapur', staff: /^D Dapur/, pin: DAPUR_PIN, context: { viewport: { width: 1920, height: 1080 } } })
  await expect(tv.page).toHaveURL(/dapur/)
  await expect(tv.page.getByRole('heading', { name: /Pesanan Dapur/ })).toBeVisible()
  await expect(tv.page.getByRole('button', { name: 'Mulai Masak' })).toHaveCount(0)
  await expect(tv.page.getByRole('navigation')).toHaveCount(0)
  expect(tv.errors).toEqual([])
  await tv.ctx.close()
})
