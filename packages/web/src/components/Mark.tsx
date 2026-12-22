export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="img"
      aria-label="Issuelore mark"
      focusable="false"
      className="mark"
    >
      <rect x="2" y="4" width="20" height="4" rx="1" fill="currentColor" />
      <rect x="2" y="10" width="13" height="4" rx="1" className="mark-signal" />
      <rect x="2" y="16" width="20" height="4" rx="1" fill="currentColor" />
    </svg>
  );
}
