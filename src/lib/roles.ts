/**
 * Client-safe role types and display helpers.
 *
 * These live here rather than in `pots.server.ts` on purpose: route files and
 * components ship to the browser bundle, and importing a *value* from a
 * `.server` module drags `node:crypto` and the service-role client factory into
 * the client module graph. Type-only imports are erased at compile time, but
 * these helpers are values, so they need a module with no server dependencies.
 */

export type ShareRole = "viewer" | "editor" | "scoped_editor" | "owner";

/** Short badge text for a role. */
export const ROLE_LABEL: Record<ShareRole, string> = {
  owner: "Owner",
  editor: "Editor",
  scoped_editor: "Limited",
  viewer: "View only",
};

/** Reads as "Added to your jars as ...". */
export function describeRole(role: ShareRole): string {
  switch (role) {
    case "owner":
      return "the owner";
    case "editor":
      return "an editor";
    case "scoped_editor":
      return "a limited editor";
    default:
      return "a viewer";
  }
}

/** Explains what saving to an email will preserve. */
export function roleBlurb(role: ShareRole): string {
  switch (role) {
    case "owner":
      return "You'll keep full control of this jar.";
    case "editor":
      return "You'll keep the same edit access this link gives you.";
    case "scoped_editor":
      return "You'll keep the same limited access this link gives you.";
    default:
      return "You'll keep the same view-only access this link gives you.";
  }
}

/**
 * Higher wins. Used server-side to decide whether claiming a link upgrades the
 * access a user already has saved for a jar.
 */
export const ROLE_RANK: Record<ShareRole, number> = {
  viewer: 1,
  scoped_editor: 2,
  editor: 3,
  owner: 4,
};
