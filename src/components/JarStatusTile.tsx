import { motion } from "framer-motion";
import { formatCurrency, type JarStatus, type Projection } from "@/lib/jar-format";

const STATUS_LABEL: Record<JarStatus, string> = {
  funded: "All good",
  low: "Running low",
  owe: "Top up needed",
};

interface JarStatusTileProps {
  status: JarStatus;
  balance: number;
  currencySymbol: string;
  repeatAmount: number | null;
  projection: Projection | null;
}

export function JarStatusTile({
  status,
  balance,
  currencySymbol,
  repeatAmount,
  projection,
}: JarStatusTileProps) {
  return (
    <motion.div
      initial={{ y: 16, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ delay: 0.05 }}
      className="glass min-w-0 rounded-[1.75rem] p-4 sm:rounded-[2rem] sm:p-5"
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
          Status
        </span>
        <span
          className="rounded-full px-3 py-1 text-xs font-bold"
          style={{
            background: `var(--color-state-${status})`,
            color: "var(--color-state-foreground)",
          }}
        >
          {STATUS_LABEL[status]}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">
        {status === "funded" && "The jar is funded for upcoming payments."}
        {status === "low" &&
          projection &&
          `You owe ${formatCurrency(currencySymbol, projection.owed)} by ${projection.nextPaymentDate}.`}
        {status === "owe" &&
          `The jar is short ${formatCurrency(currencySymbol, Math.abs(balance))}.`}
      </p>

      {projection && (
        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between text-xs font-semibold text-muted-foreground">
            <span>Next payment {projection.nextPaymentDate}</span>
            <span>{formatCurrency(currencySymbol, repeatAmount ?? 0)}</span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-secondary">
            <motion.div
              initial={{ width: 0 }}
              animate={{
                width: `${Math.min(
                  100,
                  Math.max(0, (balance / Math.max(1, balance + projection.owed)) * 100),
                )}%`,
              }}
              transition={{ type: "spring", stiffness: 60, damping: 18 }}
              className="h-full rounded-full"
              style={{ background: "var(--color-state-funded)" }}
            />
          </div>
        </div>
      )}
    </motion.div>
  );
}
