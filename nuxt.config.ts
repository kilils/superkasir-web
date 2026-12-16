import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  // Aplikasi kasir: SPA (siap mode offline/PWA). Server Nitro tetap dipakai untuk /api.
  ssr: false,
  devtools: { enabled: false },
  telemetry: false,
  modules: ['@pinia/nuxt'],
  css: ['~/assets/css/main.css'],
  vite: { plugins: [tailwindcss()] },
  runtimeConfig: {
    // Hanya di server. Isi lewat env NUXT_SUPABASE_SECRET_KEY, NUXT_SETUP_CODE & NUXT_RECOVERY_CODE_HASH.
    supabaseSecretKey: '',
    setupCode: '',
    /** Hash scrypt kode pemulihan PIN (npm run recovery:hash). Kosong = fitur nonaktif. */
    recoveryCodeHash: '',
    public: {
      // NUXT_PUBLIC_SUPABASE_URL & NUXT_PUBLIC_SUPABASE_KEY (publishable/anon key)
      supabaseUrl: '',
      supabaseKey: '',
    },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'id' },
      title: 'SuperKasir',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'theme-color', content: '#8B1E1E' },
        { name: 'description', content: 'Aplikasi kasir Ayam Warkop Sofiah' },
        { name: 'robots', content: 'noindex, nofollow' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'manifest', href: '/manifest.webmanifest' },
      ],
    },
  },
  nitro: {
    routeRules: {
      '/api/**': { headers: { 'cache-control': 'no-store' } },
      '/sw.js': { headers: { 'cache-control': 'no-cache' } },
    },
  },
  typescript: { strict: true },
})
