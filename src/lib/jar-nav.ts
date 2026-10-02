/**
 * The sections a jar is split into.
 *
 * Defined once because three places render this list: the desktop sidebar, the
 * mobile nav drawer, and each section's own header. Home is the jar. History
 * is the ledger. People is who the money is for. The rest sits under More.
 */
export type JarSection = {
  /** Route path suffix. Empty string is the index route. */
  path: "" | "activity" | "upcoming" | "jars" | "people" | "share" | "settings";
  label: string;
  /** Shown under the section title on inner pages. */
  blurb: string;
  /** On the phone dock. The rest live under More. */
  dock?: boolean;
  /** Owners only. */
  ownerOnly?: boolean;
};

export const JAR_SECTIONS: JarSection[] = [
  {
    path: "",
    label: "Jar",
    blurb: "What's in it.",
    dock: true,
  },
  {
    path: "activity",
    label: "History",
    blurb: "Every entry, newest first.",
    dock: true,
  },
  {
    path: "people",
    label: "People",
    blurb: "Who money is for, and who it comes from.",
    dock: true,
    ownerOnly: true,
  },
  {
    path: "upcoming",
    label: "Coming",
    blurb: "Repeats and anything dated ahead.",
  },
  {
    path: "jars",
    label: "Inside",
    blurb: "Jars living in this one.",
  },
  {
    path: "share",
    label: "Sharing",
    blurb: "Links you've handed out, and what each one can do.",
    ownerOnly: true,
  },
  {
    path: "settings",
    label: "Settings",
    blurb: "Rename the jar.",
    ownerOnly: true,
  },
];

export function sectionFor(path: string): JarSection | undefined {
  return JAR_SECTIONS.find((s) => s.path === path);
}
