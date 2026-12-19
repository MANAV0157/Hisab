import { useMemo, useRef, useState } from "react";
import { Link, useParams } from "wouter";
import { trpc } from "@/_core/trpc";
import { formatRupees, formatDate, categoryColor } from "@/lib/format";
import { EXPENSES_PER_PAGE, paginateExpenses } from "@/lib/pdf-pages";
import { PageShell, Panel, LoadingState, ErrorState, EmptyState } from "@/components/ghar/primitives";
import { Button } from "@/components/ui/button";

// PDF report. The report body is rendered as real DOM (so Gujarati text, ₹ and
// Indian digit grouping all render correctly), then rasterised with html2canvas
// and placed into A4 pages with jsPDF. Rasterising is deliberate: a text-based
// PDF would need an embedded Gujarati font, and a missing glyph shows as boxes.
//
// Pagination: the PDF is built from fixed A4 page nodes, each holding at most
// EXPENSES_PER_PAGE (10) expense rows — item 11 starts a new page, item 21 the
// next, and so on. The same page nodes are what the Print button prints.

type ReportRow = {
  id: string;
  name: string;
  amountPaise: number;
  isAdvance: boolean;
  imageKey: string | null;
  categoryId: string;
  categoryName: string;
};

// A4 at 96 dpi, in CSS pixels.
const PAGE_W = 794;
const PAGE_H = 1123;

export default function Report() {
  const params = useParams<{ personId: string }>();
  const personId = params.personId ?? "";
  const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(personId);

  const summary = trpc.ghar.summary.useQuery({ personId }, { enabled: valid, retry: false });
  const expenses = trpc.ghar.expenses.useQuery({ personId }, { enabled: valid, retry: false });

  const reportRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const byCategory = useMemo(() => {
    const map = new Map<string, { id: string; name: string; amountPaise: number; isAdvance: boolean; imageKey: string | null }[]>();
    for (const e of expenses.data ?? []) {
      const list = map.get(e.categoryId) ?? [];
      list.push({ id: e.id, name: e.name, amountPaise: e.amountPaise, isAdvance: e.isAdvance, imageKey: e.imageKey ?? null });
      map.set(e.categoryId, list);
    }
    return map;
  }, [expenses.data]);

  // Every expense in report order (category order, then the order inside each
  // category), flattened so the 10-per-page rule applies across the whole report.
  const allRows = useMemo<ReportRow[]>(() => {
    const out: ReportRow[] = [];
    for (const c of summary.data?.categories ?? []) {
      for (const r of byCategory.get(c.id) ?? []) {
        out.push({ ...r, categoryId: c.id, categoryName: c.name });
      }
    }
    return out;
  }, [summary.data, byCategory]);

  const pages = useMemo(() => paginateExpenses(allRows, EXPENSES_PER_PAGE), [allRows]);

  async function downloadPdf() {
    const container = pagesRef.current;
    if (!container) return;
    setBusy(true);
    setPdfError(null);
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import("html2canvas"),
        import("jspdf"),
      ]);

      const pageNodes = Array.from(container.querySelectorAll<HTMLElement>("[data-pdf-page]"));
      if (pageNodes.length === 0) throw new Error("Nothing to export yet.");

      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();

      for (let i = 0; i < pageNodes.length; i++) {
        const canvas = await html2canvas(pageNodes[i], {
          scale: 2,
          backgroundColor: "#ffffff",
          useCORS: true,
          logging: false,
          windowWidth: PAGE_W,
          width: PAGE_W,
          height: PAGE_H,
        });
        if (i > 0) pdf.addPage();
        pdf.addImage(canvas.toDataURL("image/jpeg", 0.94), "JPEG", 0, 0, pageW, pageH);
      }

      const safeName = (summary.data?.projectName || summary.data?.displayName || "hisab")
        .replace(/[^a-zA-Z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .toLowerCase();
      pdf.save(`${safeName || "hisab"}-report.pdf`);
    } catch (e) {
      setPdfError(e instanceof Error ? e.message : "Could not create the PDF. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!valid) {
    return (
      <PageShell>
        <ErrorState title="That person does not exist" message="Pick a person from the start screen." />
        <div className="mt-4 text-center">
          <Link href="/" className="text-sm font-semibold text-primary underline-offset-4 hover:underline">
            ← Back to all hisabs
          </Link>
        </div>
      </PageShell>
    );
  }

  if (summary.isPending || expenses.isPending) {
    return (
      <PageShell>
        <LoadingState label="Preparing your report…" />
      </PageShell>
    );
  }

  if (summary.isError || !summary.data) {
    return (
      <PageShell>
        <ErrorState
          title="Could not load the report"
          message="This person may have been removed, or the database could not be reached. Your saved data is safe — try again."
          onRetry={() => void summary.refetch()}
        />
        <div className="mt-4 text-center">
          <Link href="/" className="text-sm font-semibold text-primary underline-offset-4 hover:underline">
            ← Back to all hisabs
          </Link>
        </div>
      </PageShell>
    );
  }

  const s = summary.data;
  const hasData = s.totalCategories > 0;

  // Every advance payment, flattened with its category name, for the report's
  // separate advance section.
  const advanceRows = s.categories.flatMap((c) =>
    (byCategory.get(c.id) ?? [])
      .filter((r) => r.isAdvance)
      .map((r) => ({ ...r, categoryName: c.name })),
  );

  const reportDate = formatDate(new Date());

  return (
    <PageShell>
      {/* ── Toolbar (never printed) ─────────────────────────────────────────── */}
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href={`/p/${personId}`}
            className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-muted-foreground transition hover:text-primary"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5">
              <path d="M15 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Back to dashboard
          </Link>
          <h1 className="mt-1.5 text-[24px] font-extrabold tracking-tight sm:text-[30px]">PDF report</h1>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            {s.displayName} · {s.totalCategories} categories · {s.totalExpenses} expenses ·{" "}
            {pages.length} {pages.length === 1 ? "page" : "pages"} ({EXPENSES_PER_PAGE} expenses per page)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => window.print()} className="h-10 rounded-lg font-semibold">
            Print
          </Button>
          <Button
            onClick={downloadPdf}
            disabled={busy || !hasData}
            variant={hasData ? "default" : "outline"}
            title={hasData ? undefined : "Add a category and an expense first"}
            className="h-10 rounded-lg px-5 font-semibold disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busy ? "Creating PDF…" : "Download PDF"}
          </Button>
        </div>
      </div>

      {pdfError ? (
        <p className="no-print mb-3 rounded-lg bg-destructive/10 px-3 py-2 text-[13px] font-medium text-destructive" role="alert">
          {pdfError}
        </p>
      ) : null}

      {!hasData ? (
        <EmptyState
          title="Nothing to report yet"
          description="This hisab has no categories or expenses, so the PDF would be empty. Add a category and a few expenses first."
          action={
            <Link
              href={`/p/${personId}`}
              className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground"
            >
              Go to dashboard
            </Link>
          }
        />
      ) : (
        <>
          {/* ── On-screen report (continuous view) ─────────────────────────── */}
          <Panel className="screen-report overflow-hidden p-0">
            <div ref={reportRef} className="bg-white px-6 py-7 text-[#221C17] sm:px-10 sm:py-9">
              {/* Header */}
              <div className="flex items-start justify-between gap-4 border-b-2 border-[#B5472A] pb-4">
                <div className="min-w-0">
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-[#2E6E68]">
                    Hisab · હિસાબ
                  </p>
                  <h2 className="mt-1 text-[22px] font-extrabold leading-tight tracking-tight text-[#221C17]">
                    {s.projectName || "Home Construction Expense Report"}
                  </h2>
                  <p className="mt-1 text-[12px] text-[#6b5f55]">
                    Project name: {s.projectName || "—"} · Person: {s.displayName}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6b5f55]">Date</p>
                  <p className="text-[12.5px] font-bold">{reportDate}</p>
                </div>
              </div>

              {/* Categories */}
              <div className="mt-5 flex flex-col gap-5">
                {s.categories.map((c) => {
                  const rows = byCategory.get(c.id) ?? [];
                  return (
                    <section key={c.id} className="break-inside-avoid">
                      <div className="flex items-center justify-between gap-3 border-b border-[#e6ddd2] pb-1.5">
                        <div className="flex items-center gap-2">
                          <span className="size-2.5 rounded-full" style={{ background: categoryColor(c.name) }} />
                          <h3 className="text-[14px] font-extrabold tracking-tight">{c.name}</h3>
                        </div>
                        <span className="tnum text-[13px] font-extrabold" style={{ color: categoryColor(c.name) }}>
                          {formatRupees(c.totalPaise)}
                        </span>
                      </div>

                      {c.advanceCount > 0 ? (
                        <p className="mt-1 text-[10.5px] text-[#8a7d72]">
                          Advance {formatRupees(c.advancePaise)} ({c.advanceCount}) · Regular{" "}
                          {formatRupees(c.regularPaise)} ({c.regularCount})
                        </p>
                      ) : null}

                      {rows.length === 0 ? (
                        <p className="py-2 text-[11.5px] italic text-[#8a7d72]">No expenses in this category.</p>
                      ) : (
                        <table className="mt-1.5 w-full border-collapse text-[12px]">
                          <thead>
                            <tr className="text-left text-[10px] font-bold uppercase tracking-[0.1em] text-[#8a7d72]">
                              <th className="w-8 pb-1 font-bold">#</th>
                              <th className="pb-1 font-bold">Expense name</th>
                              <th className="w-20 pb-1 text-center font-bold">Type</th>
                              <th className="pb-1 text-right font-bold">Amount</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((r, i) => (
                              <tr key={r.id} className="border-t border-[#f0e9e0]">
                                <td className="tnum py-1 text-[#8a7d72]">{i + 1}</td>
                                <td className="py-1 font-medium">
                                  {r.name}
                                  {r.imageKey ? (
                                    <span className="ml-1.5 inline-block rounded bg-[#EEF4F3] px-1.5 py-0.5 align-middle text-[8.5px] font-bold uppercase tracking-[0.06em] text-[#2E6E68]">
                                      Photo
                                    </span>
                                  ) : null}
                                </td>
                                <td className="py-1 text-center">
                                  {r.isAdvance ? (
                                    <span className="inline-block rounded bg-[#FDF0D5] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.06em] text-[#8A5A00]">
                                      Advance
                                    </span>
                                  ) : (
                                    <span className="text-[9.5px] text-[#a89a8d]">Regular</span>
                                  )}
                                </td>
                                <td className="tnum py-1 text-right font-semibold">{formatRupees(r.amountPaise)}</td>
                              </tr>
                            ))}
                            <tr className="border-t-2 border-[#e6ddd2]">
                              <td />
                              <td className="py-1.5 text-[11.5px] font-bold uppercase tracking-[0.08em] text-[#6b5f55]">
                                {c.name} total
                              </td>
                              <td />
                              <td className="tnum py-1.5 text-right text-[12.5px] font-extrabold">
                                {formatRupees(c.totalPaise)}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      )}
                    </section>
                  );
                })}
              </div>

              {/* Advance payments — a separate section, so they never hide inside
                  the category totals. */}
              {s.advanceCount > 0 ? (
                <section className="mt-6 break-inside-avoid rounded-lg bg-[#FDF7EA] px-4 py-3 ring-1 ring-[#EBD9B4]">
                  <div className="flex items-center justify-between gap-3 border-b border-[#EBD9B4] pb-1.5">
                    <h3 className="text-[12.5px] font-extrabold uppercase tracking-[0.1em] text-[#8A5A00]">
                      Advance payments · એડવાન્સ
                    </h3>
                    <span className="tnum text-[13px] font-extrabold text-[#8A5A00]">
                      {formatRupees(s.advanceTotalPaise)}
                    </span>
                  </div>
                  <p className="mt-1 text-[10.5px] text-[#8a7d72]">
                    Money paid up front, before the work or material was delivered. Included in the
                    grand total, shown here separately.
                  </p>
                  <table className="mt-1.5 w-full border-collapse text-[12px]">
                    <thead>
                      <tr className="text-left text-[10px] font-bold uppercase tracking-[0.1em] text-[#8a7d72]">
                        <th className="w-8 pb-1 font-bold">#</th>
                        <th className="pb-1 font-bold">Expense name</th>
                        <th className="pb-1 font-bold">Category</th>
                        <th className="pb-1 text-right font-bold">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {advanceRows.map((r, i) => (
                        <tr key={r.id} className="border-t border-[#F0E4CC]">
                          <td className="tnum py-1 text-[#8a7d72]">{i + 1}</td>
                          <td className="py-1 font-medium">{r.name}</td>
                          <td className="py-1 text-[#6b5f55]">{r.categoryName}</td>
                          <td className="tnum py-1 text-right font-semibold">{formatRupees(r.amountPaise)}</td>
                        </tr>
                      ))}
                      <tr className="border-t-2 border-[#EBD9B4]">
                        <td />
                        <td className="py-1.5 text-[11.5px] font-bold uppercase tracking-[0.08em] text-[#6b5f55]">
                          Advance total
                        </td>
                        <td />
                        <td className="tnum py-1.5 text-right text-[12.5px] font-extrabold text-[#8A5A00]">
                          {formatRupees(s.advanceTotalPaise)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </section>
              ) : null}

              {/* Grand total */}
              <div className="mt-6 flex items-center justify-between gap-4 rounded-lg bg-[#FBF7F1] px-4 py-3 ring-1 ring-[#e6ddd2]">
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#6b5f55]">
                    Final grand total
                  </p>
                  <p className="text-[11px] text-[#8a7d72]">
                    {s.totalCategories} categories · {s.totalExpenses} expenses
                    {s.advanceCount > 0
                      ? ` · includes ${formatRupees(s.advanceTotalPaise)} advance`
                      : ""}
                  </p>
                </div>
                <p className="tnum text-[22px] font-extrabold tracking-tight text-[#B5472A]">
                  {formatRupees(s.grandTotalPaise)}
                </p>
              </div>

              <p className="mt-4 text-center text-[9.5px] text-[#a89a8d]">
                Generated by Hisab · {reportDate} · {s.displayName}
              </p>
            </div>
          </Panel>

          {/* ── Paginated A4 pages: the exact nodes rasterised into the PDF and
              printed. Each page holds at most 10 expense rows. ─────────────── */}
          <div ref={pagesRef} className="pdf-pages" aria-hidden="true">
            {pages.map((pageRows, pageIndex) => {
              const isLast = pageIndex === pages.length - 1;
              const startNo = pageIndex * EXPENSES_PER_PAGE + 1;
              return (
                <div
                  key={pageIndex}
                  data-pdf-page
                  className="pdf-page bg-white text-[#221C17]"
                  style={{ width: PAGE_W, height: PAGE_H, padding: "40px 44px", boxSizing: "border-box" }}
                >
                  <div className="flex h-full flex-col">
                    {/* Page header */}
                    <div className="flex items-start justify-between gap-4 border-b-2 border-[#B5472A] pb-3">
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#2E6E68]">
                          Hisab · હિસાબ
                        </p>
                        <h2 className="mt-0.5 text-[19px] font-extrabold leading-tight tracking-tight text-[#221C17]">
                          {s.projectName || "Home Construction Expense Report"}
                        </h2>
                        <p className="mt-0.5 text-[11px] text-[#6b5f55]">
                          Project name: {s.projectName || "—"} · Person: {s.displayName}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-[#6b5f55]">Date</p>
                        <p className="text-[11.5px] font-bold">{reportDate}</p>
                        <p className="mt-0.5 text-[9.5px] text-[#8a7d72]">
                          Page {pageIndex + 1} of {pages.length}
                        </p>
                      </div>
                    </div>

                    {/* Expense rows — at most 10 on this page */}
                    <table className="mt-3 w-full border-collapse text-[11.5px]">
                      <thead>
                        <tr className="text-left text-[9.5px] font-bold uppercase tracking-[0.1em] text-[#8a7d72]">
                          <th className="w-8 pb-1 font-bold">#</th>
                          <th className="pb-1 font-bold">Expense name</th>
                          <th className="w-32 pb-1 font-bold">Category</th>
                          <th className="w-20 pb-1 text-center font-bold">Type</th>
                          <th className="w-24 pb-1 text-right font-bold">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pageRows.map((r, i) => (
                          <tr key={r.id} className="border-t border-[#f0e9e0]">
                            <td className="tnum py-1.5 text-[#8a7d72]">{startNo + i}</td>
                            <td className="py-1.5 font-medium">
                              {r.name}
                              {r.imageKey ? (
                                <span className="ml-1.5 inline-block rounded bg-[#EEF4F3] px-1.5 py-0.5 align-middle text-[8px] font-bold uppercase tracking-[0.06em] text-[#2E6E68]">
                                  Photo
                                </span>
                              ) : null}
                            </td>
                            <td className="py-1.5 text-[#6b5f55]">
                              <span
                                className="mr-1.5 inline-block size-2 rounded-full align-middle"
                                style={{ background: categoryColor(r.categoryName) }}
                              />
                              {r.categoryName}
                            </td>
                            <td className="py-1.5 text-center">
                              {r.isAdvance ? (
                                <span className="inline-block rounded bg-[#FDF0D5] px-1.5 py-0.5 text-[8.5px] font-bold uppercase tracking-[0.06em] text-[#8A5A00]">
                                  Advance
                                </span>
                              ) : (
                                <span className="text-[9px] text-[#a89a8d]">Regular</span>
                              )}
                            </td>
                            <td className="tnum py-1.5 text-right font-semibold">{formatRupees(r.amountPaise)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    <div className="flex-1" />

                    {/* Last page: category totals, advance total, grand total */}
                    {isLast ? (
                      <div className="mt-4">
                        <div className="rounded-lg bg-[#FBF7F1] px-4 py-3 ring-1 ring-[#e6ddd2]">
                          <p className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-[#6b5f55]">
                            Category totals
                          </p>
                          <table className="mt-1.5 w-full border-collapse text-[11px]">
                            <tbody>
                              {s.categories.map((c) => (
                                <tr key={c.id} className="border-t border-[#efe7dc]">
                                  <td className="py-1">
                                    <span
                                      className="mr-1.5 inline-block size-2 rounded-full align-middle"
                                      style={{ background: categoryColor(c.name) }}
                                    />
                                    <span className="font-semibold">{c.name}</span>
                                    <span className="ml-1.5 text-[9.5px] text-[#8a7d72]">
                                      ({c.expenseCount} {c.expenseCount === 1 ? "expense" : "expenses"})
                                    </span>
                                  </td>
                                  <td className="tnum py-1 text-right font-bold">{formatRupees(c.totalPaise)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {s.advanceCount > 0 ? (
                          <div className="mt-2.5 flex items-center justify-between gap-3 rounded-lg bg-[#FDF7EA] px-4 py-2 ring-1 ring-[#EBD9B4]">
                            <div>
                              <p className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#8A5A00]">
                                Advance payments · એડવાન્સ
                              </p>
                              <p className="text-[9.5px] text-[#8a7d72]">
                                {s.advanceCount} {s.advanceCount === 1 ? "payment" : "payments"} paid up front ·
                                Regular {formatRupees(s.regularTotalPaise)} ({s.regularCount})
                              </p>
                            </div>
                            <p className="tnum text-[13px] font-extrabold text-[#8A5A00]">
                              {formatRupees(s.advanceTotalPaise)}
                            </p>
                          </div>
                        ) : null}

                        <div className="mt-2.5 flex items-center justify-between gap-4 rounded-lg bg-[#FBF7F1] px-4 py-3 ring-1 ring-[#e6ddd2]">
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#6b5f55]">
                              Final grand total
                            </p>
                            <p className="text-[10px] text-[#8a7d72]">
                              {s.totalCategories} categories · {s.totalExpenses} expenses
                              {s.advanceCount > 0
                                ? ` · includes ${formatRupees(s.advanceTotalPaise)} advance`
                                : ""}
                            </p>
                          </div>
                          <p className="tnum text-[20px] font-extrabold tracking-tight text-[#B5472A]">
                            {formatRupees(s.grandTotalPaise)}
                          </p>
                        </div>
                      </div>
                    ) : null}

                    <p className="mt-3 text-center text-[9px] text-[#a89a8d]">
                      Generated by Hisab · {reportDate} · {s.displayName} · Page {pageIndex + 1} of {pages.length}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </PageShell>
  );
}
