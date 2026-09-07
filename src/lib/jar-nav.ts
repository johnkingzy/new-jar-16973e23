/**
 * The sections a jar is split into.
 *
 * Defined once because three places render this list: the desktop sidebar, the
 * mobile nav drawer, and each section's own header. The shape mirrors what people
 * already know from other money apps — overview, transactions, recurring, accounts
 * — mapped onto what a jar actually holds.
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
    label: "Activity",
    blurb: "Every entry, newest first.",
    dock: true,
  },
  {
    path: "upcoming",
    label: "Coming",
    blurb: "Repeats and anything dated ahead.",
    dock: true,
  },
  {
    path: "jars",
    label: "Inside",
    blurb: "Split the jar and move money between the parts.",
    dock: true,
  },
  {
    path: "people",
    label: "People",
    blurb: "Who money is for, and who it comes from.",
    ownerOnly: true,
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
