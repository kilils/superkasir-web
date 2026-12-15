import type { PrintJob } from '~/stores/printer'
import { printerMessage } from '~/utils/printer'

/**
 * Cetak lewat printer thermal bila perangkat ini memakainya, atau lewat dialog cetak browser.
 * Mengembalikan true bila berhasil dikirim.
 */
export function usePrint() {
  const printer = usePrinter()
  const toast = useToast()
  async function out(job: PrintJob & { browser: () => void; label?: string }): Promise<boolean> {
    if (!printer.direct) { job.browser(); return true }
    try {
      await printer.print(job)
      return true
    } catch (e) {
      toast.error(`${job.label ? `${job.label}: ` : ''}${printerMessage(e)}`)
      return false
    }
  }
  return { out, printer }
}
