import { test, expect, devices, type Page } from '@playwright/test'

const OWNER = { email: 'owner@example.com', password: 'rahasia123', pin: '2468' }

async function enterPin(page: Page, pin: string) {
  for (const d of pin) await page.getByRole('button', { name: `Angka ${d}` }).click()
  await page.getByRole('button', { name: 'Masuk' }).click()
}

function trackErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  return errors
}

test.describe.serial('Tahap 1: setup, kasir, bayar, shift', () => {
  test('setup Owner, login PIN, transaksi tunai, laporan shift', async ({ page }) => {
    const errors = trackErrors(page)
    await page.setViewportSize({ width: 1366, height: 820 })

    await page.goto('/')
    await page.waitForURL(/perangkat/)
    await page.getByText('Mulai setup').click()
    await page.waitForURL(/setup/)
    await page.getByLabel('Email').fill(OWNER.email)
    await page.getByLabel('Kata sandi', { exact: true }).fill(OWNER.password)
    await page.getByLabel('Ulangi kata sandi').fill(OWNER.password)
    await page.getByLabel('PIN Owner (4–6 angka)').fill(OWNER.pin)
    await page.getByLabel('Ulangi PIN').fill(OWNER.pin)
    await page.getByRole('button', { name: 'Buat Toko & Akun Owner' }).click()
    await page.waitForURL(/login/, { timeout: 30_000 })

    // PIN salah ditolak dan sisa percobaan ditampilkan
    await page.getByRole('button', { name: /^K Kasir/ }).click()
    await enterPin(page, '9999')
    await expect(page.getByText(/PIN salah/)).toBeVisible()
    await expect(page.getByText(/Sisa 4 percobaan/)).toBeVisible()

    await enterPin(page, '1111')
    await page.waitForURL(/kasir/, { timeout: 20_000 })
    await expect(page.getByText('Paket Komplit').first()).toBeVisible()

    // Buka shift
    await page.getByRole('button', { name: 'Buka shift' }).click()
    await page.getByLabel('Modal awal').fill('100000')
    await page.getByRole('button', { name: 'Buka Shift' }).last().click()
    await expect(page.getByText('Shift dibuka')).toBeVisible()

    // Paket Komplit x2 + opsi
    await page.getByRole('button', { name: /^Paket Komplit, / }).click()
    const dlg = page.getByRole('dialog')
    await dlg.getByRole('button', { name: 'Es Teh' }).click()
    await dlg.getByRole('button', { name: 'Level 3' }).click()
    await dlg.getByRole('button', { name: /Keju Mozzarella/ }).click()
    await dlg.getByRole('button', { name: 'Tambah', exact: true }).click()
    await page.getByRole('button', { name: /^Tambah · / }).click()
    await page.getByRole('button', { name: /^Nasi Putih/ }).click()
    await page.getByRole('button', { name: /^Teh, / }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Es', exact: true }).click()
    await page.getByRole('button', { name: /^Tambah · / }).click()
    await expect(page.getByRole('button', { name: 'Bayar Rp61.000' })).toBeVisible()

    // Nama/meja wajib sebelum bayar
    await page.getByRole('button', { name: /^Bayar Rp/ }).click()
    await page.getByLabel('No. meja').fill('7')
    await page.getByRole('textbox', { name: 'Nama pemesan' }).fill('Budi')
    await page.getByRole('button', { name: 'Lanjutkan' }).click()
    await page.waitForURL(/bayar/)
    await page.getByRole('button', { name: 'Rp100.000' }).click()
    await page.getByRole('button', { name: 'Selesaikan Pembayaran' }).click()
    await page.waitForURL(/struk/, { timeout: 20_000 })
    await expect(page.getByText('Pembayaran Berhasil')).toBeVisible()
    await expect(page.getByTestId('change')).toHaveText('Rp39.000')
    await expect(page.getByText(/INV\d{6}-K1-0001/).first()).toBeVisible()

    await page.getByRole('link', { name: 'Transaksi Baru' }).click()
    await page.waitForURL(/kasir$/)
    await page.getByRole('link', { name: 'Shift' }).first().click()
    await expect(page.getByTestId('expected-cash')).toHaveText('Rp161.000')

    expect(errors).toEqual([])
  })

  test('perangkat HP baru: daftar oleh Owner, simpan pesanan (open bill)', async ({ browser }) => {
    const ctx = await browser.newContext({ ...devices['Pixel 7'] })
    const page = await ctx.newPage()
    const errors = trackErrors(page)

    await page.goto('/')
    await page.waitForURL(/perangkat/)
    await page.getByLabel('Email Owner').fill(OWNER.email)
    await page.getByLabel('Kata sandi').fill('salah-sandi')
    await page.getByRole('button', { name: 'Daftarkan Perangkat' }).click()
    await expect(page.getByText('Email atau kata sandi Owner salah')).toBeVisible()
    await page.getByLabel('Kata sandi').fill(OWNER.password)
    await page.getByLabel('Nama perangkat').fill('HP Pelayan')
    await page.getByRole('button', { name: 'Daftarkan Perangkat' }).click()
    await page.waitForURL(/login/, { timeout: 20_000 })

    await page.getByRole('button', { name: /^K Kasir/ }).click()
    await enterPin(page, '1111')
    await page.waitForURL(/kasir/, { timeout: 20_000 })

    await page.getByRole('button', { name: /^Ayam Geprek, / }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Level 5' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Tambah · / }).click()
    await page.getByRole('button', { name: /Keranjang · 1/ }).click()
    await page.getByRole('button', { name: 'Simpan' }).click()

    // Shift belum dibuka di perangkat ini → dialog buka shift, lalu nama/meja
    await page.getByRole('dialog', { name: 'Buka Shift' }).getByRole('button', { name: 'Buka Shift' }).click()
    await page.getByRole('dialog', { name: 'Nama Pemesan & Meja' }).waitFor()
    await page.getByLabel('No. meja').fill('3')
    await page.getByRole('button', { name: 'Lanjutkan' }).click()
    await expect(page.getByText(/INV\d{6}-K2-0001 disimpan & dikirim ke dapur/)).toBeVisible()

    // Ganti PIN bawaan
    await page.getByRole('link', { name: 'Lainnya' }).click()
    await page.getByRole('button', { name: 'Ganti PIN' }).first().click()
    const pinDlg = page.getByRole('dialog', { name: 'Ganti PIN' })
    await pinDlg.getByLabel('PIN lama').fill('0000')
    await pinDlg.getByLabel('PIN baru (4–6 angka)').fill('2580')
    await pinDlg.getByLabel('Ulangi PIN baru').fill('2580')
    await pinDlg.getByRole('button', { name: 'Simpan PIN' }).click()
    await expect(pinDlg.getByRole('alert')).toHaveText('PIN lama salah')
    await pinDlg.getByLabel('PIN lama').fill('1111')
    await pinDlg.getByRole('button', { name: 'Simpan PIN' }).click()
    await expect(page.getByText('PIN berhasil diganti')).toBeVisible()
    await expect(page.getByText(/masih memakai PIN bawaan/)).toHaveCount(0)

    // Login ulang: PIN lama ditolak, PIN baru diterima
    await page.getByRole('button', { name: 'Keluar' }).click()
    await page.waitForURL(/login/)
    await page.getByRole('button', { name: /^K Kasir/ }).click()
    await enterPin(page, '1111')
    await expect(page.getByText(/PIN salah/)).toBeVisible()
    await enterPin(page, '2580')
    await page.waitForURL(/kasir/, { timeout: 20_000 })

    expect(errors).toEqual([])
    await ctx.close()
  })
})
