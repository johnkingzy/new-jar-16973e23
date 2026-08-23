interface StatPillProps {
  label: string;
  value: string;
  tone: "in" | "out";
}

export function StatPill({ label, value, tone }: StatPillProps) {
  return (
    <div className="glass-strong flex min-w-0 max-w-full items-center gap-2 rounded-full py-2 pl-2 pr-4">
      <span
        className="h-6 w-6 shrink-0 rounded-full"
        style={{
          background: tone === "in" ? "var(--color-money-in)" : "var(--color-money-out)",
          boxShadow: "inset 0 1px 0 0 var(--color-glass-highlight)",
        }}
      />
      <div className="min-w-0 leading-tight">
        <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
          {label}
        </div>
        <div className="number-tabular truncate text-sm font-bold">{value}</div>
      </div>
    </div>
  );
}
