import { Link } from "@tanstack/react-router";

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
    <nav className="section-tabs" aria-label={label}>
      {tabs.map((tab) => (
        <Link
          key={tab.to}
          className="section-tab"
          data-active={tab.active || undefined}
          aria-current={tab.active ? "page" : undefined}
          to={tab.to}
          params={{ token }}
          search={(s) => s}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
