export function Switch({
  checked,
  label,
  onToggle,
  disabled,
}: {
  checked: boolean
  label: string
  onToggle: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      disabled={disabled}
      className={`w-9 h-5 rounded-full p-[2px] transition-colors duration-200 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--am-accent-rgb),0.55)] ${
        checked ? 'bg-[var(--am-accent)]' : 'bg-[var(--am-switch-off)]'
      }`}
    >
      <span
        className={`block w-4 h-4 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.22)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  )
}
