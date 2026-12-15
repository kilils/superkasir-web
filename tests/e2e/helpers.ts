import { expect, type Browser, type BrowserContextOptions, type Page } from '@playwright/test'
import pg from 'pg'

export const OWNER = { email: 'owner@example.com', password: 'rahasia123', pin: '2468' }
/** PIN Kasir setelah diganti di 01-kasir.spec.ts. */
export const KASIR_PIN = '2580'
export const DAPUR_PIN = '3333'

export async function enterPin(page: Page, pin: string) {
  for (const d of pin) await page.getByRole('button', { name: `Angka ${d}` }).click()
  await page.getByRole('button', { name: 'Masuk' }).click()
}

export function trackErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  return errors
}

/** Konteks browser baru = perangkat baru: didaftarkan Owner, lalu staf masuk dengan PIN. */
export async function newDevice(browser: Browser, opts: { name: string; kind: 'Kasir' | 'Tablet Dapur' | 'TV Dapur'; staff: RegExp; pin: string; context?: BrowserContextOptions; branch?: string }) {
  const ctx = await browser.newContext(opts.context ?? { viewport: { width: 1366, height: 820 } })
  const page = await ctx.newPage()
  const errors = trackErrors(page)
  await page.goto('/')
  await page.waitForURL(/perangkat/)
  await page.getByLabel('Email Owner').fill(OWNER.email)
  await page.getByLabel('Kata sandi').fill(OWNER.password)
  await page.getByLabel('Nama perangkat').fill(opts.name)
  await page.getByRole('button', { name: new RegExp(`^${opts.kind}`) }).click()
  await page.getByRole('button', { name: 'Daftarkan Perangkat' }).click()
  if (opts.branch) {
    // Lebih dari satu cabang: Owner memilih cabang perangkat.
    await page.getByRole('radiogroup', { name: 'Cabang perangkat' }).getByRole('radio', { name: opts.branch }).click()
    await page.getByRole('button', { name: 'Daftarkan Perangkat' }).click()
  }
  await page.waitForURL(/login/, { timeout: 20_000 })
  await page.getByRole('button', { name: opts.staff }).click()
  await enterPin(page, opts.pin)
  await page.waitForURL(/kasir|dapur/, { timeout: 20_000 })
  return { ctx, page, errors }
}

export async function addProduct(page: Page, name: string, option?: string) {
  await page.getByRole('button', { name: new RegExp(`^${name}, `) }).click()
  const dlg = page.getByRole('dialog')
  if (option) await dlg.getByRole('button', { name: option, exact: true }).click()
  await dlg.getByRole('button', { name: /^Tambah · / }).click()
  await expect(dlg).toHaveCount(0)
}

export async function db<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: process.env.DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' })
  await c.connect()
  try { return (await c.query(sql, params)).rows as T[] } finally { await c.end() }
}
