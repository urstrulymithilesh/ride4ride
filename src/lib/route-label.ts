/**
 * Route label prefix stored at the top of a post's description.
 *
 * A university/airport pick in the post form ("UNT · Denton, TX",
 * "ORD Airport, Chicago, IL") is geocoded to plain city/state before
 * saving — without this prefix the specific place is lost and cards
 * could only show "Denton, TX". Quick-post therefore stores the
 * picked labels as a machine-readable first line:
 *
 *   route: UNT · Denton, TX -> Irving, TX
 *   <user's note…>
 *
 * Cards parse it back into endpoint labels and strip it from the
 * displayed note. Pure/client-safe; the server writer lives in
 * app/rides/actions.ts (submitQuickPost).
 */
export interface RouteLabelPrefix {
  from: string;
  to: string;
  note: string;
}

export function routeLabelPrefixText(
  from: string,
  to: string,
  note: string,
): string {
  const head = `route: ${from} -> ${to}`;
  const trimmed = note.trim();
  return trimmed ? `${head}\n${trimmed}` : head;
}

export function parseRouteLabelPrefix(
  description: string | null | undefined,
): RouteLabelPrefix | null {
  if (!description) return null;
  const nl = description.indexOf("\n");
  const head = (nl >= 0 ? description.slice(0, nl) : description).trim();
  if (!head.startsWith("route: ")) return null;
  const body = head.slice("route: ".length);
  const idx = body.lastIndexOf(" -> ");
  if (idx <= 0) return null;
  const from = body.slice(0, idx).trim();
  const to = body.slice(idx + 4).trim();
  if (!from || !to) return null;
  return { from, to, note: nl >= 0 ? description.slice(nl + 1).trim() : "" };
}
