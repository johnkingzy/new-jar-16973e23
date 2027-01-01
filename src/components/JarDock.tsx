import type { ReactNode } from "react";
import { FolderTree, Minus, Plus, Rows3, Settings } from "lucide-react";
import { MoneyActionsContext, type MoneyActions } from "@/lib/jar-actions";
import type { JarSection } from "@/lib/jar-nav";

export function MoneyActionsProvider({
  value,
  children,
}: {
  value: MoneyActions;
  children: ReactNode;
}) {
  return <MoneyActionsContext.Provider value={value}>{children}</MoneyActionsContext.Provider>;
}

const ICONS: Record<string, React.ReactNode> = {
  activity: <Rows3 size={18} strokeWidth={2.2} />,
  jars: <FolderTree size={18} strokeWidth={2.2} />,
  settings: <Settings size={18} strokeWidth={2.2} />,
};

export function FloatMoney({ onIn, onOut }: { onIn: () => void; onOut: () => void }) {
  return (
    <div className="float-money">
      <button type="button" className="float-money-in" onClick={() => onIn()}>
        <Plus size={16} strokeWidth={2.6} />
        Add money
      </button>
      <button type="button" className="float-money-out" onClick={() => onOut()}>
        <Minus size={16} strokeWidth={2.6} />
        Log expense
      </button>
    </div>
  );
}

export function FloatNav({
  sections,
  active,
  onGo,
}: {
  sections: JarSection[];
  active: string | null;
  onGo: (path: string) => void;
}) {
  return (
    <nav className="float-nav" aria-label="Jar">
      {sections.map((s) => (
        <button
          key={s.path || "jar"}
          type="button"
          data-active={active === s.path}
          aria-current={active === s.path ? "page" : undefined}
          onClick={() => onGo(s.path)}
        >
          {ICONS[s.path]}
          {s.label}
        </button>
      ))}
    </nav>
  );
}
