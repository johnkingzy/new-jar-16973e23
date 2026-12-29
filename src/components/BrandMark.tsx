export function JarBrandMark() {
  return (
    <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-border bg-secondary text-foreground">
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden>
        <path
          d="M5 2.5h6M4.5 5.5h7a1 1 0 0 1 1 1v5.5a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2V6.5a1 1 0 0 1 1-1Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path d="M5.5 10h5" stroke="var(--color-money-in)" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </span>
  );
}
