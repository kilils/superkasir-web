import { test, expect, type Page } from '@playwright/test'
import { OWNER, addProduct, db, enterPin, newDevice, trackErrors } from './helpers'

const toast = (page: Page, text: string | RegExp) => expect(page.getByText(text).first()).toBeVisible()
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}

test('multi-cabang: cabang baru, staf cabang, harga & menu cabang, transaksi terpisah', async ({ browser }) => {
  test.setTimeout(180_000)
  // ---- Owner (perangkat di cabang Utama) menambah cabang
  const { page, errors } = await newDevice(browser, { name: 'Kasir Pusat', kind: 'Kasir', staff: /^O Owner/, pin: OWNER.pin })
  await page.goto('/lainnya')
  await expect(page.getByRole('link', { name: /^Menu Cabang/ })).toHaveCount(0) // belum ada cabang kedua
  await page.getByRole('link', { name: /^Cabang/ }).click()
  await page.waitForURL(/kelola\/cabang/)
  await page.getByRole('button', { name: 'Cabang Baru' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByLabel('Nama cabang').fill('Bogor Kota')
  await dlg.getByLabel('Alamat (dicetak di struk)').fill('Jl. Pajajaran 1, Bogor')
  await dlg.getByRole('button', { name: 'Simpan' }).click()
  await toast(page, 'Cabang Bogor Kota ditambahkan')
  await expect(page.getByRole('button', { name: 'Ubah cabang Bogor Kota' })).toBeVisible()
  await shot(page, '4c-cabang')
  const [bogor] = await db(`select id from branches where name = 'Bogor Kota'`)

  // Profil menampilkan cabang kerja
  await page.goto('/lainnya')
  await expect(page.getByTestId('profile-branch')).toHaveText('Cabang Utama')

  // ---- Staf baru khusus cabang Bogor
  await page.goto('/kelola/pengguna')
  await page.getByRole('button', { name: 'Pengguna Baru' }).click()
  const u = page.getByRole('dialog')
  await u.getByLabel('Nama').fill('Dewi')
  await u.getByRole('group', { name: 'Cabang yang ditugaskan' }).getByRole('button', { name: 'Utama' }).click() // lepas Utama
  await u.getByRole('group', { name: 'Cabang yang ditugaskan' }).getByRole('button', { name: 'Bogor Kota' }).click()
  await u.getByLabel('PIN (4–6 angka)').fill('1357')
  await u.getByLabel('Ulangi PIN').fill('1357')
  await u.getByRole('button', { name: 'Simpan' }).click()
  await toast(page, 'Pengguna disimpan')
  await expect(page.getByRole('button', { name: 'Edit Dewi' })).toContainText('Bogor Kota')
  await expect(page.getByRole('button', { name: 'Edit Kasir' })).toContainText('Utama')

  // ---- Menu cabang Bogor: Teh Rp3.000, Es Kopi Susu disembunyikan
  await page.goto('/lainnya')
  await page.getByRole('link', { name: /^Menu Cabang/ }).click()
  await page.waitForURL(/menu-cabang/)
  await page.getByTestId('branch-picker').getByRole('button', { name: 'Bogor Kota' }).click()
  await page.getByLabel('Harga Teh di cabang').fill('3000')
  await page.getByRole('switch', { name: 'Tampilkan Es Kopi Susu di cabang' }).click()
  await expect(page.getByText('2 perubahan')).toBeVisible()
  await page.getByLabel('Cari menu').fill('Te')
  await expect(page.getByLabel('Harga Teh di cabang')).toHaveValue('3000')
  await shot(page, '4c-menu-cabang')
  await page.getByRole('button', { name: 'Simpan' }).click()
  await toast(page, '2 menu di Bogor Kota diperbarui')
  const pb = await db(`select p.name, pb.price, pb.is_available from product_branches pb join products p on p.id = pb.product_id
    where pb.branch_id = $1 and p.name in ('Teh', 'Es Kopi Susu') order by p.name`, [bogor.id])
  expect(pb).toEqual([{ name: 'Es Kopi Susu', price: null, is_available: false }, { name: 'Teh', price: '3000', is_available: true }])

  // Stok per cabang: stok Es Kopi Susu di Bogor masih 0
  await page.goto('/kelola/stok')
  await page.getByTestId('branch-picker').getByRole('button', { name: 'Bogor Kota' }).click()
  await page.getByRole('button', { name: 'Ubah stok Es Kopi Susu' }).click()
  await expect(page.getByRole('dialog')).toContainText('Stok saat ini di Bogor Kota: 0')
  await page.getByRole('dialog').getByRole('button', { name: 'Batal' }).click()

  // ---- Perangkat baru di cabang Bogor: Owner memilih cabang saat mendaftarkan
  const ctx2 = await browser.newContext({ viewport: { width: 1366, height: 820 } })
  const p2 = await ctx2.newPage()
  const errors2 = trackErrors(p2)
  await p2.goto('/')
  await p2.waitForURL(/perangkat/)
  await p2.getByLabel('Email Owner').fill(OWNER.email)
  await p2.getByLabel('Kata sandi').fill(OWNER.password)
  await p2.getByLabel('Nama perangkat').fill('Kasir Bogor')
  await p2.getByRole('button', { name: /^Kasir/ }).click()
  await p2.getByRole('button', { name: 'Daftarkan Perangkat' }).click()
  await p2.getByRole('radiogroup', { name: 'Cabang perangkat' }).getByRole('radio', { name: 'Bogor Kota' }).click()
  await p2.getByRole('button', { name: 'Daftarkan Perangkat' }).click()
  await p2.waitForURL(/login/, { timeout: 20_000 })
  await expect(p2.getByTestId('login-branch')).toHaveText('Cabang Bogor Kota')
  // Layar masuk hanya menampilkan staf cabang ini (Owner selalu ada); Kasir cabang Utama tidak muncul
  await expect(p2.getByRole('button', { name: /^D Dewi/ })).toBeVisible()
  await expect(p2.getByRole('button', { name: /^O Owner/ })).toBeVisible()
  await expect(p2.getByRole('button', { name: /^K Kasir/ })).toHaveCount(0)
  await shot(p2, '4c-login-cabang')
  await p2.getByRole('button', { name: /^D Dewi/ }).click()
  await enterPin(p2, '1357')
  await p2.waitForURL(/kasir/, { timeout: 20_000 })

  // Harga cabang tampil, menu yang disembunyikan tidak ada
  await expect(p2.getByRole('button', { name: /^Teh, Rp3\.000/ })).toBeVisible()
  await expect(p2.getByRole('button', { name: /^Es Kopi Susu, / })).toHaveCount(0)
  if (await p2.getByRole('button', { name: 'Buka shift' }).isVisible()) {
    await p2.getByRole('button', { name: 'Buka shift' }).click()
    await p2.getByLabel('Modal awal').fill('20000')
    await p2.getByRole('button', { name: 'Buka Shift' }).last().click()
    await toast(p2, 'Shift dibuka')
  }
  await addProduct(p2, 'Teh', 'Es')
  await p2.getByRole('button', { name: /^Bayar Rp/ }).click()
  if (await p2.getByLabel('No. meja').isVisible().catch(() => false)) {
    await p2.getByLabel('No. meja').fill('3')
    await p2.getByRole('button', { name: 'Lanjutkan' }).click()
  }
  await p2.waitForURL(/bayar/)
  await p2.getByRole('button', { name: 'Uang Pas' }).click()
  await p2.getByRole('button', { name: 'Selesaikan Pembayaran' }).click()
  await p2.waitForURL(/struk/, { timeout: 20_000 })
  await expect(p2.getByText('Cabang Bogor Kota').first()).toBeVisible()
  await expect(p2.getByText('Jl. Pajajaran 1, Bogor').first()).toBeVisible()
  const [order] = await db(`select o.total, b.name from orders o join branches b on b.id = o.branch_id
    where o.device_id = (select id from devices where name = 'Kasir Bogor') and o.status = 'PAID'`)
  expect(order).toEqual({ total: '3000', name: 'Bogor Kota' })
  // Menu pusat tidak bisa dibuka staf cabang
  await p2.goto('/lainnya')
  await expect(p2.getByTestId('profile-branch')).toHaveText('Cabang Bogor Kota')

  // ---- Owner: riwayat & laporan per cabang
  await page.goto('/riwayat')
  await expect(page.getByTestId('branch-picker')).toBeVisible()
  await page.getByTestId('branch-picker').getByRole('button', { name: 'Bogor Kota' }).click()
  await expect(page.getByText(/Rp3\.000/).first()).toBeVisible()
  await page.goto('/laporan')
  await expect(page.getByText('Per cabang')).toBeVisible()
  await expect(page.getByText('Bogor Kota').first()).toBeVisible()
  await shot(page, '4c-laporan')

  // ---- Daftar perangkat menampilkan cabang tiap perangkat
  await page.goto('/kelola/perangkat')
  await expect(page.getByText(/Kasir · Bogor Kota/).first()).toBeVisible()

  expect(errors).toEqual([])
  expect(errors2).toEqual([])
  await ctx2.close()
})
