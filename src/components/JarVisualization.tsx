import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

interface JarVisualizationProps {
  balance: number;
  target?: number | null;
  status: "funded" | "low" | "owe";
  currencySymbol: string;
}

export function JarVisualization({ balance, target, status, currencySymbol }: JarVisualizationProps) {
  const fillPercent = target && target > 0 ? Math.min(100, Math.max(0, (balance / target) * 100)) : Math.min(100, Math.max(5, balance > 0 ? 70 : 5));
  const [coins, setCoins] = useState<{ id: number; x: number; delay: number; side: "in" | "out" }[]>([]);
  const coinIdRef = useRef(0);

  // Trigger a coin animation when balance changes meaningfully
  useEffect(() => {
    const id = ++coinIdRef.current;
    const side: "in" | "out" = balance >= 0 ? "in" : "out";
    setCoins((prev) => [...prev.slice(-6), { id, x: 20 + Math.random() * 60, delay: 0, side }]);
    const timer = setTimeout(() => {
      setCoins((prev) => prev.filter((c) => c.id !== id));
    }, 1400);
    return () => clearTimeout(timer);
  }, [balance]);

  const statusColor =
    status === "funded"
      ? "var(--color-state-funded)"
      : status === "low"
        ? "var(--color-state-low)"
        : "var(--color-state-owe)";

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[320px]">
      {/* Glow backdrop */}
      <motion.div
        className="absolute inset-0 rounded-full blur-3xl"
        animate={{ backgroundColor: statusColor, opacity: [0.2, 0.35, 0.2] }}
        transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
      />

      {/* Jar SVG */}
      <svg viewBox="0 0 200 240" className="relative z-10 h-full w-full drop-shadow-2xl">
        <defs>
          <clipPath id="jar-inner">
            <path d="M55 55 C55 40, 70 35, 100 35 C130 35, 145 40, 145 55 L150 70 C170 85, 175 115, 175 150 C175 195, 145 220, 100 220 C55 220, 25 195, 25 150 C25 115, 30 85, 50 70 Z" />
          </clipPath>
          <linearGradient id="liquidGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-jar-fill)" />
            <stop offset="100%" stopColor={statusColor} />
          </linearGradient>
          <linearGradient id="glassGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--color-glass-highlight)" stopOpacity="0.7" />
            <stop offset="50%" stopColor="var(--color-glass)" stopOpacity="0.1" />
            <stop offset="100%" stopColor="var(--color-glass)" stopOpacity="0.3" />
          </linearGradient>
        </defs>

        {/* Jar shadow */}
        <ellipse cx="100" cy="225" rx="70" ry="10" className="fill-black/10" />

        {/* Liquid fill */}
        <g clipPath="url(#jar-inner)">
          <motion.rect
            x="0"
            y="0"
            width="200"
            height="240"
            fill="url(#liquidGrad)"
            initial={false}
            animate={{ y: 240 - (240 * fillPercent) / 100 }}
            transition={{ type: "spring", stiffness: 60, damping: 14 }}
          />
          {/* Bubbles */}
          {[...Array(6)].map((_, i) => (
            <motion.circle
              key={i}
              r={2 + Math.random() * 3}
              cx={40 + i * 25}
              fill="white"
              fillOpacity="0.35"
              animate={{
                y: [220, 60],
                opacity: [0, 0.5, 0],
              }}
              transition={{
                duration: 3 + i * 0.6,
                repeat: Infinity,
                delay: i * 0.5,
                ease: "easeOut",
              }}
            />
          ))}
        </g>

        {/* Jar glass outline */}
        <path
          d="M55 55 C55 40, 70 35, 100 35 C130 35, 145 40, 145 55 L150 70 C170 85, 175 115, 175 150 C175 195, 145 220, 100 220 C55 220, 25 195, 25 150 C25 115, 30 85, 50 70 Z"
          fill="url(#glassGrad)"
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

        {/* Highlight */}
        <path
          d="M60 80 Q50 110 50 150 Q50 180 70 195"
          fill="none"
          stroke="var(--color-glass-highlight)"
          strokeWidth="4"
          strokeLinecap="round"
          opacity="0.6"
        />
      </svg>

      {/* Falling coins animation */}
      <AnimatePresence>
        {coins.map((coin) => (
          <motion.div
            key={coin.id}
            className="pointer-events-none absolute left-0 top-0 z-20 flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold shadow-lg"
            style={{ left: `${coin.x}%`, color: "#3d2b08" }}
            initial={{ y: -40, opacity: 0, scale: 0.5 }}
            animate={{ y: 140, opacity: [0, 1, 1, 0], scale: [0.5, 1.1, 1, 0.8] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.2, ease: "easeIn" }}
          >
            <div
              className="h-full w-full rounded-full"
              style={{
                background: "radial-gradient(circle at 30% 30%, var(--color-coin), var(--color-coin-shadow))",
                boxShadow: "inset -2px -2px 6px rgba(0,0,0,0.15)",
              }}
            />
          </motion.div>
        ))}
      </AnimatePresence>

      {/* Balance label floating over jar */}
      <div className="absolute inset-0 z-30 flex flex-col items-center justify-center pt-10">
        <motion.div
          key={status}
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 200, damping: 15 }}
          className="text-center"
        >
          <div className="text-sm font-medium text-white/80 drop-shadow-md">Balance</div>
          <div className="number-tabular text-4xl font-black text-white drop-shadow-lg">
            {currencySymbol}
            {(Math.abs(balance) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </motion.div>
      </div>
    </div>
  );
}
