<script setup lang="ts">
import { Bluetooth, Usb, Cable, Globe, CheckCircle2, AlertTriangle, Printer as PrinterIcon } from 'lucide-vue-next'
import { buildTestPage } from '#shared/receipt'
import { PRINTER_KINDS, type PrinterKind } from '~/utils/printer'
import { printerMessage } from '~/utils/printer'

definePageMeta({ minRole: 'CASHIER' })
useHead({ title: 'Printer — SuperKasir' })

const printer = usePrinter()
const session = useSession()
const toast = useToast()
const busy = ref(false)
const icons: Record<PrinterKind, unknown> = { browser: Globe, bluetooth: Bluetooth, usb: Usb, serial: Cable }
const kinds = computed(() => (Object.keys(PRINTER_KINDS) as PrinterKind[]).map((k) => ({
  key: k, ...PRINTER_KINDS[k], icon: icons[k], available: k === 'browser' || printer.support[k],
})))
const secure = typeof window !== 'undefined' && window.isSecureContext

async function choose(k: PrinterKind) {
  if (k === 'browser') { await printer.useBrowser(); toast.success('Memakai cetak lewat browser'); return }
  busy.value = true
  try {
    await printer.pair(k)
    if (printer.status === 'ready') toast.success(`Tersambung: ${printer.config.name}`)
  } catch (e) { toast.error(printerMessage(e)) } finally { busy.value = false }
}
async function reconnect() {
  busy.value = true
  try {
    await printer.restore()
    if (printer.status !== 'ready') await printer.pair(printer.config.kind as Exclude<PrinterKind, 'browser'>)
  } catch (e) { toast.error(printerMessage(e)) } finally { busy.value = false }
}
async function test() {
  busy.value = true
  try {
    await printer.print({ doc: buildTestPage(session.store?.name ?? '', session.settings.paperWidthMm, printer.config.name), withLogo: true })
    toast.success('Halaman tes dikirim ke printer')
  } catch (e) { toast.error(printerMessage(e)) } finally { busy.value = false }
}
watch(() => [printer.config.cut, printer.config.drawer, printer.config.logo, printer.config.qr, printer.config.baudRate], () => printer.save())
const statusText = computed(() => ({
  browser: 'Cetak lewat dialog browser', disconnected: 'Belum tersambung', connecting: 'Menyambungkan…', ready: 'Tersambung', printing: 'Mencetak…',
}[printer.status]))
</script>

<template>
  <div class="flex-1 min-h-0 overflow-y-auto">
    <div class="max-w-4xl mx-auto p-4 lg:p-8">
      <PageHeader title="Printer" subtitle="Berlaku untuk perangkat ini saja" />

      <div class="lg:grid lg:grid-cols-[1fr_20rem] gap-5 items-start space-y-5 lg:space-y-0">
        <div class="space-y-5">
          <SectionCard title="Jenis printer" subtitle="Pilih cara perangkat ini mencetak struk">
            <div class="grid sm:grid-cols-2 gap-3">
              <button v-for="k in kinds" :key="k.key" type="button" :disabled="busy || !k.available"
                class="text-left rounded-xl border p-3 transition disabled:opacity-50 disabled:cursor-not-allowed"
                :class="printer.config.kind === k.key ? 'border-maroon bg-maroon-50 ring-1 ring-maroon' : 'border-line hover:border-maroon/50'"
                :data-testid="`printer-kind-${k.key}`" @click="choose(k.key)">
                <div class="flex items-center gap-2 font-semibold"><component :is="k.icon" class="h-5 w-5 text-maroon" /> {{ k.label }}</div>
                <p class="text-xs text-ink-2 mt-1">{{ k.hint }}</p>
                <p v-if="!k.available" class="text-xs text-danger mt-1">Tidak didukung browser ini{{ secure ? '' : ' (butuh HTTPS)' }}</p>
              </button>
            </div>
          </SectionCard>

          <SectionCard v-if="printer.direct" title="Opsi cetak">
            <ToggleSwitch v-model="printer.config.cut" label="Potong kertas otomatis" subtitle="Untuk printer yang punya pisau (auto-cutter)" />
            <ToggleSwitch v-model="printer.config.drawer" label="Buka laci kas" subtitle="Saat struk pembayaran tunai dicetak (laci tersambung ke printer)" />
            <ToggleSwitch v-model="printer.config.logo" label="Cetak logo toko" subtitle="Logo dari Pengaturan › Info Toko" />
            <ToggleSwitch v-model="printer.config.qr" label="Cetak QR struk digital" subtitle="Pelanggan bisa memindai untuk menyimpan struk" />
            <label v-if="printer.config.kind === 'serial'" class="block">
              <span class="text-sm font-medium">Kecepatan port (baud)</span>
              <select v-model.number="printer.config.baudRate" class="input mt-1">
                <option v-for="b in [9600, 19200, 38400, 57600, 115200]" :key="b" :value="b">{{ b }}</option>
              </select>
              <span class="text-xs text-ink-2">Ubah hanya bila hasil cetak berupa karakter acak. Sambungkan ulang setelah mengubah.</span>
            </label>
          </SectionCard>
        </div>

        <SectionCard title="Status">
          <div class="flex items-center gap-2" data-testid="printer-state">
            <CheckCircle2 v-if="printer.status === 'ready' || printer.status === 'browser'" class="h-5 w-5 text-success" />
            <AlertTriangle v-else class="h-5 w-5 text-gold-ink" />
            <span class="font-medium">{{ statusText }}</span>
          </div>
          <p v-if="printer.direct" class="text-sm text-ink-2">{{ printer.config.name }}</p>
          <p v-if="printer.error" class="text-sm text-danger">{{ printer.error }}</p>
          <div v-if="printer.direct" class="flex flex-col gap-2">
            <button v-if="printer.status !== 'ready'" class="btn-primary" :disabled="busy" @click="reconnect">Sambungkan printer</button>
            <button class="btn-outline" :disabled="busy || printer.status !== 'ready'" data-testid="printer-test" @click="test">
              <PrinterIcon class="h-4 w-4" /> Tes cetak
            </button>
            <button v-if="printer.status === 'ready'" class="btn-ghost text-sm" :disabled="busy" @click="printer.disconnect()">Putuskan</button>
          </div>
          <p class="text-xs text-ink-2">
            Kertas {{ session.settings.paperWidthMm }} mm (atur di Pengaturan › Cetak).
            <template v-if="printer.config.kind === 'bluetooth'"> Printer Bluetooth perlu disambungkan ulang setiap kali aplikasi dibuka.</template>
            <template v-if="printer.config.kind === 'usb' || printer.config.kind === 'serial'"> Printer ini tersambung otomatis saat aplikasi dibuka.</template>
          </p>
        </SectionCard>
      </div>
    </div>
  </div>
</template>
