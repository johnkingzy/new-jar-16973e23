/**
 * The workspace sections a jar is split into.
 */
export type JarSection = {
  /** Route path suffix. Empty string is the index route. */
  path: "" | "activity" | "upcoming" | "jars" | "plan" | "people" | "share" | "settings";
  label: string;
  /** Shown under the section title on inner pages. */
  blurb: string;
  /** Shown in the primary sidebar navigation. */
  nav?: boolean;
  /** Owners only. */
  ownerOnly?: boolean;
  /** Visible only when planning is turned on in jar settings. */
  planningOnly?: boolean;
};

export const JAR_SECTIONS: JarSection[] = [
  {
    path: "activity",
    label: "Activity",
    blurb: "Every transaction, newest first.",
    nav: true,
  },
  {
    path: "plan",
    label: "Plan",
    blurb: "Funding periods, planned amounts, carry-forward, and spending room.",
    nav: true,
    planningOnly: true,
  },
  {
    path: "jars",
    label: "Sub-jars",
    blurb: "Dedicated sub-accounts nested inside this jar.",
    nav: true,
  },
  {
    path: "upcoming",
    label: "Upcoming",
    blurb: "Scheduled repeats and future-dated entries.",
    nav: true,
  },
  {
    path: "people",
    label: "People",
    blurb: "Members contributing to or spending from this jar.",
    nav: true,
    ownerOnly: true,
  },
  {
    path: "share",
    label: "Share",
    blurb: "Access links and permissions.",
    ownerOnly: true,
  },
  {
    path: "settings",
    label: "Settings",
    blurb: "Jar preferences, presets, API tokens, review queue, and audit log.",
    nav: true,
    ownerOnly: true,
  },
];

export function sectionFor(path: string): JarSection | undefined {
  return JAR_SECTIONS.find((s) => s.path === path);
}

/** Which sidebar item is active. */
export function navSection(path: string): JarSection["path"] | null {
  if (path === "") return "activity";
  if (path === "share") return "settings";
  const section = JAR_SECTIONS.find((s) => s.nav && s.path === path);
  return section ? section.path : null;
}
