/**
 * Membuat /sw.js saat build: daftar semua aset build (JS/CSS) untuk disimpan di perangkat,
 * sehingga layar kasir tetap terbuka walau internet putus.
 */
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { defineNuxtModule } from 'nuxt/kit'

async function walk(dir: string): Promise<string[]> {
  const out: string[] = []
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...(await walk(p)))
    else out.push(p)
  }
  return out
}

export default defineNuxtModule({
  meta: { name: 'superkasir-service-worker' },
  setup(_options, nuxt) {
    if (nuxt.options.dev) return
    const template = join(nuxt.options.rootDir, 'modules', 'service-worker', 'template.js')
    const swDir = join(nuxt.options.buildDir, 'sw')
    // Folder aset publik tambahan berisi sw.js (disalin Nitro seperti file di public/).
    nuxt.options.nitro.publicAssets ??= []
    nuxt.options.nitro.publicAssets.push({ dir: swDir, baseURL: '/', maxAge: 0 })

    // Setelah Vite selesai (aset klien sudah ada), sebelum Nitro menyalin aset publik.
    nuxt.hook('vite:compiled', async () => {
      const clientDir = join(nuxt.options.buildDir, 'dist', 'client')
      const publicDir = isAbsolute(nuxt.options.dir.public) ? nuxt.options.dir.public : join(nuxt.options.rootDir, nuxt.options.dir.public)
      const files = (await Promise.all([clientDir, publicDir].map(async (dir) =>
        (await walk(dir)).map((f) => '/' + relative(dir, f).split(sep).join('/')))))
        .flat()
        .filter((f) => !f.endsWith('.map') && f !== '/sw.js' && !f.startsWith('/_nuxt/builds/'))
        .filter((f, i, all) => all.indexOf(f) === i)
        .sort()
      const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12)
      const src = (await readFile(template, 'utf8'))
        .replace('__VERSION__', JSON.stringify(version))
        .replace('__ASSETS__', JSON.stringify(files))
      await mkdir(swDir, { recursive: true })
      await writeFile(join(swDir, 'sw.js'), src)
      console.info(`[sw] ${files.length} aset, versi ${version}`)
    })
  },
})
