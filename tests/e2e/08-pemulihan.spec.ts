import { test, expect, type Page } from '@playwright/test'
import { OWNER, db, enterPin, newDevice } from './helpers'

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}
const CODE = 'kode-pemulihan-khusus-tes-e2e'

// Berjalan paling akhir: mengembalikan PIN semua pengguna ke PIN bawaan.
test('lupa PIN: kode pemulihan mengembalikan semua PIN ke bawaan & mengeluarkan semua sesi', async ({ browser }) => {
  test.setTimeout(120_000)
  // "Pengguna demo" masuk sebagai Owner lalu mengganti PIN Owner
  const { page, errors } = await newDevice(browser, { name: 'Kasir Demo', kind: 'Kasir', staff: /^O Owner/, pin: OWNER.pin, branch: 'Utama' })
  await page.goto('/lainnya')
  await page.getByRole('button', { name: 'Ganti PIN' }).first().click()
  const dlg = page.getByRole('dialog', { name: 'Ganti PIN' })
  await dlg.getByLabel('PIN lama').fill(OWNER.pin)
  await dlg.getByLabel('PIN baru (4–6 angka)').fill('9137')
  await dlg.getByLabel('Ulangi PIN baru').fill('9137')
  await dlg.getByRole('button', { name: 'Simpan PIN' }).click()
  await expect(page.getByText('PIN berhasil diganti')).toBeVisible()
  await page.getByRole('button', { name: 'Keluar' }).click()
  await page.waitForURL(/login/)

  // Sesi lain yang masih masuk (perangkat kedua) harus ikut dikeluarkan
  const other = await newDevice(browser, { name: 'Kasir Demo 2', kind: 'Kasir', staff: /^K Kasir/, pin: '2580', branch: 'Utama' })

  // PIN lama Owner tidak bisa dipakai
  await page.getByRole('button', { name: /^O Owner/ }).click()
  await enterPin(page, OWNER.pin)
  await expect(page.getByText(/PIN salah/)).toBeVisible()

  // Kode salah: ditolak & dicatat
  await page.getByRole('button', { name: 'Lupa PIN?' }).click()
  const rc = page.getByRole('dialog', { name: 'Lupa PIN' })
  await rc.getByLabel('Kode pemulihan').fill('kode-yang-salah-sekali')
  await rc.getByRole('button', { name: 'Reset Semua PIN' }).click()
  await expect(rc.getByRole('alert')).toHaveText('Kode pemulihan salah. Sisa 4 percobaan.')
  // Kode benar
  await rc.getByLabel('Kode pemulihan').fill(CODE)
  await rc.getByRole('button', { name: 'Reset Semua PIN' }).click()
  await expect(rc.getByTestId('recover-done')).toContainText('PIN semua pengguna sudah dikembalikan')
  await expect(rc.getByTestId('recover-done')).toContainText('1234')
  await shot(page, 'pemulihan-pin')
  await rc.getByRole('button', { name: 'Tutup', exact: true }).last().click()

  const pins = await db(`select role, bool_and(is_default_pin) d from staff group by role order by role`)
  expect(pins.every((r) => r.d)).toBe(true)
  const logs = (await db(`select action from audit_log where action like 'PIN_RECOVERY%' order by at`)).map((r) => r.action)
  expect(logs).toEqual(['PIN_RECOVERY_FAILED', 'PIN_RECOVERY'])
  // Semua sesi dicabut: akun sesi staf dihapus, sesi akun Owner (email) dikeluarkan tanpa menghapus akunnya
  const [kasir] = await db(`select auth_user_id from staff where name = 'Kasir'`)
  expect(kasir.auth_user_id).toBeNull()
  const [owner] = await db(`select s.auth_user_id, (select count(*)::int from auth.sessions a where a.user_id = s.auth_user_id) n,
    (select count(*)::int from staff_sessions ss where ss.staff_id = s.id) bound from staff s where s.role = 'OWNER'`)
  expect(owner.auth_user_id).not.toBeNull()
  expect({ n: owner.n, bound: owner.bound }).toEqual({ n: 0, bound: 0 })

  // Owner masuk dengan PIN bawaan 1234 (disarankan segera mengganti)
  await expect(page.getByRole('note')).toContainText('PIN bawaan masih dipakai')
  await page.getByRole('button', { name: /^O Owner/ }).click()
  await enterPin(page, '1234')
  await page.waitForURL(/kasir/)
  // Kasir masuk dengan PIN bawaan 1111 di perangkat kedua
  // Sesinya sudah dicabut: aplikasi kembali ke layar masuk dengan sendirinya
  await other.page.goto('/lainnya')
  await other.page.waitForURL(/login/, { timeout: 20_000 })
  await other.page.getByRole('button', { name: /^K Kasir/ }).click()
  await enterPin(other.page, '1111')
  await other.page.waitForURL(/kasir/)
  expect(errors).toEqual([])
})
