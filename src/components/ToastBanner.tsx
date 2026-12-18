import { useToastStore } from '../store/toastStore'

export function ToastBanner() {
  const toast = useToastStore((s) => s.toast)
  if (!toast) return null

  return (
    <div
      key={toast.id}
      className={`fixed bottom-5 right-6 z-50 px-4 py-2.5 rounded-xl bg-[var(--am-bg-popover)] border border-[var(--am-border)] shadow-[var(--am-shadow-popover)] text-xs font-medium text-[var(--am-text-primary)] pointer-events-none will-change-[opacity] ${
        toast.leaving ? 'am-toast-exit' : 'am-toast-enter'
      }`}
    >
      {toast.msg}
    </div>
  )
}
