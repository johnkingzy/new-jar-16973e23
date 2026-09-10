import { Tag } from "antd";
import type { BrainSourceSummary } from "@/brain/types";

export function SourceChips({ sources }: { sources: BrainSourceSummary[] }) {
  if (sources.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1 px-4 pb-2">
      {sources.slice(0, 6).map((source) => (
        <Tag key={source.id}>
          {source.filename}
          {source.status === "ready"
            ? ` · ${source.factCount}`
            : source.status === "failed"
              ? " · failed"
              : " · reading"}
        </Tag>
      ))}
    </div>
  );
}
