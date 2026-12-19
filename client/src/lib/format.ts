// Shared money + colour helpers for Hisab.
//
// Money is stored as integer PAISE everywhere (₹1 = 100) so totals never drift.
// These helpers are the ONLY place paise becomes a display string.

/** ₹1,23,456.50 — Indian digit grouping, no trailing .00 when the amount is whole. */
export function formatRupees(paise: number): string {
  const rupees = paise / 100;
  const hasPaise = Math.round(paise) % 100 !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(rupees);
}

/** Plain grouped number without the ₹ sign — for inputs and tight layouts. */
export function formatNumber(paise: number): string {
  const hasPaise = Math.round(paise) % 100 !== 0;
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

/** "1,500" → 150000 paise. Returns null for anything that is not a positive number. */
export function parseRupeesToPaise(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

/** Paise → the string an edit field should start with ("1500" or "1500.5"). */
export function paiseToInput(paise: number): string {
  return String(paise / 100);
}

/** A stable colour per category name, so the same category always looks the same. */
const CATEGORY_COLORS = [
  "#B5472A", // terracotta
  "#2E6E68", // blueprint teal
  "#C98A1B", // amber
  "#7A5C3E", // walnut
  "#4A6FA5", // slate blue
  "#8C4A6B", // plum
  "#5B7F3A", // olive
  "#A85A2E", // burnt sienna
];

export function categoryColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return CATEGORY_COLORS[hash % CATEGORY_COLORS.length];
}

/** Percentage share, rounded to a whole number, 0 when the total is 0. */
export function sharePercent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}

/** "14 Dec 2026" — used on the report header. */
export function formatDate(d: Date): string {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(d);
}
