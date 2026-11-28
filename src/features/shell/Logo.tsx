export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden focusable="false">
      <rect width="64" height="64" rx="18" fill="var(--primary)" />
      <path
        d="M16 45V27c0-4 3-7 7-7s7 3 7 7v18M30 27c0-4 3-7 7-7s7 3 7 7v18"
        fill="none"
        stroke="var(--primary-foreground)"
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="48" cy="17" r="4" fill="var(--primary-foreground)" />
    </svg>
  )
}
