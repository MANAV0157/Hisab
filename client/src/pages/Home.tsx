import { useState } from "react";
import { Link } from "wouter";
import { trpc } from "@/_core/trpc";
import { formatRupees } from "@/lib/format";
import { PageShell, Panel, Skeleton, ErrorState, FieldError } from "@/components/ghar/primitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// Person selection — the app's front door. No login: a card per person, each
// showing that person's current grand total. People can be added, renamed and
// removed here; each one keeps a completely separate hisab.

const CARD_ACCENTS = ["var(--terracotta)", "var(--teal)", "var(--amber)", "#7A5C3E", "#4A6FA5", "#8C4A6B"];

export default function Home() {
  const utils = trpc.useUtils();
  const overview = trpc.ghar.overview.useQuery();

  const [newName, setNewName] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [rowError, setRowError] = useState<string | null>(null);

  const refresh = () => utils.ghar.overview.invalidate();

  const createPerson = trpc.ghar.createPerson.useMutation({
    onSuccess: async () => {
      setNewName("");
      setAddError(null);
      await refresh();
    },
    onError: (e) => setAddError(e.message),
  });

  const updatePerson = trpc.ghar.updatePerson.useMutation({
    onSuccess: async () => {
      setRenamingId(null);
      setRowError(null);
      await refresh();
    },
    onError: (e) => setRowError(e.message),
  });

  const deletePerson = trpc.ghar.deletePerson.useMutation({
    onSuccess: async () => {
      setRowError(null);
      await refresh();
    },
    onError: (e) => setRowError(e.message),
  });

  function submitAdd(e: React.FormEvent) {
    e.preventDefault();
    setAddError(null);
    if (!newName.trim()) return setAddError("Name is required.");
    createPerson.mutate({ displayName: newName.trim() });
  }

  return (
    <PageShell>
      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <header className="relative overflow-hidden rounded-3xl border border-border bg-card shadow-[var(--shadow-card)]">
        <div className="blueprint-grid absolute inset-0 opacity-70" aria-hidden="true" />
        <div className="relative px-5 py-8 sm:px-9 sm:py-11">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="size-5">
                <path d="M3 10.5 12 3l9 7.5" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M5 9.5V21h14V9.5" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M10 21v-6h4v6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="text-[13px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Hisab
            </span>
          </div>

          <h1 className="mt-5 text-[30px] font-extrabold leading-[1.1] tracking-tight text-foreground sm:text-[42px]">
            હિસાબ
            <span className="mt-1 block text-[19px] font-bold text-primary sm:text-[24px]">
              Home Construction Expense Tracker
            </span>
          </h1>
          <p className="mt-3 max-w-xl text-[14.5px] leading-relaxed text-muted-foreground sm:text-[15.5px]">
            Track every rupee spent building your home — colour, plywood, cement, tiles, electrical,
            plumbing. Add as many people as you like; each one keeps their own separate hisab, saved
            automatically.
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] font-medium text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-teal" /> Saved automatically
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-amber" /> Totals calculated for you
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-primary" /> PDF report per person
            </span>
          </div>
        </div>
      </header>

      {/* ── Person cards ─────────────────────────────────────────────────── */}
      <section className="mt-7" aria-labelledby="choose-person">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 id="choose-person" className="text-lg font-bold tracking-tight sm:text-xl">
              Whose hisab do you want to open?
            </h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              No login needed. Pick a person, or add a new one below.
            </p>
          </div>
        </div>

        {overview.isPending ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </div>
        ) : overview.isError ? (
          <ErrorState
            title="Could not load the hisabs"
            message="We could not reach the database. Your saved data is safe — try again."
            onRetry={() => void overview.refetch()}
          />
        ) : overview.data.length === 0 ? (
          <Panel className="flex flex-col items-center gap-2 px-6 py-10 text-center">
            <h3 className="text-base font-bold">No people yet</h3>
            <p className="max-w-sm text-sm text-muted-foreground">
              Add the first person below — for example your own name — and their hisab starts blank.
            </p>
          </Panel>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {overview.data.map((p, i) => {
              const isBlank = p.grandTotalPaise === 0;
              const accent = CARD_ACCENTS[i % CARD_ACCENTS.length];
              const isRenaming = renamingId === p.id;
              return (
                <Panel key={p.id} className="relative h-full overflow-hidden p-5 sm:p-6">
                  <div className="absolute inset-x-0 top-0 h-1" style={{ background: accent }} aria-hidden="true" />

                  {isRenaming ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!renameDraft.trim()) return setRowError("Name is required.");
                        updatePerson.mutate({ personId: p.id, displayName: renameDraft.trim() });
                      }}
                      className="flex flex-col gap-2"
                    >
                      <label className="text-[12px] font-semibold text-muted-foreground" htmlFor={`rename-${p.id}`}>
                        Person's name
                      </label>
                      <Input
                        id={`rename-${p.id}`}
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        maxLength={80}
                        autoFocus
                        className="h-10 rounded-lg"
                      />
                      <div className="flex items-center gap-2">
                        <Button type="submit" size="sm" disabled={updatePerson.isPending} className="rounded-lg font-semibold">
                          {updatePerson.isPending ? "Saving…" : "Save name"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setRenamingId(null);
                            setRowError(null);
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <Link href={`/p/${p.id}`} className="group flex min-w-0 flex-1 items-center gap-3">
                          <span
                            className="flex size-11 shrink-0 items-center justify-center rounded-xl text-[15px] font-extrabold text-white shadow-sm"
                            style={{ background: accent }}
                          >
                            {p.displayName.trim().charAt(0).toUpperCase() || "?"}
                          </span>
                          <div className="min-w-0">
                            <h3 className="truncate text-[17px] font-bold leading-tight tracking-tight group-hover:text-primary">
                              {p.displayName}
                            </h3>
                            <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
                              {p.projectName ? p.projectName : "No project name yet"}
                            </p>
                          </div>
                        </Link>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(p.id);
                              setRenameDraft(p.displayName);
                              setRowError(null);
                            }}
                            aria-label={`Rename ${p.displayName}`}
                            title="Rename"
                            className="rounded-md p-1.5 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4">
                              <path d="M4 20h4l10-10a2.8 2.8 0 0 0-4-4L4 16v4Z" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const msg =
                                p.grandTotalPaise > 0
                                  ? `Remove “${p.displayName}” and ALL their categories and expenses (${formatRupees(p.grandTotalPaise)})? This cannot be undone.`
                                  : `Remove “${p.displayName}”?`;
                              if (confirm(msg)) deletePerson.mutate({ personId: p.id });
                            }}
                            disabled={deletePerson.isPending}
                            aria-label={`Remove ${p.displayName}`}
                            title="Remove person"
                            className="rounded-md p-1.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4">
                              <path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </button>
                        </div>
                      </div>

                      <Link href={`/p/${p.id}`} className="group mt-5 block">
                        <p className="text-[11.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                          Grand total
                        </p>
                        <p className="tnum mt-0.5 text-[26px] font-extrabold leading-none tracking-tight text-foreground">
                          {formatRupees(p.grandTotalPaise)}
                        </p>
                        <p className="mt-2 inline-flex items-center gap-1 text-[12.5px] text-muted-foreground group-hover:text-primary">
                          {isBlank ? "Blank — ready for the first entry" : "Open the dashboard"}
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5">
                            <path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </p>
                      </Link>
                    </>
                  )}
                </Panel>
              );
            })}
          </div>
        )}

        {rowError ? <FieldError>{rowError}</FieldError> : null}
      </section>

      {/* ── Add a person ─────────────────────────────────────────────────── */}
      <section className="mt-6" aria-labelledby="add-person">
        <Panel className="p-4 sm:p-5">
          <h2 id="add-person" className="text-[15px] font-bold tracking-tight">
            Add a person
          </h2>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">
            Each person gets their own categories, expenses, grand total and PDF report.
          </p>
          <form onSubmit={submitAdd} className="mt-3 flex flex-wrap items-center gap-2">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Manav, Papa, Rameshbhai"
              maxLength={80}
              className="h-10 min-w-[200px] flex-1 rounded-lg"
              aria-label="New person's name"
            />
            <Button type="submit" disabled={createPerson.isPending} className="h-10 rounded-lg px-5 font-semibold">
              {createPerson.isPending ? "Adding…" : "+ Add person"}
            </Button>
          </form>
          <FieldError>{addError}</FieldError>
        </Panel>
      </section>

      <footer className="mt-8 text-center text-[12px] text-muted-foreground">
        Every person's hisab is stored separately in the cloud. Anyone with this link can open, add,
        rename or remove people.
      </footer>
    </PageShell>
  );
}
