import { motion } from "framer-motion";
import { formatCurrency } from "@/lib/jar-format";
import type { PotNode } from "@/lib/jar-types";

interface JarGraphProps {
  nodes: PotNode[];
  rootId: string;
  activeId: string;
  currencySymbol: string;
  onOpen: (potId: string) => void;
}

type Placed = PotNode & { x: number; y: number };

const NODE_W = 168;
const NODE_H = 62;
const GAP_X = 22;
const GAP_Y = 74;

/**
 * A left-to-right map of the jar tree. Positions come from a simple two-pass
 * layout: leaves get the next free slot, parents centre over their children.
 */
function layout(nodes: PotNode[], rootId: string): { placed: Placed[]; width: number; height: number } {
  const byParent = new Map<string | null, PotNode[]>();
  for (const node of nodes) {
    const key = node.id === rootId ? "__root__" : node.parent_pot_id;
    const list = byParent.get(key) ?? [];
    list.push(node);
    byParent.set(key, list);
  }

  const placed: Placed[] = [];
  let slot = 0;
  let maxDepth = 0;

  const walk = (node: PotNode, depth: number): number => {
    maxDepth = Math.max(maxDepth, depth);
    const kids = byParent.get(node.id) ?? [];
    let centre: number;
    if (kids.length === 0) {
      centre = slot;
      slot += 1;
    } else {
      const positions = kids.map((kid) => walk(kid, depth + 1));
      centre = (positions[0]! + positions[positions.length - 1]!) / 2;
    }
    placed.push({
      ...node,
      x: depth * (NODE_W + GAP_X),
      y: centre * GAP_Y,
    });
    return centre;
  };

  const root = nodes.find((n) => n.id === rootId);
  if (root) walk(root, 0);

  return {
    placed,
    width: (maxDepth + 1) * (NODE_W + GAP_X),
    height: Math.max(slot, 1) * GAP_Y + 8,
  };
}

export function JarGraph({ nodes, rootId, activeId, currencySymbol, onOpen }: JarGraphProps) {
  const { placed, width, height } = layout(nodes, rootId);
  const byId = new Map(placed.map((n) => [n.id, n]));

  return (
    <div className="glass min-w-0 overflow-x-auto rounded-[2rem] p-4 sm:p-5">
      <div className="mb-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">
        Jar map
      </div>
      <svg width={width} height={height} className="max-w-full" role="presentation">
        {placed.map((node) => {
          const parent = node.id === rootId ? null : byId.get(node.parent_pot_id ?? "");
          if (!parent) return null;
          const x1 = parent.x + NODE_W;
          const y1 = parent.y + NODE_H / 2;
          const x2 = node.x;
          const y2 = node.y + NODE_H / 2;
          const mid = (x1 + x2) / 2;
          return (
            <path
              key={`edge-${node.id}`}
              d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              className="text-muted-foreground/40"
            />
          );
        })}

        {placed.map((node) => (
          <motion.g
            key={node.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="cursor-pointer"
            onClick={() => onOpen(node.id)}
          >
            <rect
              x={node.x}
              y={node.y}
              width={NODE_W}
              height={NODE_H}
              rx={18}
              className={
                node.id === activeId
                  ? "fill-primary/20 stroke-primary"
                  : "fill-secondary stroke-border"
              }
              strokeWidth={2}
            />
            <text
              x={node.x + 14}
              y={node.y + 25}
              className="fill-foreground text-[13px] font-bold"
            >
              {node.name.length > 18 ? `${node.name.slice(0, 17)}…` : node.name}
            </text>
            <text
              x={node.x + 14}
              y={node.y + 45}
              className="fill-muted-foreground text-[12px] font-semibold"
            >
              {node.balance < 0 ? "−" : ""}
              {formatCurrency(currencySymbol, node.balance)}
              {node.childCount > 0 ? ` · ${node.childCount} inside` : ""}
            </text>
          </motion.g>
        ))}
      </svg>
    </div>
  );
}
