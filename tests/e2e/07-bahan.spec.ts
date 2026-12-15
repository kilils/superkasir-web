import { test, expect, type Page } from '@playwright/test'
import { OWNER, addProduct, db, newDevice } from './helpers'

const toast = (page: Page, text: string | RegExp) => expect(page.getByText(text).first()).toBeVisible()
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOT_DIR) return
  await page.evaluate(() => document.querySelectorAll('.overflow-y-auto').forEach((e) => { e.scrollTop = 0 }))
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}

test('bahan baku: pembelian, resep, potong stok saat jual, HPP di laporan, opname', async ({ browser }) => {
  test.setTimeout(180_000)
  const { page, errors } = await newDevice(browser, { name: 'Kasir Gudang', kind: 'Kasir', staff: /^O Owner/, pin: OWNER.pin, branch: 'Utama' })
  const [utama] = await db(`select id from branches where name = 'Utama'`)

  // ---- Bahan baru (kantor pusat)
  await page.goto('/lainnya')
  await page.getByRole('link', { name: /^Bahan Baku/ }).click()
  await page.waitForURL(/kelola\/bahan/)
  const addIngredient = async (name: string, unit: string, pack: string, size: string, low: string) => {
    await page.getByRole('button', { name: 'Bahan Baru' }).click()
    const d = page.getByRole('dialog')
    await d.getByLabel('Nama bahan').fill(name)
    await d.getByRole('radiogroup', { name: 'Satuan dasar' }).getByRole('radio', { name: new RegExp(`^${unit}`) }).click()
    await d.getByLabel('Kemasan beli (opsional)').fill(pack)
    await d.getByLabel(/^Isi per kemasan/).fill(size)
    await d.getByLabel(/^Peringatan menipis/).fill(low)
    await d.getByRole('button', { name: 'Simpan' }).click()
    await toast(page, `Bahan ${name} ditambahkan`)
  }
  await addIngredient('Gula Aren', 'gram', 'kg', '1000', '200')
  await addIngredient('Teh Celup', 'pcs', 'dus', '25', '5')
  // Nama kembar ditolak
  await page.getByRole('button', { name: 'Bahan Baru' }).click()
  await page.getByRole('dialog').getByLabel('Nama bahan').fill('gula aren')
  await page.getByRole('dialog').getByRole('button', { name: 'Simpan' }).click()
  await toast(page, 'Bahan gula aren sudah ada')
  await page.getByRole('dialog').getByRole('button', { name: 'Batal' }).click()

  // ---- Pembelian dalam kemasan
  await page.getByRole('link', { name: 'Pembelian' }).click()
  await page.waitForURL(/kelola\/pembelian/)
  await page.getByRole('button', { name: 'Pembelian Baru' }).click()
  const pu = page.getByRole('dialog')
  await pu.getByLabel('Pemasok / toko').fill('Pasar Cibinong')
  await pu.getByLabel('Bahan', { exact: true }).first().selectOption({ label: 'Gula Aren' })
  await pu.getByLabel('Jumlah (kg)').fill('2')
  await pu.getByLabel('Total harga').first().fill('30000')
  await expect(pu.getByTestId('purchase-row').first()).toContainText('2.000 g')
  await expect(pu.getByTestId('purchase-row').first()).toContainText('Rp15/g')
  await pu.getByRole('button', { name: 'Tambah bahan' }).click()
  await pu.getByLabel('Bahan', { exact: true }).nth(1).selectOption({ label: 'Teh Celup' })
  await pu.getByLabel('Jumlah (dus)').fill('1')
  await pu.getByLabel('Total harga').nth(1).fill('12500')
  await expect(pu.getByText('Total Rp42.500')).toBeVisible()
  await shot(page, '4b-pembelian')
  await pu.getByRole('button', { name: 'Simpan Pembelian' }).click()
  await toast(page, 'Pembelian Rp42.500 disimpan')
  await expect(page.getByTestId('purchase-total')).toHaveText('Rp42.500')
  const stock = async () => Object.fromEntries((await db(`select i.name, ib.stock, ib.avg_cost from ingredient_branches ib
    join ingredients i on i.id = ib.ingredient_id where ib.branch_id = $1 and i.name in ('Gula Aren', 'Teh Celup')`, [utama.id]))
    .map((r) => [r.name, [Number(r.stock), Number(r.avg_cost)]]))
  expect(await stock()).toEqual({ 'Gula Aren': [2000, 15], 'Teh Celup': [25, 500] })

  // ---- Resep Teh: 20 g gula + 1 teh celup = HPP Rp800
  await page.goto('/kelola/resep')
  await page.getByRole('button', { name: 'Resep Teh', exact: true }).click()
  const rc = page.getByRole('dialog')
  await rc.getByLabel('Bahan', { exact: true }).first().selectOption({ label: 'Gula Aren (g)' })
  await rc.getByLabel('Takaran (g)').fill('20')
  await rc.getByRole('button', { name: 'Tambah bahan' }).click()
  await rc.getByLabel('Bahan', { exact: true }).nth(1).selectOption({ label: 'Teh Celup (pcs)' })
  await rc.getByLabel('Takaran (pcs)').fill('1')
  await expect(rc.getByTestId('edit-cost')).toHaveText('Rp800')
  await rc.getByRole('button', { name: 'Simpan' }).click()
  await toast(page, 'HPP Teh disimpan')
  const tehRow = page.getByTestId('recipe-table').getByRole('row').filter({ hasText: 'Gula Aren 20 g' })
  await expect(tehRow).toContainText('Rp800')
  await expect(tehRow).toContainText('25') // sisa porsi dibatasi teh celup
  // Harga modal manual untuk minuman tanpa resep
  await page.getByRole('button', { name: 'Resep Es Kopi Susu', exact: true }).click()
  await rc.getByRole('radio', { name: 'Harga modal manual' }).click()
  await rc.getByLabel('Harga modal per porsi').fill('6000')
  await rc.getByRole('button', { name: 'Simpan' }).click()
  await toast(page, 'HPP Es Kopi Susu disimpan')
  await shot(page, '4b-resep')

  // ---- Jual 1 Teh: bahan terpotong, HPP tercatat
  await page.goto('/kasir')
  await expect(page.getByRole('button', { name: /^Teh, / })).toBeVisible()
  await expect(page.getByTestId('no-ingredients')).toHaveCount(0) // menu tanpa resep tidak diberi tanda
  if (await page.getByRole('button', { name: 'Buka shift' }).isVisible()) {
    await page.getByRole('button', { name: 'Buka shift' }).click()
    await page.getByLabel('Modal awal').fill('20000')
    await page.getByRole('button', { name: 'Buka Shift' }).last().click()
    await toast(page, 'Shift dibuka')
  }
  await addProduct(page, 'Teh', 'Es')
  await page.getByRole('button', { name: /^Bayar Rp/ }).click()
  if (await page.getByLabel('No. meja').isVisible().catch(() => false)) {
    await page.getByLabel('No. meja').fill('5')
    await page.getByRole('button', { name: 'Lanjutkan' }).click()
  }
  await page.waitForURL(/bayar/)
  await page.getByRole('button', { name: 'Uang Pas' }).click()
  await page.getByRole('button', { name: 'Selesaikan Pembayaran' }).click()
  await page.waitForURL(/struk/, { timeout: 20_000 })
  expect(await stock()).toEqual({ 'Gula Aren': [1980, 15], 'Teh Celup': [24, 500] })
  const [cost] = await db(`select c.cost, c.has_cost from order_item_costs c join order_items i on i.id = c.order_item_id
    join orders o on o.id = c.order_id
    where i.product_name = 'Teh' and o.device_id = (select id from devices where name = 'Kasir Gudang')`)
  expect(cost).toEqual({ cost: '800', has_cost: true })

  // ---- Laporan: HPP & laba kotor
  await page.goto('/laporan')
  await expect(page.getByTestId('cogs')).toHaveText('Rp800')
  await expect(page.getByTestId('uncosted')).toBeVisible() // penjualan tes lain belum punya HPP
  await page.getByRole('button', { name: 'Laba', exact: true }).click()
  await expect(page.getByTestId('product-list').getByRole('listitem').filter({ hasText: 'Teh' })).toContainText('HPP Rp800')
  await expect(page.getByTestId('product-list').getByRole('listitem').filter({ hasText: 'Teh' })).toContainText('porsi tanpa HPP')
  await shot(page, '4b-laporan')

  // ---- Stock opname: gula ternyata 1.900 g (selisih -80 g = -Rp1.200)
  await page.goto('/lainnya')
  await page.getByRole('link', { name: /^Stock Opname/ }).click()
  await page.getByLabel('Hasil hitung Gula Aren').fill('1900')
  await expect(page.getByTestId('opname-table')).toContainText('-80 g')
  await expect(page.getByTestId('opname-summary')).toContainText('-Rp1.200')
  await shot(page, '4b-opname')
  await page.getByRole('button', { name: 'Simpan Opname' }).click()
  await toast(page, 'Stock opname disimpan: 1 bahan, 1 selisih')
  expect((await stock())['Gula Aren']).toEqual([1900, 15])

  // ---- Teh celup habis: kasir tetap bisa jual, diberi tanda
  await page.goto('/kelola/bahan')
  await page.getByRole('button', { name: 'Ubah stok Teh Celup' }).click()
  const ad = page.getByRole('dialog')
  await ad.getByRole('radio', { name: 'Hitung ulang' }).click()
  await ad.getByLabel(/^Jumlah sebenarnya/).fill('0')
  await ad.getByRole('button', { name: 'Simpan' }).click()
  await toast(page, 'Stok bahan diperbarui')
  await expect(page.getByTestId('ingredient-table')).toContainText('Habis')
  await expect(page.getByTestId('stock-value')).toHaveText('Rp28.500')
  await shot(page, '4b-bahan')
  await page.goto('/kasir')
  const teh = page.getByRole('button', { name: /^Teh, / })
  await expect(teh.getByTestId('no-ingredients')).toBeVisible()
  await expect(page.getByTestId('no-ingredients')).toHaveCount(1)
  await page.getByLabel('Cari menu').fill('Te')
  await shot(page, '4b-kasir')
  await teh.click()
  await expect(page.getByRole('dialog')).toBeVisible()

  // Log aktivitas mencatat semua perubahan
  const acts = (await db(`select distinct action from audit_log where action in ('INGREDIENT','PURCHASE','OPNAME','RECIPE','MENU_COST') order by 1`)).map((r) => r.action)
  expect(acts).toEqual(['INGREDIENT', 'MENU_COST', 'OPNAME', 'PURCHASE', 'RECIPE'])
  expect(errors).toEqual([])
})
