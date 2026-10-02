/**
 * Map a name the model typed onto one person. Exact match wins. A unique
 * prefix is still unambiguous. Anything else is left for the person to pick.
 */
export function matchPerson<T extends { id: string; name: string }>(
  people: T[],
  name: string,
): T | null {
  const needle = name.trim().toLowerCase();
  if (!needle) return null;
  const exact = people.filter((person) => person.name.toLowerCase() === needle);
  if (exact.length === 1) return exact[0] ?? null;
  const prefix = people.filter((person) => person.name.toLowerCase().startsWith(needle));
  if (prefix.length === 1) return prefix[0] ?? null;
  return null;
}
