import { test, expect, devices, type Page } from '@playwright/test'
import { OWNER, db, newDevice, trackErrors } from './helpers'

/** PNG 8x8 kecil untuk unggah foto menu & QRIS. */
function png(): { name: string; mimeType: string; buffer: Buffer } {
  const b64 = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC'
  return { name: 'foto.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') }
}
const toast = (page: Page, text: string | RegExp) => expect(page.getByText(text).first()).toBeVisible()

test.describe.serial('Tahap 3: kelola, laporan, struk digital', () => {
  test('Owner mengelola menu, stok, add-on, voucher, pengaturan, pengguna; struk digital; batal; dasbor', async ({ browser }) => {
    test.setTimeout(180_000)
    const { ctx, page, errors } = await newDevice(browser, { name: 'Kasir Owner', kind: 'Kasir', staff: /^O Owner/, pin: OWNER.pin })

    // ---- Menu baru dengan foto, harga channel, stok awal
    await page.goto('/lainnya')
    await page.getByRole('link', { name: /^Menu Daftar menu/ }).click()
    await page.waitForURL(/kelola\/menu/)
    await page.getByRole('button', { name: 'Menu Baru' }).click()
    const dlg = page.getByRole('dialog')
    await dlg.getByLabel('Nama menu *').fill('Es Kopi Susu')
    await dlg.getByLabel('Harga dasar *').fill('15000')
    await dlg.getByLabel('GoFood').fill('19000')
    await dlg.locator('input[type=file]').setInputFiles(png())
    await expect(dlg.getByRole('button', { name: 'Ganti foto menu' })).toBeVisible({ timeout: 15_000 })
    await dlg.getByRole('switch', { name: 'Lacak stok' }).click()
    await dlg.getByLabel('Stok awal').fill('5')
    await dlg.getByRole('button', { name: 'Simpan Menu' }).click()
    await toast(page, 'Menu disimpan')
    await expect(page.getByRole('button', { name: 'Edit Es Kopi Susu' })).toBeVisible()
    const [prod] = await db(`select p.id, p.image_url, pb.stock from products p join product_branches pb on pb.product_id = p.id where p.name = 'Es Kopi Susu'`)
    expect(prod.stock).toBe(5)
    expect(prod.image_url).toMatch(/\/storage\/v1\/object\/public\/media\/.+\.webp$/)
    const img = await page.request.get(prod.image_url)
    expect(img.status()).toBe(200)
    expect((await db(`select price from product_channel_prices where product_id = $1`, [prod.id]))[0].price).toBe('19000')

    // ---- Stok: tambah 10
    await page.goto('/kelola/stok')
    await page.getByRole('button', { name: 'Ubah stok Es Kopi Susu' }).click()
    await page.getByRole('dialog').getByLabel('Jumlah', { exact: true }).fill('10')
    await page.getByRole('dialog').getByLabel('Catatan').fill('Belanja pagi')
    await page.getByRole('dialog').getByRole('button', { name: 'Simpan' }).click()
    await toast(page, 'Stok diperbarui')
    await page.getByRole('tab', { name: 'Riwayat' }).click()
    await expect(page.getByText(/Tambah stok · .* · Owner · Belanja pagi/)).toBeVisible()

    // ---- Add-on: tambah Level 6
    await page.goto('/kelola/addon')
    await page.getByRole('button', { name: 'Edit add-on Level Pedas' }).click()
    await expect(page.getByTestId('level-count')).toHaveText('5 level')
    await page.getByRole('button', { name: 'Tambah level' }).click()
    await expect(page.getByTestId('level-count')).toHaveText('6 level')
    await page.getByRole('dialog').getByRole('button', { name: 'Simpan', exact: true }).click()
    await toast(page, 'Add-on disimpan')
    expect(await db(`select 1 from modifier_options where name = 'Level 6'`)).toHaveLength(1)
    // Matikan grup untuk semua menu lalu nyalakan lagi
    await page.getByRole('switch', { name: 'Aktifkan Level Pedas untuk semua menu' }).click()
    await toast(page, 'Level Pedas dimatikan untuk semua menu')
    await page.getByRole('switch', { name: 'Aktifkan Level Pedas untuk semua menu' }).click()
    await toast(page, /Level Pedas aktif lagi/)

    // ---- Voucher
    await page.goto('/kelola/voucher')
    await page.getByRole('button', { name: 'Voucher Baru' }).click()
    await page.getByLabel('Kode voucher *').fill('hemat10') // sudah ada di data contoh
    await page.getByLabel('Nama / keterangan *').fill('Sofiah 5%')
    await page.getByRole('button', { name: 'Simpan Voucher' }).click()
    await toast(page, 'Kode HEMAT10 sudah dipakai voucher lain')
    await page.getByLabel('Kode voucher *').fill('sofiah5')
    await page.getByLabel('Diskon (%)').fill('5')
    await page.getByRole('button', { name: 'Simpan Voucher' }).click()
    await toast(page, 'Voucher disimpan')
    await expect(page.getByRole('button', { name: 'Edit voucher SOFIAH5', exact: true })).toBeVisible()

    // ---- Pengaturan: teks bawah struk + QRIS
    await page.goto('/pengaturan')
    await page.getByLabel('Teks bawah struk').fill('Sampai jumpa lagi!')
    await page.locator('input[type=file]').nth(1).setInputFiles(png())
    await expect(page.getByRole('img', { name: 'QRIS toko' })).toBeVisible()
    await page.getByRole('status').getByRole('button', { name: 'Simpan' }).click()
    await toast(page, 'Pengaturan disimpan')
    const [st] = await db(`select settings from stores limit 1`)
    expect(st.settings.receiptFooter).toBe('Sampai jumpa lagi!')
    expect(st.settings.qrisImageUrl).toMatch(/^data:image\/png;base64,/)

    // ---- Pengguna baru
    await page.goto('/kelola/pengguna')
    await page.getByRole('button', { name: 'Pengguna Baru' }).click()
    await page.getByLabel('Nama').fill('Rina')
    await page.getByLabel('PIN (4–6 angka)').fill('1234')
    await page.getByLabel('Ulangi PIN').fill('1234')
    await page.getByRole('dialog').getByRole('button', { name: 'Simpan' }).click()
    await expect(page.getByRole('alert')).toHaveText('PIN terlalu mudah ditebak')
    await page.getByLabel('PIN (4–6 angka)').fill('7531')
    await page.getByLabel('Ulangi PIN').fill('7531')
    await page.getByRole('dialog').getByRole('button', { name: 'Simpan' }).click()
    await toast(page, 'Pengguna disimpan')
    await expect(page.getByRole('button', { name: 'Edit Rina' })).toContainText('PIN belum diganti')

    // ---- Transaksi dengan menu baru -> struk digital (QR + link)
    await page.goto('/kasir')
    await page.getByRole('button', { name: 'Buka shift' }).click()
    await page.getByLabel('Modal awal').fill('50000')
    await page.getByRole('button', { name: 'Buka Shift' }).last().click()
    await toast(page, 'Shift dibuka')
    await page.getByRole('button', { name: /^Es Kopi Susu, Rp15\.000/ }).click()
    await page.getByRole('button', { name: /^Bayar Rp15\.000/ }).click()
    await page.getByLabel('No. meja').fill('9')
    await page.getByRole('button', { name: 'Lanjutkan' }).click()
    await page.waitForURL(/bayar/)
    await page.getByRole('button', { name: 'Rp20.000' }).click()
    await page.getByRole('button', { name: 'Selesaikan Pembayaran' }).click()
    await page.waitForURL(/struk/, { timeout: 20_000 })
    await expect(page.getByTestId('digital-receipt')).toBeVisible()
    await expect(page.getByTestId('receipt-qr')).toBeVisible()
    const orderId = page.url().split('/struk/')[1]!.split('?')[0]!
    const [order] = await db(`select number, receipt_token from orders where id = $1`, [orderId])
    expect((await db(`select stock from product_branches where product_id = $1`, [prod.id]))[0].stock).toBe(14)

    // Pelanggan membuka struk digital tanpa perangkat terdaftar
    const guest = await browser.newContext({ ...devices['Pixel 7'] })
    const gp = await guest.newPage()
    const gErrors = trackErrors(gp)
    await gp.goto(`/r/${order.receipt_token}`)
    await expect(gp.getByText('Terima kasih! Total Rp15.000')).toBeVisible()
    await expect(gp.getByRole('document', { name: 'Struk' })).toContainText(order.number)
    await expect(gp.getByRole('document', { name: 'Struk' })).toContainText('Sampai jumpa lagi!')
    await gp.goto('/r/tokenpalsu-tokenpalsu-123')
    await expect(gp.getByText('Struk tidak ditemukan')).toBeVisible()
    expect(gErrors).toEqual([])
    await guest.close()

    // ---- Riwayat -> batalkan transaksi (stok kembali)
    await page.goto('/riwayat')
    await expect(page.getByTestId('history-count')).toHaveText(/[1-9]/)
    await page.getByRole('link', { name: new RegExp(order.number) }).click()
    await page.getByRole('button', { name: 'Batalkan Transaksi' }).click()
    await page.getByLabel('Alasan pembatalan').fill('Salah menu')
    await page.getByRole('dialog').getByRole('button', { name: 'Batalkan Transaksi' }).click()
    await expect(page.getByText('Dibatalkan oleh Owner: Salah menu')).toBeVisible()
    expect((await db(`select stock from product_branches where product_id = $1`, [prod.id]))[0].stock).toBe(15)

    // ---- Laporan & dasbor + perlu ditinjau
    await page.goto('/laporan')
    await expect(page.getByTestId('net-sales')).toBeVisible()
    await expect(page.getByText('Transaksi dibatalkan')).toBeVisible()
    await db(`insert into review_items(store_id, kind, message) select id, 'OTHER', 'Cek selisih kas shift pagi' from stores limit 1`)
    await page.goto('/dasbor')
    await expect(page.getByTestId('today-sales')).toBeVisible()
    await expect(page.getByTestId('review-list')).toContainText('Cek selisih kas shift pagi')
    await page.getByTestId('review-list').getByRole('button', { name: 'Selesai' }).first().click()
    await page.getByRole('dialog').getByRole('button', { name: 'Tandai Selesai' }).click()
    await toast(page, 'Ditandai selesai')
    expect((await db(`select resolved_by from review_items where message = 'Cek selisih kas shift pagi'`))[0].resolved_by).toBe('Owner')

    expect(errors).toEqual([])
    await ctx.close()
  })

  test('staf baru masuk dengan PIN dari Owner; kasir tidak bisa membuka halaman kelola; Owner menonaktifkan', async ({ browser }) => {
    const rina = await newDevice(browser, { name: 'HP Rina', kind: 'Kasir', staff: /^R Rina/, pin: '7531', context: { ...devices['Pixel 7'] } })
    await rina.page.goto('/lainnya')
    await expect(rina.page.getByText(/belum mengganti PIN sendiri/)).toBeVisible()
    await expect(rina.page.getByRole('link', { name: /^Riwayat Transaksi/ })).toBeVisible()
    await expect(rina.page.getByRole('link', { name: /^Menu Daftar menu/ })).toHaveCount(0)
    await rina.page.goto('/kelola/menu')
    await rina.page.waitForURL(/kasir/)

    const owner = await newDevice(browser, { name: 'Laptop Owner', kind: 'Kasir', staff: /^O Owner/, pin: OWNER.pin })
    await owner.page.goto('/kelola/pengguna')
    await owner.page.getByRole('button', { name: 'Edit Rina' }).click()
    await owner.page.getByRole('dialog').getByRole('button', { name: 'Nonaktifkan' }).click()
    await owner.page.getByRole('dialog', { name: 'Nonaktifkan Rina?' }).getByRole('button', { name: 'Nonaktifkan' }).click()
    await toast(owner.page, /Rina dinonaktifkan/)
    const [r] = await db(`select is_active, auth_user_id from staff where name = 'Rina'`)
    expect(r).toEqual({ is_active: false, auth_user_id: null })

    // Perangkat: cabut HP Rina
    await owner.page.goto('/kelola/perangkat')
    await owner.page.getByRole('button', { name: 'Cabut HP Rina' }).click()
    await owner.page.getByRole('dialog').getByRole('button', { name: 'Cabut' }).click()
    await toast(owner.page, 'HP Rina dicabut')
    expect((await db(`select revoked_at from devices where name = 'HP Rina'`))[0].revoked_at).not.toBeNull()

    expect(rina.errors).toEqual([])
    expect(owner.errors).toEqual([])
    await rina.ctx.close()
    await owner.ctx.close()
  })
})
