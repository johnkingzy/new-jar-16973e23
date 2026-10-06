import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  motion,
  AnimatePresence,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "framer-motion";
import { glassFill } from "@/lib/jar-format";

interface JarVisualizationProps {
  balance: number;
  /** Money that has come in. The glass is this balance as a share of it. */
  inflow?: number | undefined;
  target?: number | null;
  status: "funded" | "low" | "owe";
  currencySymbol: string;
  pendingBalance?: number | null;
  pendingLabel?: string | undefined;
  /** Amount overlay inside the glass. Off when a number sits under the jar. */
  showReadout?: boolean | undefined;
}

const JAR_PATH =
  "M55 55 C55 40, 70 35, 100 35 C130 35, 145 40, 145 55 L150 70 C170 85, 175 115, 175 150 C175 195, 145 220, 100 220 C55 220, 25 195, 25 150 C25 115, 30 85, 50 70 Z";

// A wide wave strip so it can scroll horizontally without showing an edge
const WAVE_PATH =
  "M0 12 C 25 0, 50 24, 75 12 S 125 0, 150 12 S 200 24, 225 12 S 275 0, 300 12 L300 260 L0 260 Z";

/** Shrinks to one line inside the glass instead of wrapping. */
function FitLine({ text, className }: { text: string; className: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const fit = useCallback(() => {
    const el = ref.current;
    const max = el?.parentElement?.clientWidth;
    if (!el || !max) return;
    el.style.fontSize = "";
    let size = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > max && size > 16) {
      size -= 0.5;
      el.style.fontSize = `${size}px`;
    }
  }, [text]);

  useLayoutEffect(() => {
    fit();
    const parent = ref.current?.parentElement;
    if (!parent || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(fit);
    ro.observe(parent);
    return () => ro.disconnect();
  }, [fit]);

  return (
    <div ref={ref} className={className}>
      {text}
    </div>
  );
}

export function JarVisualization({
  balance,
  inflow = 0,
  target,
  status,
  currencySymbol,
  pendingBalance,
  pendingLabel,
  showReadout = true,
}: JarVisualizationProps) {
  const uid = useId().replace(/:/g, "");
  const clipId = `jar-inner-${uid}`;
  const liquidId = `liquidGrad-${uid}`;
  const glassId = `glassGrad-${uid}`;
  const reduce = useReducedMotion();

  const fillPercent = glassFill(balance, inflow, target);

  const [coins, setCoins] = useState<{ id: number; x: number; delay: number; dir: "in" | "out" }[]>(
    [],
  );
  const coinIdRef = useRef(0);
  const prevBalance = useRef(balance);

  // Spring-driven liquid level + slosh tilt
  const level = useMotionValue(240 - (240 * fillPercent) / 100);
  const levelSpring = useSpring(level, { stiffness: 55, damping: 9, mass: 1.1 });
  const tilt = useMotionValue(0);
  const tiltSpring = useSpring(tilt, { stiffness: 90, damping: 7, mass: 0.9 });
  const tiltDeg = useTransform(tiltSpring, (v) => `${v}deg`);

  useEffect(() => {
    level.set(240 - (240 * fillPercent) / 100);
  }, [fillPercent, level]);

  useEffect(() => {
    const delta = balance - prevBalance.current;
    prevBalance.current = balance;
    if (delta === 0 || reduce) return;

    // Slosh: kick the liquid, spring settles it
    tilt.set(delta >= 0 ? 5 : -5);
    const settle = setTimeout(() => tilt.set(0), 90);

    // Coins fall in on a drop, and rise back out on a take.
    const dir = delta > 0 ? "in" : "out";
    const count = delta > 0 ? 3 : 2;
    const created: number[] = [];
    for (let i = 0; i < count; i++) {
      const id = ++coinIdRef.current;
      created.push(id);
      setCoins((prev) => [
        ...prev.slice(-8),
        { id, x: 34 + Math.random() * 32, delay: i * 0.12, dir },
      ]);
    }
    const timer = setTimeout(() => {
      setCoins((prev) => prev.filter((c) => !created.includes(c.id)));
    }, 1600);

    return () => {
      clearTimeout(timer);
      clearTimeout(settle);
    };
  }, [balance, tilt, reduce]);

  const statusColor =
    status === "funded"
      ? "var(--color-state-funded)"
      : status === "low"
        ? "var(--color-state-low)"
        : "var(--color-state-owe)";

  const isOwe = status === "owe";
  const onLiquid = fillPercent > 40;
  const amountLabel = `${currencySymbol}${(Math.abs(balance) / 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

  const levelLabel =
    balance < 0
      ? "Jar, overdrawn"
      : inflow > 0
        ? `Jar, ${Math.round(Math.min(100, Math.max(0, (balance / inflow) * 100)))} percent of what went in`
        : balance > 0
          ? "Jar, holding money"
          : "Jar, empty";

  return (
    <div
      className="jar-visual relative mx-auto aspect-square w-full"
      role="img"
      aria-label={levelLabel}
    >
      {/* Soft glow backdrop */}
      <motion.div
        className="absolute inset-4 rounded-full blur-3xl"
        animate={
          reduce
            ? { backgroundColor: statusColor, opacity: 0.22, scale: 1 }
            : {
                backgroundColor: statusColor,
                opacity: [0.18, 0.32, 0.18],
                scale: [0.95, 1.03, 0.95],
              }
        }
        transition={reduce ? { duration: 0 } : { duration: 5, repeat: Infinity, ease: "easeInOut" }}
      />

      <svg
        viewBox="0 0 200 240"
        className="relative z-10 h-full w-full drop-shadow-2xl"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={clipId}>
            <path d={JAR_PATH} />
          </clipPath>
          <linearGradient id={liquidId} x1="0" y1="0" x2="0.4" y2="1">
            <stop
              offset="0%"
              stopColor={isOwe ? "var(--color-state-owe)" : "var(--color-jar-fill)"}
            />
            <stop
              offset="100%"
              stopColor={isOwe ? "var(--color-state-owe)" : "var(--color-jar-fill-2)"}
            />
          </linearGradient>
          <linearGradient id={glassId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--color-glass-highlight)" stopOpacity="0.75" />
            <stop offset="45%" stopColor="var(--color-glass)" stopOpacity="0.08" />
            <stop offset="100%" stopColor="var(--color-glass)" stopOpacity="0.35" />
          </linearGradient>
        </defs>

        <ellipse cx="100" cy="226" rx="66" ry="9" className="fill-black/10" />

        {/* Liquid */}
        <g clipPath={`url(#${clipId})`}>
          <motion.g style={{ y: levelSpring, rotate: tiltDeg, originX: "100px", originY: "240px" }}>
            {/* back wave, slower */}
            <motion.path
              d={WAVE_PATH}
              fill={`url(#${liquidId})`}
              opacity={0.55}
              initial={{ x: -150 }}
              animate={reduce ? { x: -110 } : { x: [-150, -75] }}
              transition={
                reduce ? { duration: 0 } : { duration: 4.5, repeat: Infinity, ease: "linear" }
              }
            />
            {/* front wave */}
            <motion.path
              d={WAVE_PATH}
              fill={`url(#${liquidId})`}
              initial={{ x: -75 }}
              animate={reduce ? { x: -75 } : { x: [-75, -150] }}
              transition={
                reduce ? { duration: 0 } : { duration: 3, repeat: Infinity, ease: "linear" }
              }
            />
          </motion.g>

          {/* Bubbles */}
          {!reduce &&
            [...Array(7)].map((_, i) => (
              <motion.circle
                key={i}
                r={1.5 + (i % 3)}
                cx={35 + i * 21}
                fill="white"
                fillOpacity="0.4"
                animate={{ y: [225, 55], opacity: [0, 0.6, 0] }}
                transition={{
                  duration: 3.4 + i * 0.5,
                  repeat: Infinity,
                  delay: i * 0.45,
                  ease: "easeOut",
                }}
              />
            ))}
        </g>

        {/* Glass body */}
        <path
          d={JAR_PATH}
          fill={`url(#${glassId})`}
          stroke="var(--color-jar-stroke)"
          strokeWidth="3"
        />

        {/* Rim */}
        <ellipse
          cx="100"
          cy="55"
          rx="45"
          ry="12"
          fill="none"
          stroke="var(--color-jar-stroke)"
          strokeWidth="3"
        />

        {/* Highlights */}
        <path
          d="M60 80 Q50 110 50 150 Q50 180 70 195"
          fill="none"
          stroke="var(--color-glass-highlight)"
          strokeWidth="5"
          strokeLinecap="round"
          opacity="0.7"
        />
        <path
          d="M148 100 Q156 130 152 165"
          fill="none"
          stroke="var(--color-glass-highlight)"
          strokeWidth="3"
          strokeLinecap="round"
          opacity="0.4"
        />
      </svg>

      {/* Plinking coins */}
      <AnimatePresence>
        {coins.map((coin) => (
          <motion.div
            key={coin.id}
            className="pointer-events-none absolute left-0 top-0 z-20 h-7 w-7"
            style={{ left: `${coin.x}%` }}
            initial={
              coin.dir === "out"
                ? { y: 120, opacity: 0, scale: 0.7, rotate: 0 }
                : { y: -30, opacity: 0, scale: 0.6, rotate: 0 }
            }
            animate={
              coin.dir === "out"
                ? {
                    y: [120, 48, -40],
                    opacity: [0, 1, 0],
                    scale: [0.7, 1, 0.55],
                    rotate: [0, -90, -180],
                  }
                : {
                    y: [-30, 150, 138, 148],
                    opacity: [0, 1, 1, 0],
                    scale: [0.6, 1.05, 0.9, 0.75],
                    rotate: [0, 220, 300, 340],
                  }
            }
            exit={{ opacity: 0 }}
            transition={{ duration: 1.15, delay: coin.delay, ease: [0.4, 0, 0.5, 1] }}
          >
            <div
              className="h-full w-full rounded-full"
              style={{
                background:
                  "radial-gradient(circle at 32% 28%, var(--color-glass-highlight), var(--color-coin) 45%, var(--color-coin-shadow))",
                boxShadow: "inset -2px -2px 6px rgba(0,0,0,0.18), 0 4px 10px -4px rgba(0,0,0,0.35)",
              }}
            />
          </motion.div>
        ))}
      </AnimatePresence>

      {showReadout && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center pt-10">
          <motion.div
            key={status}
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 200, damping: 15 }}
            className="jar-readout text-center"
          >
            <div
              className={`text-sm font-semibold ${onLiquid ? "text-[var(--color-jar-on-liquid)]" : "text-foreground"}`}
            >
              {isOwe ? "Shortfall" : "In the jar"}
            </div>
            <FitLine
              text={amountLabel}
              className={`jar-readout-amount number-tabular font-bold drop-shadow-lg ${onLiquid ? "text-[var(--color-jar-on-liquid)]" : "text-foreground"}`}
            />
            {pendingBalance != null && pendingBalance !== balance && (
              <div
                className={`mt-1 text-sm font-semibold ${onLiquid ? "text-[var(--color-jar-on-liquid)]" : "text-foreground"}`}
              >
                {currencySymbol}
                {(pendingBalance / 100).toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{" "}
                pending {pendingLabel ?? ""}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </div>
  );
}
