// PDF pagination for the Hisab report.
//
// The report's PDF puts exactly EXPENSES_PER_PAGE expense rows on each page:
// item 11 starts a fresh page, item 21 the next, and so on. This is a pure
// function so the rule is pinned by tests and shared by every person's report.

export const EXPENSES_PER_PAGE = 10;

/** Split rows into pages of at most `perPage` items, keeping their order. */
export function paginateExpenses<T>(rows: readonly T[], perPage: number = EXPENSES_PER_PAGE): T[][] {
  const size = Math.max(1, Math.floor(perPage));
  const pages: T[][] = [];
  for (let i = 0; i < rows.length; i += size) {
    pages.push(rows.slice(i, i + size));
  }
  return pages;
}
