import { test, expect, type Browser, type Page } from '@playwright/test'
import { db, enterPin, newDevice, trackErrors } from './helpers'

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}

/** Browser baru tanpa pendaftaran Owner. */
async function guest(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 820 } })
  const page = await ctx.newPage()
  const errors = trackErrors(page)
  await page.goto('/')
  return { ctx, page, errors }
}

// Berjalan setelah 08-pemulihan: semua PIN kembali ke bawaan (Owner 1234, Kasir 1111).
test('sakelar Owner: perangkat baru langsung ke layar PIN, dibatasi per jaringan, dicabut saat dimatikan', async ({ browser }) => {
  test.setTimeout(150_000)
  // Sakelar mati: browser baru tetap harus didaftarkan Owner
  const before = await guest(browser)
  await before.page.waitForURL(/perangkat/)
  await expect(before.page.getByLabel('Email Owner')).toBeVisible()
  await before.ctx.close()

  // Owner menyalakan sakelar
  const { page: owner, errors } = await newDevice(browser, { name: 'Kasir Pusat', kind: 'Kasir', staff: /^O Owner/, pin: '1234', branch: 'Utama' })
  await owner.goto('/kelola/perangkat')
  const sw = owner.getByRole('switch', { name: 'Perangkat baru langsung bisa login' })
  await expect(sw).toHaveAttribute('aria-checked', 'false')
  await sw.click()
  await expect(owner.getByText('Perangkat baru kini langsung bisa login')).toBeVisible()
  await expect(sw).toHaveAttribute('aria-checked', 'true')

  // Browser baru langsung ke layar PIN sebagai perangkat Kasir tamu
  const g1 = await guest(browser)
  await g1.page.waitForURL(/login/, { timeout: 20_000 })
  await g1.page.getByRole('button', { name: /^K Kasir/ }).click()
  await enterPin(g1.page, '9999')
  await expect(g1.page.getByText(/PIN salah/)).toBeVisible()
  await enterPin(g1.page, '1111')
  await g1.page.waitForURL(/kasir/)
  await shot(g1.page, 'tamu-kasir')
  const devs = await db(`select name, code, kind, auto_registered from devices where auto_registered order by created_at`)
  expect(devs).toHaveLength(1)
  expect(devs[0]).toMatchObject({ kind: 'POS', auto_registered: true })
  expect(devs[0].name).toBe(`Tamu ${devs[0].code}`)
  // PIN salah dari perangkat tamu dicatat per jaringan (IP di-hash)
  const ips = await db(`select ip_hash, kind, ok from ip_attempts order by id`)
  expect(ips.map((r) => [r.kind, r.ok])).toEqual([['AUTO_DEVICE', true], ['PIN', false]])
  expect(ips[0].ip_hash).toMatch(/^[0-9a-f]{64}$/)

  // Batas 3 perangkat baru per jaringan per jam
  const g2 = await guest(browser)
  await g2.page.waitForURL(/login/, { timeout: 20_000 })
  const g3 = await guest(browser)
  await g3.page.waitForURL(/login/, { timeout: 20_000 })
  const g4 = await guest(browser)
  await g4.page.waitForURL(/perangkat/)
  await expect(g4.page.getByRole('alert')).toContainText('Terlalu banyak perangkat baru dari jaringan ini')

  // Daftar perangkat menandai perangkat tamu
  await owner.reload()
  await expect(owner.getByRole('listitem').getByText('Tamu', { exact: true })).toHaveCount(3)
  await shot(owner, 'tamu-kelola')

  // Owner mematikan sakelar: semua perangkat tamu dicabut
  await sw.click()
  const dlg = owner.getByRole('dialog', { name: 'Matikan pendaftaran otomatis?' })
  await expect(dlg).toContainText('3 perangkat tamu dicabut')
  await dlg.getByRole('button', { name: 'Matikan' }).click()
  await expect(owner.getByText('Pendaftaran otomatis dimatikan, 3 perangkat tamu dicabut')).toBeVisible()
  expect((await db(`select count(*)::int n from devices where auto_registered and revoked_at is null`))[0].n).toBe(0)

  // Perangkat tamu yang dicabut kembali ke halaman pendaftaran Owner
  await g1.page.goto('/lainnya')
  await g1.page.waitForURL(/perangkat|login/, { timeout: 20_000 })
  await g1.page.goto('/')
  await g1.page.waitForURL(/perangkat/, { timeout: 20_000 })
  await expect(g1.page.getByLabel('Email Owner')).toBeVisible()

  const logs = (await db(`select action from audit_log where action like 'DEVICE_OPEN%' or action = 'DEVICE_AUTO_REGISTER' order by at`)).map((r) => r.action)
  expect(logs).toEqual(['DEVICE_OPEN_ON', 'DEVICE_AUTO_REGISTER', 'DEVICE_AUTO_REGISTER', 'DEVICE_AUTO_REGISTER', 'DEVICE_OPEN_OFF'])
  expect([...errors, ...g1.errors, ...g2.errors, ...g3.errors]).toEqual([])
})
