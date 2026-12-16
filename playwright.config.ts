import { defineConfig, devices } from '@playwright/test'

const PORT = Number(process.env.E2E_PORT ?? 3000)
const baseURL = `http://127.0.0.1:${PORT}`

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL,
    trace: 'off',
    screenshot: 'only-on-failure',
    // Opsional: pakai Chromium yang sudah terpasang (mis. PW_CHROMIUM_PATH=/usr/bin/chromium)
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // CI / E2E_PROD: jalankan hasil build (service worker aktif); lokal: dev server.
    command: process.env.CI || process.env.E2E_PROD
      ? 'node --env-file-if-exists=.env .output/server/index.mjs'
      : `npx nuxt dev --host 127.0.0.1 --port ${PORT}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      PORT: String(PORT), HOST: '127.0.0.1',
      // Hash kode pemulihan KHUSUS TES ('kode-pemulihan-khusus-tes-e2e'), dipakai 08-pemulihan.spec.ts.
      NUXT_RECOVERY_CODE_HASH: 'scrypt$16384$8$1$ZsC8T5LMmNIMmucgffyCLw$w8Ravo8f8McjRG2O7ZnmmfYx1rcthBCX67aGL7B9U30',
    },
  },
})
