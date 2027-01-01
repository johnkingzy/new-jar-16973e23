import { Card, Progress, Tag, Typography } from "antd";
import { formatCurrency, formatDay, type Commitments, type JarStatus } from "@/lib/jar-format";

const STATUS: Record<JarStatus, { label: string; color: string }> = {
  funded: { label: "All good", color: "success" },
  low: { label: "Running low", color: "warning" },
  owe: { label: "Overdrawn", color: "error" },
};

interface JarStatusTileProps {
  status: JarStatus;
  balance: number;
  currencySymbol: string;
  commitments: Commitments;
  /** Nested jars count towards the balance, so say so when there are any. */
  includesSubJars: boolean;
}

export function JarStatusTile({
  status,
  balance,
  currencySymbol,
  commitments,
  includesSubJars,
}: JarStatusTileProps) {
  const next = commitments.next;
  const covered =
    commitments.out > 0
      ? Math.min(100, Math.max(0, (Math.max(0, balance) / commitments.out) * 100))
      : 100;

  return (
    <Card
      title="Status"
      extra={<Tag color={STATUS[status].color}>{STATUS[status].label}</Tag>}
      size="small"
    >
      <Typography.Paragraph type="secondary" style={{ marginBottom: includesSubJars ? 4 : 0 }}>
        {status === "owe" &&
          `This jar is overdrawn by ${formatCurrency(currencySymbol, Math.abs(balance))}.`}
        {status === "low" &&
          `What's scheduled comes to more than the jar holds. Add ${formatCurrency(
            currencySymbol,
            commitments.shortfall,
          )} to cover it.`}
        {status === "funded" &&
          (commitments.out > 0
            ? "Everything scheduled is covered."
            : "Nothing scheduled. Add an entry whenever money moves.")}
      </Typography.Paragraph>

      {includesSubJars && (
        <Typography.Text type="secondary" className="text-xs">
          Includes everything set aside in sub-jars.
        </Typography.Text>
      )}

      {next && (
        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between gap-2">
            <Typography.Text type="secondary" className="text-xs font-semibold">
              Next {next.direction === "in" ? "in" : "out"} {formatDay(next.date)}
              {next.jarName ? ` · ${next.jarName}` : ""}
            </Typography.Text>
            <Typography.Text className="number-tabular text-xs font-semibold">
              {formatCurrency(currencySymbol, next.amount)}
            </Typography.Text>
          </div>
          <Progress
            percent={Math.round(covered)}
            showInfo={false}
            strokeColor="var(--color-state-funded)"
          />
        </div>
      )}
    </Card>
  );
}
