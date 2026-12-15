/** Muat pengaturan printer perangkat ini dan sambungkan ulang printer USB/Serial yang sudah diizinkan. */
export default defineNuxtPlugin(() => {
  if (location.pathname.startsWith('/r/')) return
  const printer = usePrinter()
  printer.load()
  if (printer.direct) void printer.restore()
})
