import { useId } from "react";

const MINI_PATH =
  "M18 16 C18 11, 24 9, 32 9 C40 9, 46 11, 46 16 L48 22 C54 27, 56 38, 56 48 C56 62, 46 70, 32 70 C18 70, 8 62, 8 48 C8 38, 10 27, 16 22 Z";

export function MiniJar({
  name,
  amount,
  fill = 50,
  muted = false,
  bare = false,
}: {
  name: string;
  amount: string;
  fill?: number;
  muted?: boolean;
  bare?: boolean;
}) {
  const clipId = `mini-clip-${useId().replace(/:/g, "")}`;
  const level = 78 - (52 * Math.min(100, Math.max(8, fill))) / 100;
  return (
    <div className={`mini-jar ${muted ? "mini-jar-muted" : ""} ${bare ? "mini-jar-bare" : ""}`}>
      <svg viewBox="0 0 64 78" className="mini-jar-glass" aria-hidden>
        <defs>
          <clipPath id={clipId}>
            <path d={MINI_PATH} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect x="0" y={level} width="64" height="78" fill="var(--color-jar-fill)" opacity="0.9" />
        </g>
        <path
          d={MINI_PATH}
          fill="var(--color-glass)"
          stroke="var(--color-jar-stroke)"
          strokeWidth="2"
        />
        <ellipse
          cx="32"
          cy="16"
          rx="14"
          ry="4"
          fill="none"
          stroke="var(--color-jar-stroke)"
          strokeWidth="2"
        />
      </svg>
      {!bare && (
        <>
          <div className="mini-jar-name">{name}</div>
          <div className="mini-jar-amount number-tabular">{amount}</div>
        </>
      )}
    </div>
  );
}

export function personInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const a = parts[0]?.[0] ?? "";
  const b = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (a + b).toUpperCase() || "?";
}
