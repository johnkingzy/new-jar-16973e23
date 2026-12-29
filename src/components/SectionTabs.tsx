import { Link } from "@tanstack/react-router";
import { motion } from "framer-motion";

type SectionTab = {
  label: string;
  to: "/p/$token/activity" | "/p/$token/upcoming" | "/p/$token/settings" | "/p/$token/people";
  active: boolean;
};

export function SectionTabs({
  token,
  label,
  tabs,
}: {
  token: string;
  label: string;
  tabs: SectionTab[];
}) {
  return (
    <nav
      className="mb-6 inline-flex items-center gap-1 rounded-xl border border-border bg-secondary/60 p-1"
      aria-label={label}
    >
      {tabs.map((tab) => (
        <Link
          key={tab.to}
          aria-current={tab.active ? "page" : undefined}
          to={tab.to}
          params={{ token }}
          search={(s) => s}
          className={`relative rounded-lg px-3.5 py-1.5 text-xs font-medium no-underline transition-colors ${
            tab.active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {tab.active && (
            <motion.span
              layoutId="settingsSubTab"
              transition={{ type: "spring", duration: 0.28, bounce: 0.14 }}
              className="absolute inset-0 rounded-lg border border-border bg-card shadow-xs"
            />
          )}
          <span className="relative z-10">{tab.label}</span>
        </Link>
      ))}
    </nav>
  );
}
