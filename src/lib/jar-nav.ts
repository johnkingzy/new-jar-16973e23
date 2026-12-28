/**
 * The sections a jar is split into.
 *
 * Opening a jar lands on History. The floating bar is History, Inside, and
 * Settings. Upcoming is a short list on History, with its own page for the
 * rest. People is a tab on Settings. Share is a button beside the balance.
 */
export type JarSection = {
  /** Route path suffix. Empty string is the index route. */
  path: "" | "activity" | "upcoming" | "jars" | "plan" | "people" | "share" | "settings";
  label: string;
  /** Shown under the section title on inner pages. */
  blurb: string;
  /** In the floating bar. */
  nav?: boolean;
  /** Owners only. */
  ownerOnly?: boolean;
  /** Visible only when planning is turned on in jar settings. */
  planningOnly?: boolean;
};

export const JAR_SECTIONS: JarSection[] = [
  {
    path: "activity",
    label: "History",
    blurb: "Every entry, newest first.",
    nav: true,
  },
  {
    path: "upcoming",
    label: "Upcoming",
    blurb: "Repeats and anything dated ahead.",
  },
  {
    path: "jars",
    label: "Inside",
    blurb: "Jars living in this one.",
    nav: true,
  },
  {
    path: "plan",
    label: "Plan",
    blurb: "Funding periods, planned amounts, carry-forward, and what's left.",
    nav: true,
    planningOnly: true,
  },
  {
    path: "people",
    label: "People",
    blurb: "Who money is for, and who it comes from.",
    ownerOnly: true,
  },
  {
    path: "share",
    label: "Share",
    blurb: "Links you've handed out, and what each one can do.",
    ownerOnly: true,
  },
  {
    path: "settings",
    label: "Settings",
    blurb: "Rename the jar.",
    nav: true,
    ownerOnly: true,
  },
];

export function sectionFor(path: string): JarSection | undefined {
  return JAR_SECTIONS.find((s) => s.path === path);
}

/** Which floating-bar item is current. Upcoming counts as History. People counts as Settings. */
export function navSection(path: string): JarSection["path"] | null {
  if (path === "" || path === "upcoming") return "activity";
  if (path === "people") return "settings";
  const section = JAR_SECTIONS.find((s) => s.nav && s.path === path);
  return section ? section.path : null;
}
