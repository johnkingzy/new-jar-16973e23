import { Tag } from "antd";
import type { BrainSourceSummary } from "@/brain/types";

function sourceLabel(source: BrainSourceSummary): string {
  if (source.status === "ready" && source.indexStatus === "pending") {
    return `${source.filename} · ${source.factCount} · indexing`;
  }
  if (source.status === "ready") return `${source.filename} · ${source.factCount}`;
  if (source.status === "failed" || source.indexStatus === "failed") {
    return `${source.filename} · failed`;
  }
  return `${source.filename} · reading`;
}

export function SourceChips({
  sources,
  canDelete,
  onDelete,
}: {
  sources: BrainSourceSummary[];
  canDelete: boolean;
  onDelete?: ((sourceId: string) => void) | undefined;
}) {
  if (sources.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1 px-4 pb-2">
      {sources.slice(0, 6).map((source) => (
        <Tag
          key={source.id}
          closable={canDelete}
          onClose={(event) => {
            event.preventDefault();
            onDelete?.(source.id);
          }}
        >
          {sourceLabel(source)}
        </Tag>
      ))}
    </div>
  );
}
