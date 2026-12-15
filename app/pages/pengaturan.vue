<script setup lang="ts">
import { ImagePlus, Save } from 'lucide-vue-next'
import { DEFAULT_SETTINGS, type StoreSettings } from '~/utils/settings'
import { resizeImage, blobToDataUrl } from '~/utils/image'

definePageMeta({ minRole: 'ADMIN', hq: true })
useHead({ title: 'Pengaturan — SuperKasir' })

const session = useSession()
const catalog = useCatalog()
const toast = useToast()
if (!catalog.loaded) await catalog.load().catch(() => {})

const initial = () => ({
  name: session.store?.name ?? '', address: session.store?.address ?? '', phone: session.store?.phone ?? '',
  settings: { ...DEFAULT_SETTINGS, ...(session.store?.settings ?? {}) } as StoreSettings,
})
const form = reactive(initial())
const snapshot = ref(JSON.stringify(form))
const dirty = computed(() => JSON.stringify(form) !== snapshot.value)
const busy = ref(false)
const logoInput = ref<HTMLInputElement>()
const qrisInput = ref<HTMLInputElement>()
const s = form.settings
/** Kembalikan isian ke data tersimpan (objek pengaturan tetap sama agar binding tidak putus). */
function reset() {
  const i = initial()
  form.name = i.name; form.address = i.address; form.phone = i.phone
  Object.assign(form.settings, i.settings)
  snapshot.value = JSON.stringify(form)
}

async function pick(e: Event, key: 'logoUrl' | 'qrisImageUrl') {
  const file = (e.target as HTMLInputElement).files?.[0]
  ;(e.target as HTMLInputElement).value = ''
  if (!file) return
  try {
    const blob = await resizeImage(file, key === 'logoUrl' ? 384 : 720, 'image/png')
    if (blob.size > 250_000) { toast.error('Gambar terlalu besar. Gunakan gambar yang lebih sederhana.'); return }
    s[key] = await blobToDataUrl(blob)
  } catch { toast.error('Gagal memuat gambar') }
}

async function save() {
  if (!form.name.trim()) { toast.error('Nama toko wajib diisi'); return }
  const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number(n) || 0))
  s.servicePercent = clamp(s.servicePercent, 0, 100)
  s.taxPercent = clamp(s.taxPercent, 0, 100)
  s.taxName = s.taxName.trim() || 'Pajak'
  busy.value = true
  try {
    // Kirim hanya pengaturan yang berubah (di atas yang tersimpan) agar log aktivitas tepat.
    const next: StoreSettings = { ...s, receiptHeader: s.receiptHeader.trim(), receiptFooter: s.receiptFooter.trim() }
    const before = initial().settings
    const changed = Object.fromEntries((Object.keys(next) as (keyof StoreSettings)[])
      .filter((k) => JSON.stringify(next[k]) !== JSON.stringify(before[k])).map((k) => [k, next[k]]))
    await sbQuery(useSupabase().from('stores').update({
      name: form.name.trim(), address: form.address.trim(), phone: form.phone.trim(),
      settings: { ...(session.store?.settings ?? {}), ...changed },
    }).eq('id', session.store!.id))
    await session.loadProfile()
    reset()
    toast.success('Pengaturan disimpan')
  } catch (e) { toast.error(dbMessage(e)) } finally { busy.value = false }
}
onBeforeRouteLeave(() => (dirty.value ? window.confirm('Perubahan pengaturan belum disimpan. Tinggalkan halaman?') : true))
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-5xl mx-auto p-4 lg:p-8 pb-28">
      <PageHeader title="Pengaturan" subtitle="Berlaku untuk semua perangkat toko">
        <button class="btn-primary hidden lg:inline-flex" :disabled="!dirty || busy" @click="save"><Save class="h-4 w-4" /> Simpan</button>
      </PageHeader>
      <div class="grid lg:grid-cols-2 gap-4 items-start">
        <div class="space-y-4">
          <SectionCard title="Info Toko & Struk">
            <div class="flex items-center gap-3">
              <button type="button" class="h-20 w-20 shrink-0 rounded-2xl bg-surface-2 border border-line/60 grid place-items-center overflow-hidden" aria-label="Pilih logo struk" @click="logoInput?.click()">
                <img v-if="s.logoUrl" :src="s.logoUrl" alt="Logo struk" class="h-full w-full object-contain">
                <ImagePlus v-else class="h-7 w-7 text-ink-3" />
              </button>
              <div class="text-sm">
                <div class="font-medium">Logo struk</div>
                <div class="text-ink-2">Logo hitam-putih kontras tinggi agar tajam di printer thermal</div>
                <button v-if="s.logoUrl" type="button" class="btn-ghost h-8 px-2 -ml-2" @click="s.logoUrl = null">Hapus logo</button>
              </div>
              <input ref="logoInput" type="file" accept="image/*" class="hidden" @change="pick($event, 'logoUrl')">
            </div>
            <div><label class="label" for="st-name">Nama toko</label><input id="st-name" v-model="form.name" class="input" maxlength="80"></div>
            <div><label class="label" for="st-addr">Alamat</label><input id="st-addr" v-model="form.address" class="input" maxlength="200">
              <p v-if="session.multiBranch" class="text-xs text-ink-2 mt-1">Struk tiap cabang memakai alamat & telepon cabang (menu Cabang) bila diisi.</p></div>
            <div><label class="label" for="st-phone">Telepon / WA</label><input id="st-phone" v-model="form.phone" class="input" maxlength="60"></div>
            <div><label class="label" for="st-head">Teks atas struk (opsional)</label><textarea id="st-head" v-model="s.receiptHeader" class="input h-16 py-2" maxlength="200" /></div>
            <div><label class="label" for="st-foot">Teks bawah struk</label><textarea id="st-foot" v-model="s.receiptFooter" class="input h-20 py-2" maxlength="300" /></div>
          </SectionCard>
          <SectionCard title="Cetak">
            <div>
              <div class="label">Lebar kertas</div>
              <div class="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Lebar kertas">
                <button v-for="w in [58, 80] as const" :key="w" type="button" role="radio" :aria-checked="s.paperWidthMm === w" class="chip justify-center h-10" :class="s.paperWidthMm === w && 'chip-on'" @click="s.paperWidthMm = w">{{ w }} mm</button>
              </div>
            </div>
            <ToggleSwitch v-model="s.autoPrintReceipt" label="Cetak struk otomatis setelah bayar" subtitle="Langsung ke printer thermal, atau membuka dialog cetak browser" />
            <div class="flex items-center gap-3">
              <div class="flex-1">
                <div class="font-medium">Jumlah salinan struk</div>
                <div class="text-sm text-ink-2">Untuk printer thermal langsung (mis. 2 = untuk pelanggan & arsip)</div>
              </div>
              <div class="flex items-center gap-1">
                <button type="button" class="btn-outline h-9 w-9 px-0" aria-label="Kurangi salinan" :disabled="s.receiptCopies <= 1" @click="s.receiptCopies--">−</button>
                <span class="w-8 text-center font-bold" data-testid="receipt-copies">{{ s.receiptCopies }}</span>
                <button type="button" class="btn-outline h-9 w-9 px-0" aria-label="Tambah salinan" :disabled="s.receiptCopies >= 3" @click="s.receiptCopies++">+</button>
              </div>
            </div>
            <p class="text-xs text-ink-2">Printer dipilih per perangkat di <NuxtLink to="/printer" class="underline">Lainnya › Printer</NuxtLink>.</p>
          </SectionCard>
        </div>
        <div class="space-y-4">
          <SectionCard title="Pajak & Service Charge">
            <ToggleSwitch v-model="s.serviceEnabled" label="Service charge" />
            <div v-if="s.serviceEnabled"><label class="label" for="st-svc">Service charge (%)</label><input id="st-svc" v-model.number="s.servicePercent" type="number" min="0" max="100" step="0.5" class="input"></div>
            <ToggleSwitch v-model="s.taxEnabled" label="Pajak" subtitle="Dihitung dari subtotal setelah diskon + service" />
            <div v-if="s.taxEnabled" class="grid grid-cols-2 gap-2">
              <div><label class="label" for="st-taxn">Nama pajak</label><input id="st-taxn" v-model="s.taxName" class="input" maxlength="20"></div>
              <div><label class="label" for="st-tax">Tarif (%)</label><input id="st-tax" v-model.number="s.taxPercent" type="number" min="0" max="100" step="0.5" class="input"></div>
            </div>
          </SectionCard>
          <SectionCard title="Pembayaran & Kasir">
            <div class="flex items-center gap-3">
              <button type="button" class="h-20 w-20 shrink-0 rounded-2xl bg-surface-2 border border-line/60 grid place-items-center overflow-hidden" aria-label="Pilih gambar QRIS" @click="qrisInput?.click()">
                <img v-if="s.qrisImageUrl" :src="s.qrisImageUrl" alt="QRIS toko" class="h-full w-full object-contain">
                <ImagePlus v-else class="h-7 w-7 text-ink-3" />
              </button>
              <div class="text-sm">
                <div class="font-medium">Gambar QRIS toko</div>
                <div class="text-ink-2">Ditampilkan ke pelanggan saat memilih QRIS. Kasir mengonfirmasi manual setelah dana masuk.</div>
                <button v-if="s.qrisImageUrl" type="button" class="btn-ghost h-8 px-2 -ml-2" @click="s.qrisImageUrl = null">Hapus gambar</button>
              </div>
              <input ref="qrisInput" type="file" accept="image/*" class="hidden" @change="pick($event, 'qrisImageUrl')">
            </div>
            <div>
              <label class="label" for="st-ch">Channel utama</label>
              <select id="st-ch" v-model="s.defaultChannelId" class="input">
                <option value="">Channel pertama</option>
                <option v-for="c in catalog.activeChannels" :key="c.id" :value="c.id">{{ c.name }}</option>
              </select>
            </div>
            <ToggleSwitch v-model="s.requireShift" label="Wajib buka shift sebelum transaksi" subtitle="Untuk rekap kas per shift" />
            <ToggleSwitch v-model="s.requireCustomerInfo" label="Wajib isi nama pemesan / no. meja" subtitle="Agar waiter tahu tujuan antar" />
          </SectionCard>
          <SectionCard title="Layar Dapur">
            <ToggleSwitch v-model="s.kitchenDisplayEnabled" label="Kirim pesanan ke Layar Dapur"
              subtitle="Pesanan muncul di dapur saat Simpan, Kirim ke dapur, atau Bayar. Kasir diberi tahu saat pesanan siap." />
            <ToggleSwitch v-model="s.printKitchenOnSave" label="Cetak tiket dapur"
              subtitle="Tiket dicetak di printer thermal kasir saat Simpan, Kirim ke dapur, atau Bayar. Bisa dipakai bersama atau tanpa Layar Dapur." />
          </SectionCard>
        </div>
      </div>
    </div>
    <div v-if="dirty" class="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-40 card shadow-xl px-4 py-3 flex items-center gap-3" role="status">
      <span class="text-sm font-medium">Ada perubahan belum disimpan</span>
      <button class="btn-outline h-9" @click="reset">Batalkan</button>
      <button class="btn-primary h-9" :disabled="busy" @click="save"><Save class="h-4 w-4" /> Simpan</button>
    </div>
  </div>
</template>
