/**
 * Stable cause code shared by every plant: derived from the S-EWO catalog item text,
 * which already carries the category numbering (e.g. "6.5 Failure / breakage").
 * Every catalog version creates new item rows, so the code is computed, not stored.
 * Renaming an item changes its code (accepted limitation, see the design spec).
 */
export function sewoCauseCode(label: string | null | undefined): string | null {
  if (!label) return null;
  const code = label
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return code || null;
}
