import { Button, Typography } from "antd";
import { ChevronRight, Layers, Minus, Plus } from "lucide-react";
import { formatCurrency } from "@/lib/jar-format";
import type { PotNode } from "@/lib/jar-types";

interface SubJarRowProps {
  jar: PotNode;
  currencySymbol: string;
  canEdit: boolean;
  onOpen: () => void;
  onIn: () => void;
  onOut: () => void;
}

export function SubJarRow({ jar, currencySymbol, canEdit, onOpen, onIn, onOut }: SubJarRowProps) {
  return (
    <div className="jar-row">
      <button type="button" onClick={onOpen} className="jar-row-main text-left">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-accent text-muted-foreground">
          <Layers size={16} strokeWidth={1.7} aria-hidden />
        </span>
        <span className="jar-row-body">
          <span className="jar-row-title">{jar.name}</span>
          <Typography.Text type="secondary" className="block text-xs">
            {jar.childCount > 0 ? `${jar.childCount} inside` : "Has its own in and out"}
          </Typography.Text>
        </span>
      </button>

      <div className="jar-row-side">
        <span className="number-tabular whitespace-nowrap font-bold">
          {jar.rollup < 0 ? "−" : ""}
          {formatCurrency(currencySymbol, jar.rollup)}
        </span>
        <div className="flex items-center">
          {canEdit && (
            <>
              <Button
                type="text"
                shape="circle"
                size="small"
                aria-label={`Add money to ${jar.name}`}
                onClick={onIn}
                icon={<Plus size={15} />}
              />
              <Button
                type="text"
                shape="circle"
                size="small"
                aria-label={`Log expense from ${jar.name}`}
                onClick={onOut}
                icon={<Minus size={15} />}
              />
            </>
          )}
          <ChevronRight size={16} style={{ opacity: 0.5 }} />
        </div>
      </div>
    </div>
  );
}
