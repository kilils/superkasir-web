import { test, expect } from '@playwright/test'
import { addProduct, db, newDevice, KASIR_PIN } from './helpers'

// Mode offline butuh service worker -> hanya pada build produksi (CI atau E2E_PROD=1).
test.skip(!process.env.CI && !process.env.E2E_PROD, 'Jalankan pada build produksi (E2E_PROD=1)')

test('Tahap 2: kasir tetap jalan saat offline, lalu tersinkron otomatis', async ({ browser }) => {
  const kasir = await newDevice(browser, { name: 'Kasir Offline', kind: 'Kasir', staff: /^K Kasir/, pin: KASIR_PIN })
  const k = kasir.page
  await expect(k.getByRole('button', { name: /^Ayam Geprek, / })).toBeVisible()
  await k.evaluate(async () => { await navigator.serviceWorker.ready })
  // Kunjungi halaman lain sekali agar datanya tersimpan di perangkat.
  await k.getByRole('link', { name: /Pesanan/ }).first().click()
  await expect(k.getByRole('heading', { name: 'Pesanan Terbuka' })).toBeVisible()
  await k.getByRole('link', { name: 'Kasir' }).first().click()
  const device = await k.evaluate(() => JSON.parse(localStorage.getItem('sk-device')!).id as string)

  await kasir.ctx.setOffline(true)

  // Buka shift saat offline
  await k.getByRole('button', { name: 'Buka shift' }).click()
  await k.getByLabel('Modal awal').fill('50000')
  await k.getByRole('button', { name: 'Buka Shift' }).last().click()
  await expect(k.getByText('Shift dibuka')).toBeVisible()
  await expect(k.getByTestId('sync-status').first()).toContainText('Offline')

  // Bayar saat offline -> struk dari salinan di perangkat
  await addProduct(k, 'Ayam Geprek', 'Level 3')
  await k.getByRole('button', { name: /^Bayar Rp/ }).click()
  await k.getByLabel('No. meja').fill('21')
  await k.getByRole('button', { name: 'Lanjutkan' }).click()
  await k.waitForURL(/bayar/)
  await k.getByRole('button', { name: 'Rp20.000' }).click()
  await k.getByRole('button', { name: 'Selesaikan Pembayaran' }).click()
  await k.waitForURL(/struk/)
  await expect(k.getByText('Pembayaran Berhasil')).toBeVisible()
  await expect(k.getByTestId('change')).toHaveText('Rp10.000')
  await expect(k.getByText(/Tersimpan di perangkat/)).toBeVisible()
  await expect(k.getByText(/MEJA 21|Meja: 21|21/).first()).toBeVisible()

  // Muat ulang halaman tanpa internet: aplikasi tetap terbuka & masih masuk
  await k.reload()
  await expect(k.getByText('Pembayaran Berhasil')).toBeVisible()
  await expect(k.getByTestId('change')).toHaveText('Rp10.000')

  // Simpan open bill saat offline
  await k.getByRole('link', { name: 'Transaksi Baru' }).click()
  await expect(k.getByRole('button', { name: /^Teh, / })).toBeVisible()
  await addProduct(k, 'Teh', 'Hangat')
  await k.getByRole('button', { name: 'Simpan' }).click()
  await k.getByLabel('No. meja').fill('22')
  await k.getByRole('button', { name: 'Lanjutkan' }).click()
  await expect(k.getByText(/Offline: pesanan .* disimpan di perangkat/)).toBeVisible()
  await k.getByRole('link', { name: /Pesanan/ }).first().click()
  await expect(k.getByRole('listitem').filter({ hasText: 'Meja 22' })).toContainText('Belum terkirim')

  // Keluar ditahan selama ada transaksi yang belum terkirim
  await k.getByRole('link', { name: 'Lainnya' }).first().click()
  await k.getByRole('button', { name: 'Keluar' }).click()
  await expect(k.getByText(/transaksi yang belum terkirim/)).toBeVisible()
  await expect(k).toHaveURL(/lainnya/)

  // Tersambung lagi -> terkirim otomatis
  await kasir.ctx.setOffline(false)
  await expect(k.getByTestId('sync-status')).toHaveCount(0, { timeout: 30_000 })

  const orders = await db(`select table_no, status, offline, shift_id is not null as has_shift from orders where table_no in ('21','22') order by table_no`)
  expect(orders).toEqual([
    { table_no: '21', status: 'PAID', offline: true, has_shift: true },
    { table_no: '22', status: 'OPEN', offline: true, has_shift: true },
  ])
  const [shift] = await db(`select opening_cash::int c from shifts where device_id = $1 and closed_at is null`, [device])
  expect(shift.c).toBe(50000)
  const tickets = await db(`select count(*)::int n from kitchen_tickets where table_no in ('21','22')`)
  expect(tickets[0].n).toBe(2)
  expect(kasir.errors).toEqual([])
  await kasir.ctx.close()
})
