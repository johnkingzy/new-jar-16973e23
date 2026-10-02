import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Clock,
  Ellipsis,
  FolderTree,
  Gauge,
  Minus,
  Plus,
  Rows3,
  Settings,
  Share2,
  Users,
} from "lucide-react";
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
  "": <Gauge size={18} strokeWidth={2.2} />,
  activity: <Rows3 size={18} strokeWidth={2.2} />,
  people: <Users size={18} strokeWidth={2.2} />,
  upcoming: <Clock size={18} strokeWidth={2.2} />,
  jars: <FolderTree size={18} strokeWidth={2.2} />,
  share: <Share2 size={18} strokeWidth={2.2} />,
  settings: <Settings size={18} strokeWidth={2.2} />,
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
      <button type="button" className="dock-brand" onClick={onHome}>
        <span className="jars-switch-glyph" aria-hidden>
          <i />
          <i />
        </span>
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
  sections,
  active,
  onGo,
  onMore,
}: {
  sections: JarSection[];
  active: string;
  onGo: (path: string) => void;
  onMore: () => void;
}) {
  const docked = sections.filter((s) => s.dock);
  const moreActive = !docked.some((s) => s.path === active);
  const reduceMotion = useReducedMotion();

  return (
    <nav
      className="tab-dock"
      aria-label="Jar"
      style={{ gridTemplateColumns: `repeat(${docked.length + 1}, minmax(0, 1fr))` }}
    >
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
          {active === s.path &&
            (reduceMotion ? (
              <span className="dock-underline" />
            ) : (
              <motion.span
                className="dock-underline"
                layoutId="dock-underline"
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              />
            ))}
        </button>
      ))}
      <button type="button" className="dock-item" data-active={moreActive} onClick={onMore}>
        <Ellipsis size={18} strokeWidth={2.2} />
        More
        {moreActive &&
          (reduceMotion ? (
            <span className="dock-underline" />
          ) : (
            <motion.span
              className="dock-underline"
              layoutId="dock-underline"
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            />
          ))}
      </button>
    </nav>
  );
}
