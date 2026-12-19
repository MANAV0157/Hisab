import { describe, expect, it } from "vitest";
import { EXPENSES_PER_PAGE, paginateExpenses } from "./pdf-pages";

const rows = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe("paginateExpenses", () => {
  it("puts 10 expenses on a page", () => {
    expect(EXPENSES_PER_PAGE).toBe(10);
    const pages = paginateExpenses(rows(10));
    expect(pages).toHaveLength(1);
    expect(pages[0]).toHaveLength(10);
  });

  it("starts the 11th expense on a new page", () => {
    const pages = paginateExpenses(rows(11));
    expect(pages).toHaveLength(2);
    expect(pages[0]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(pages[1]).toEqual([11]);
  });

  it("splits 25 expenses into 10 / 10 / 5 in order", () => {
    const pages = paginateExpenses(rows(25));
    expect(pages.map((p) => p.length)).toEqual([10, 10, 5]);
    expect(pages.flat()).toEqual(rows(25));
  });

  it("returns no pages for an empty list", () => {
    expect(paginateExpenses([])).toEqual([]);
  });
});
