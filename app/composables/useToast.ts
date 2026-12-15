export interface Toast { id: number; text: string; kind: 'info' | 'success' | 'error' }

export function useToast() {
  const toasts = useState<Toast[]>('toasts', () => [])
  function show(text: string, kind: Toast['kind'] = 'info', ms = 3500) {
    const id = Date.now() + Math.random()
    toasts.value = [...toasts.value, { id, text, kind }]
    setTimeout(() => (toasts.value = toasts.value.filter((t) => t.id !== id)), ms)
  }
  return {
    toasts,
    info: (t: string) => show(t, 'info'),
    success: (t: string) => show(t, 'success'),
    error: (t: string) => show(t, 'error', 6000),
  }
}
