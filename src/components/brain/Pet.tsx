import { motion, useReducedMotion } from "framer-motion";

export function BrainPetButton({ pending, onOpen }: { pending: number; onOpen: () => void }) {
  const reduce = useReducedMotion();
  const breathe = reduce
    ? {}
    : {
        animate: { scale: [1, 1.07, 1] },
        transition: { duration: 2.6, repeat: Infinity, ease: "easeInOut" as const },
      };
  const blink = reduce
    ? {}
    : {
        animate: { scaleY: [1, 1, 0.15, 1] },
        transition: { duration: 3.4, repeat: Infinity, times: [0, 0.82, 0.88, 1] },
      };

  return (
    <button type="button" className="brain-pet" onClick={onOpen} aria-label="Ask the jar">
      <motion.span className="block" {...breathe}>
        <svg viewBox="0 0 64 64" width="54" height="54" aria-hidden>
          <defs>
            <linearGradient id="brainPetCoin" x1="12" y1="8" x2="52" y2="56">
              <stop offset="0%" stopColor="var(--color-coin)" />
              <stop offset="100%" stopColor="var(--color-coin-shadow)" />
            </linearGradient>
          </defs>
          <circle
            cx="32"
            cy="32"
            r="28"
            fill="url(#brainPetCoin)"
            stroke="var(--color-jar-stroke)"
            strokeWidth="2"
          />
          <path
            d="M22 38c0-8 4.5-14 10-14s10 6 10 14"
            fill="color-mix(in oklch, var(--color-jar-fill) 55%, white)"
            stroke="var(--color-jar-stroke)"
            strokeWidth="1.6"
          />
          <rect x="28" y="16" width="8" height="6" rx="1.4" fill="var(--color-jar-stroke)" />
          <motion.ellipse
            cx="26"
            cy="30"
            rx="2.2"
            ry="2.6"
            fill="var(--color-foreground)"
            {...blink}
          />
          <motion.ellipse
            cx="38"
            cy="30"
            rx="2.2"
            ry="2.6"
            fill="var(--color-foreground)"
            {...blink}
          />
        </svg>
      </motion.span>
      {pending > 0 && (
        <span className="brain-pet-badge" aria-label={`${pending} pending items`}>
          {pending > 99 ? "99+" : pending}
        </span>
      )}
    </button>
  );
}
