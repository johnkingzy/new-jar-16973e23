import type { ReactNode } from "react";
import { Clock, Ellipsis, FolderTree, Gauge, Minus, Plus, Rows3 } from "lucide-react";
import { MoneyActionsContext, type MoneyActions } from "@/lib/jar-actions";
import { JAR_SECTIONS, type JarSection } from "@/lib/jar-nav";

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
  "": <Gauge size={18} strokeWidth={2.2} />,
  activity: <Rows3 size={18} strokeWidth={2.2} />,
  upcoming: <Clock size={18} strokeWidth={2.2} />,
  jars: <FolderTree size={18} strokeWidth={2.2} />,
};

export function MoneyPills({
  onIn,
  onOut,
  compact = false,
  hands = false,
}: {
  onIn: () => void;
  onOut: () => void;
  compact?: boolean;
  hands?: boolean;
}) {
  if (hands) {
    return (
      <div className="jar-hands">
        <button type="button" className="jar-hand jar-hand-in" onClick={() => onIn()}>
          <Plus size={18} strokeWidth={2.8} />
          Drop in
        </button>
        <button type="button" className="jar-hand jar-hand-out" onClick={() => onOut()}>
          <Minus size={18} strokeWidth={2.8} />
          Take out
        </button>
      </div>
    );
  }

  return (
    <div className={compact ? "flex gap-2" : "grid grid-cols-2 gap-3"}>
      <button
        type="button"
        className="money-pill money-pill-in"
        onClick={() => onIn()}
        aria-label="Drop in"
      >
        <Plus size={compact ? 16 : 18} strokeWidth={2.6} />
        <span className="money-pill-label">In</span>
      </button>
      <button
        type="button"
        className="money-pill money-pill-out"
        onClick={() => onOut()}
        aria-label="Take out"
      >
        <Minus size={compact ? 16 : 18} strokeWidth={2.6} />
        <span className="money-pill-label">Out</span>
      </button>
    </div>
  );
}

export function DesktopRail({
  sections,
  active,
  onGo,
  onHome,
}: {
  sections: JarSection[];
  active: string;
  onGo: (path: string) => void;
  onHome: () => void;
}) {
  return (
    <nav className="dock-rail" aria-label="Jar">
      <button type="button" className="dock-item mb-2" onClick={onHome}>
        <span className="text-2xl leading-none">🏺</span>
        Jars
      </button>
      {sections.map((s) => (
        <button
          key={s.path}
          type="button"
          className="dock-item"
          data-active={active === s.path}
          onClick={() => onGo(s.path)}
        >
          {ICONS[s.path] ?? <Ellipsis size={18} />}
          {s.label}
        </button>
      ))}
    </nav>
  );
}

export function PhoneDock({
  active,
  onGo,
  onMore,
}: {
  active: string;
  onGo: (path: string) => void;
  onMore: () => void;
}) {
  const docked = JAR_SECTIONS.filter((s) => s.dock);
  const moreActive = !docked.some((s) => s.path === active);

  return (
    <nav className="tab-dock" aria-label="Jar">
      {docked.map((s) => (
        <button
          key={s.path}
          type="button"
          className="dock-item"
          data-active={active === s.path}
          onClick={() => onGo(s.path)}
        >
          {ICONS[s.path]}
          {s.label}
        </button>
      ))}
      <button type="button" className="dock-item" data-active={moreActive} onClick={onMore}>
        <Ellipsis size={18} strokeWidth={2.2} />
        More
      </button>
    </nav>
  );
}
