import { useMemo, useState } from "react";
import { Link, useParams } from "wouter";
import { trpc } from "@/_core/trpc";
import { formatRupees, categoryColor, sharePercent, parseRupeesToPaise, paiseToInput } from "@/lib/format";
import {
  PageShell,
  Panel,
  SectionHeading,
  LoadingState,
  ErrorState,
  EmptyState,
  FieldError,
} from "@/components/ghar/primitives";
import { ImagePicker, type PickedImage } from "@/components/ghar/ImagePicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

// ── Stat card ────────────────────────────────────────────────────────────────
function StatCard({
  label,
  value,
  hint,
  accent,
  icon,
}: {
  label: string;
  value: string;
  hint?: string;
  accent: string;
  icon: React.ReactNode;
}) {
  return (
    <Panel className="relative overflow-hidden p-4 sm:p-5">
      <div className="absolute inset-y-0 left-0 w-1" style={{ background: accent }} aria-hidden="true" />
      <div className="flex items-start justify-between gap-2 pl-2">
        <div className="min-w-0">
          <p className="text-[11.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            {label}
          </p>
          <p className="tnum mt-1.5 truncate text-[24px] font-extrabold leading-none tracking-tight sm:text-[27px]">
            {value}
          </p>
          {hint ? <p className="mt-1.5 text-[12px] text-muted-foreground">{hint}</p> : null}
        </div>
        <span
          className="flex size-9 shrink-0 items-center justify-center rounded-xl"
          style={{ background: `${accent}1a`, color: accent }}
        >
          {icon}
        </span>
      </div>
    </Panel>
  );
}

// ── Add expense form ─────────────────────────────────────────────────────────
function AddExpenseForm({
  personId,
  categories,
  defaultCategoryId,
  onDone,
}: {
  personId: string;
  categories: { id: string; name: string }[];
  defaultCategoryId?: string;
  onDone?: () => void;
}) {
  const utils = trpc.useUtils();
  const [categoryId, setCategoryId] = useState(defaultCategoryId ?? categories[0]?.id ?? "");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [isAdvance, setIsAdvance] = useState(false);
  const [image, setImage] = useState<PickedImage | null>(null);
  const [error, setError] = useState<string | null>(null);

  const create = trpc.ghar.createExpense.useMutation({
    onSuccess: async () => {
      setName("");
      setAmount("");
      setIsAdvance(false);
      setImage(null);
      setError(null);
      await Promise.all([
        utils.ghar.summary.invalidate({ personId }),
        utils.ghar.expenses.invalidate({ personId }),
        utils.ghar.overview.invalidate(),
      ]);
      onDone?.();
    },
    onError: (e) => setError(e.message),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!categoryId) return setError("Choose a category first.");
    if (!name.trim()) return setError("Expense name is required.");
    const paise = parseRupeesToPaise(amount);
    if (paise === null) return setError("Enter an amount greater than ₹0.");
    create.mutate({
      personId,
      categoryId,
      name: name.trim(),
      amountRupees: paise / 100,
      isAdvance,
      ...(image ? { imageKey: image.key, imageToken: image.token } : {}),
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-[1.1fr_1.3fr_0.9fr]">
        <div>
          <Label htmlFor="exp-category" className="mb-1.5 text-[12.5px] text-muted-foreground">
            Category
          </Label>
          <select
            id="exp-category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm shadow-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="exp-name" className="mb-1.5 text-[12.5px] text-muted-foreground">
            Expense name
          </Label>
          <Input
            id="exp-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Red, 9mm, Cement bags"
            maxLength={120}
            className="h-10 rounded-lg"
          />
        </div>
        <div>
          <Label htmlFor="exp-amount" className="mb-1.5 text-[12.5px] text-muted-foreground">
            Amount (₹)
          </Label>
          <Input
            id="exp-amount"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="1000"
            inputMode="decimal"
            className="tnum h-10 rounded-lg"
          />
        </div>
      </div>

      {/* Receipt photo (optional) */}
      <ImagePicker id="exp-image" value={image} onChange={setImage} />

      <FieldError>{error}</FieldError>

      {/* ADVANCE payment toggle — money paid up front, reported separately. */}
      <label
        htmlFor="exp-advance"
        className={cn(
          "flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 transition",
          isAdvance
            ? "border-amber/60 bg-amber/[0.08]"
            : "border-border bg-sand/40 hover:border-amber/40 hover:bg-amber/[0.04]",
        )}
      >
        <input
          id="exp-advance"
          type="checkbox"
          checked={isAdvance}
          onChange={(e) => setIsAdvance(e.target.checked)}
          className="mt-0.5 size-4 shrink-0 cursor-pointer accent-[var(--amber)]"
        />
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="text-[13.5px] font-bold text-foreground">ADVANCE payment</span>
            <span className="rounded-full bg-amber/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-amber-foreground">
              એડવાન્સ
            </span>
          </span>
          <span className="mt-0.5 block text-[12px] leading-snug text-muted-foreground">
            Tick this if the money was paid up front (to a contractor, shop or supplier) before the
            work or material arrived. It still counts in the grand total, but is shown separately on
            the dashboard and in the PDF report.
          </span>
        </span>
      </label>

      <div className="flex items-center gap-2">
        <Button type="submit" disabled={create.isPending} className="h-10 rounded-lg px-5 font-semibold">
          {create.isPending ? "Saving…" : "Add expense"}
        </Button>
        <span className="text-[12px] text-muted-foreground">Saved automatically</span>
      </div>
    </form>
  );
}

// ── One expense row (with inline edit) ───────────────────────────────────────
type ExpenseRowData = {
  id: string;
  name: string;
  amountPaise: number;
  categoryId: string;
  isAdvance: boolean;
  imageKey: string | null;
};

function ExpenseRow({
  personId,
  expense,
  categories,
}: {
  personId: string;
  expense: ExpenseRowData;
  categories: { id: string; name: string }[];
}) {
  const utils = trpc.useUtils();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(expense.name);
  const [amount, setAmount] = useState(paiseToInput(expense.amountPaise));
  const [categoryId, setCategoryId] = useState(expense.categoryId);
  const [isAdvance, setIsAdvance] = useState(expense.isAdvance);
  const [image, setImage] = useState<PickedImage | null>(
    expense.imageKey ? { key: expense.imageKey, token: "" } : null,
  );
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    await Promise.all([
      utils.ghar.summary.invalidate({ personId }),
      utils.ghar.expenses.invalidate({ personId }),
      utils.ghar.overview.invalidate(),
    ]);
  };

  const update = trpc.ghar.updateExpense.useMutation({
    onSuccess: async () => {
      setEditing(false);
      setError(null);
      await refresh();
    },
    onError: (e) => setError(e.message),
  });

  const remove = trpc.ghar.deleteExpense.useMutation({
    onSuccess: refresh,
    onError: (e) => setError(e.message),
  });

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Expense name is required.");
    const paise = parseRupeesToPaise(amount);
    if (paise === null) return setError("Enter an amount greater than ₹0.");
    // Only send the image fields when the photo actually changed.
    const imageChanged = (image?.key ?? null) !== (expense.imageKey ?? null);
    update.mutate({
      personId,
      id: expense.id,
      name: name.trim(),
      amountRupees: paise / 100,
      categoryId,
      isAdvance,
      ...(imageChanged
        ? image
          ? { imageKey: image.key, imageToken: image.token }
          : { imageKey: null, imageToken: null }
        : {}),
    });
  }

  if (editing) {
    return (
      <li className="rounded-xl border border-primary/30 bg-primary/[0.03] p-3">
        <form onSubmit={save} className="flex flex-col gap-2.5">
          <div className="grid gap-2 sm:grid-cols-[1.2fr_0.8fr_1fr]">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className="h-9 rounded-lg" aria-label="Expense name" />
            <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="tnum h-9 rounded-lg" aria-label="Amount in rupees" />
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              aria-label="Category"
              className="h-9 w-full rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <ImagePicker id={`edit-image-${expense.id}`} value={image} onChange={setImage} compact />
          <FieldError>{error}</FieldError>
          <label htmlFor={`edit-adv-${expense.id}`} className="flex cursor-pointer items-center gap-2 text-[12.5px]">
            <input
              id={`edit-adv-${expense.id}`}
              type="checkbox"
              checked={isAdvance}
              onChange={(e) => setIsAdvance(e.target.checked)}
              className="size-4 cursor-pointer accent-[var(--amber)]"
            />
            <span className="font-semibold text-foreground">ADVANCE payment</span>
            <span className="text-muted-foreground">(paid up front)</span>
          </label>
          <div className="flex items-center gap-2">
            <Button type="submit" size="sm" disabled={update.isPending} className="rounded-lg font-semibold">
              {update.isPending ? "Saving…" : "Save"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setEditing(false);
                setName(expense.name);
                setAmount(paiseToInput(expense.amountPaise));
                setCategoryId(expense.categoryId);
                setIsAdvance(expense.isAdvance);
                setImage(expense.imageKey ? { key: expense.imageKey, token: "" } : null);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="group flex items-center gap-2 rounded-xl border border-transparent px-2 py-2 transition hover:border-border hover:bg-sand/60">
      {expense.imageKey ? (
        <a
          href={`/app-storage/${expense.imageKey}`}
          target="_blank"
          rel="noreferrer"
          className="shrink-0"
          title="View receipt photo"
        >
          <img
            src={`/app-storage/${expense.imageKey}`}
            alt={`Receipt for ${expense.name}`}
            loading="lazy"
            className="size-9 rounded-lg border border-border object-cover"
          />
        </a>
      ) : null}
      <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-foreground">
        {expense.name}
        {expense.isAdvance ? (
          <span className="ml-1.5 inline-flex translate-y-[-1px] items-center gap-1 rounded-full bg-amber/15 px-1.5 py-0.5 align-middle text-[9.5px] font-bold uppercase tracking-[0.07em] text-amber-foreground">
            Advance
          </span>
        ) : null}
      </span>
      <span
        className={cn(
          "tnum shrink-0 text-[14px] font-semibold",
          expense.isAdvance ? "text-amber-foreground" : "text-foreground",
        )}
      >
        {formatRupees(expense.amountPaise)}
      </span>
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={() => setEditing(true)}
          aria-label={`Edit ${expense.name}`}
          className="rounded-md p-1.5 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4">
            <path d="M4 20h4l10-10a2.8 2.8 0 0 0-4-4L4 16v4Z" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => {
            if (confirm(`Delete “${expense.name}” (${formatRupees(expense.amountPaise)})?`)) {
              remove.mutate({ personId, id: expense.id });
            }
          }}
          disabled={remove.isPending}
          aria-label={`Delete ${expense.name}`}
          className="rounded-md p-1.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4">
            <path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      {error ? <span className="sr-only">{error}</span> : null}
    </li>
  );
}

// ── Category card ────────────────────────────────────────────────────────────
function CategoryCard({
  personId,
  category,
  expenses,
  categories,
  grandTotal,
}: {
  personId: string;
  category: {
    id: string;
    name: string;
    totalPaise: number;
    expenseCount: number;
    advancePaise: number;
    advanceCount: number;
    regularPaise: number;
    regularCount: number;
  };
  expenses: ExpenseRowData[];
  categories: { id: string; name: string }[];
  grandTotal: number;
}) {
  const utils = trpc.useUtils();
  const [open, setOpen] = useState(true);
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState(category.name);
  const [error, setError] = useState<string | null>(null);
  const color = categoryColor(category.name);
  const share = sharePercent(category.totalPaise, grandTotal);

  const refresh = async () => {
    await Promise.all([
      utils.ghar.summary.invalidate({ personId }),
      utils.ghar.expenses.invalidate({ personId }),
      utils.ghar.overview.invalidate(),
    ]);
  };

  const rename = trpc.ghar.renameCategory.useMutation({
    onSuccess: async () => {
      setRenaming(false);
      setError(null);
      await refresh();
    },
    onError: (e) => setError(e.message),
  });

  const remove = trpc.ghar.deleteCategory.useMutation({
    onSuccess: refresh,
    onError: (e) => setError(e.message),
  });

  return (
    <Panel className="overflow-hidden">
      <div className="flex items-start gap-3 p-4">
        <span className="mt-1 size-3 shrink-0 rounded-full" style={{ background: color }} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          {renaming ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newName.trim()) return setError("Category name is required.");
                rename.mutate({ personId, id: category.id, name: newName.trim() });
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <Input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={80}
                autoFocus
                className="h-8 max-w-[220px] rounded-lg"
                aria-label="Category name"
              />
              <Button type="submit" size="sm" disabled={rename.isPending} className="rounded-lg">
                Save
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setRenaming(false);
                  setNewName(category.name);
                  setError(null);
                }}
              >
                Cancel
              </Button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="flex w-full items-center gap-2 text-left"
              aria-expanded={open}
            >
              <h3 className="truncate text-[15.5px] font-bold tracking-tight">{category.name}</h3>
              <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-semibold text-secondary-foreground">
                {category.expenseCount} {category.expenseCount === 1 ? "entry" : "entries"}
              </span>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className={cn("ml-auto size-4 shrink-0 text-muted-foreground transition", open && "rotate-180")}
              >
                <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}

          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="tnum text-[19px] font-extrabold tracking-tight" style={{ color }}>
              {formatRupees(category.totalPaise)}
            </span>
            <span className="text-[12px] text-muted-foreground">{share}% of total</span>
          </div>
          {category.advanceCount > 0 ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px]">
              <span className="inline-flex items-center gap-1 font-semibold text-amber-foreground">
                <span className="size-1.5 rounded-full bg-amber" />
                Advance {formatRupees(category.advancePaise)}
                <span className="font-normal text-muted-foreground">({category.advanceCount})</span>
              </span>
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <span className="size-1.5 rounded-full bg-teal" />
                Regular {formatRupees(category.regularPaise)}
                <span className="font-normal">({category.regularCount})</span>
              </span>
            </div>
          ) : null}
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full transition-all" style={{ width: `${share}%`, background: color }} />
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setRenaming(true)}
            aria-label={`Rename ${category.name}`}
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
                category.expenseCount > 0
                  ? `Delete “${category.name}” and its ${category.expenseCount} expense(s)? This cannot be undone.`
                  : `Delete “${category.name}”?`;
              if (confirm(msg)) remove.mutate({ personId, id: category.id });
            }}
            disabled={remove.isPending}
            aria-label={`Delete ${category.name}`}
            className="rounded-md p-1.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4">
              <path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>

      {error ? (
        <p className="px-4 pb-2 text-[12.5px] font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      {open ? (
        <div className="border-t border-border bg-sand/40 px-2 py-2">
          {expenses.length === 0 ? (
            <p className="px-2 py-3 text-[13px] text-muted-foreground">
              No expenses in this category yet — add the first one below.
            </p>
          ) : (
            <ul className="flex flex-col">
              {expenses.map((e) => (
                <ExpenseRow key={e.id} personId={personId} expense={e} categories={categories} />
              ))}
            </ul>
          )}
          <div className="px-2 pb-1 pt-2">
            <AddExpenseForm personId={personId} categories={categories} defaultCategoryId={category.id} />
          </div>
        </div>
      ) : null}
    </Panel>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function Dashboard() {
  const params = useParams<{ personId: string }>();
  const personId = params.personId ?? "";
  const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(personId);

  const summary = trpc.ghar.summary.useQuery({ personId }, { enabled: valid, retry: false });
  const expenses = trpc.ghar.expenses.useQuery({ personId }, { enabled: valid, retry: false });

  const utils = trpc.useUtils();
  const [newCategory, setNewCategory] = useState("");
  const [catError, setCatError] = useState<string | null>(null);
  const [projectDraft, setProjectDraft] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);

  const createCategory = trpc.ghar.createCategory.useMutation({
    onSuccess: async () => {
      setNewCategory("");
      setCatError(null);
      await Promise.all([
        utils.ghar.summary.invalidate({ personId }),
        utils.ghar.overview.invalidate(),
      ]);
    },
    onError: (e) => setCatError(e.message),
  });

  const updatePerson = trpc.ghar.updatePerson.useMutation({
    onSuccess: async () => {
      setProjectDraft(null);
      setNameDraft(null);
      await Promise.all([
        utils.ghar.summary.invalidate({ personId }),
        utils.ghar.overview.invalidate(),
      ]);
    },
  });

  const byCategory = useMemo(() => {
    const map = new Map<string, ExpenseRowData[]>();
    for (const e of expenses.data ?? []) {
      const list = map.get(e.categoryId) ?? [];
      list.push({
        id: e.id,
        name: e.name,
        amountPaise: e.amountPaise,
        categoryId: e.categoryId,
        isAdvance: e.isAdvance,
        imageKey: e.imageKey ?? null,
      });
      map.set(e.categoryId, list);
    }
    return map;
  }, [expenses.data]);

  if (!valid) {
    return (
      <PageShell>
        <ErrorState
          title="That person does not exist"
          message="Pick a person from the start screen, or add a new one there."
        />
        <div className="mt-4 text-center">
          <Link href="/" className="text-sm font-semibold text-primary underline-offset-4 hover:underline">
            ← Back to all hisabs
          </Link>
        </div>
      </PageShell>
    );
  }

  if (summary.isPending) {
    return (
      <PageShell>
        <LoadingState />
      </PageShell>
    );
  }

  if (summary.isError || !summary.data) {
    return (
      <PageShell>
        <ErrorState
          title="Could not load this dashboard"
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
  const categories = s.categories.map((c) => ({ id: c.id, name: c.name }));
  const isBlank = s.totalCategories === 0;

  return (
    <PageShell>
      {/* ── Header ───────────────────────────────────────────────────────── */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-muted-foreground transition hover:text-primary"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5">
              <path d="M15 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            All hisabs
          </Link>

          {nameDraft === null ? (
            <button
              type="button"
              onClick={() => setNameDraft(s.displayName)}
              className="group mt-1.5 flex items-center gap-2 text-left"
              title="Rename this person"
            >
              <h1 className="text-[26px] font-extrabold leading-tight tracking-tight sm:text-[34px]">
                {s.displayName}
              </h1>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4 text-muted-foreground transition group-hover:text-primary">
                <path d="M4 20h4l10-10a2.8 2.8 0 0 0-4-4L4 16v4Z" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!nameDraft.trim()) return;
                updatePerson.mutate({ personId, displayName: nameDraft.trim() });
              }}
              className="mt-1.5 flex items-center gap-2"
            >
              <Input
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                maxLength={80}
                autoFocus
                className="h-9 max-w-[240px] rounded-lg text-[15px] font-bold"
                aria-label="Person's name"
              />
              <Button type="submit" size="sm" disabled={updatePerson.isPending} className="rounded-lg">
                Save
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setNameDraft(null)}>
                Cancel
              </Button>
            </form>
          )}

          {projectDraft === null ? (
            <button
              type="button"
              onClick={() => setProjectDraft(s.projectName)}
              className="mt-1 inline-flex items-center gap-1.5 text-[13px] text-muted-foreground transition hover:text-primary"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-3.5">
                <path d="M4 20h4l10-10a2.8 2.8 0 0 0-4-4L4 16v4Z" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {s.projectName || "Add project name"}
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                updatePerson.mutate({ personId, projectName: projectDraft });
              }}
              className="mt-1.5 flex items-center gap-2"
            >
              <Input
                value={projectDraft}
                onChange={(e) => setProjectDraft(e.target.value)}
                placeholder="e.g. Our home, Ahmedabad"
                maxLength={200}
                autoFocus
                className="h-8 max-w-[260px] rounded-lg"
                aria-label="Project name"
              />
              <Button type="submit" size="sm" disabled={updatePerson.isPending} className="rounded-lg">
                Save
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setProjectDraft(null)}>
                Cancel
              </Button>
            </form>
          )}
        </div>

        <Link
          href={`/p/${personId}/report`}
          className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-4 text-[13.5px] font-semibold text-accent-foreground shadow-sm transition hover:bg-accent/90"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className="size-4">
            <path d="M12 3v12m0 0 4-4m-4 4-4-4" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" strokeLinecap="round" />
          </svg>
          PDF report
        </Link>
      </div>

      {/* ── Stats ────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total expenses"
          value={String(s.totalExpenses)}
          hint={s.totalExpenses === 1 ? "1 entry recorded" : `${s.totalExpenses} entries recorded`}
          accent="var(--terracotta)"
          icon={
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4.5">
              <path d="M4 6h16M4 12h16M4 18h10" strokeLinecap="round" />
            </svg>
          }
        />
        <StatCard
          label="Total categories"
          value={String(s.totalCategories)}
          hint={s.totalCategories === 0 ? "None created yet" : "Your own categories"}
          accent="var(--teal)"
          icon={
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4.5">
              <path d="M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v5H4zM13 14h7v5h-7z" strokeLinejoin="round" />
            </svg>
          }
        />
        <StatCard
          label="Grand total"
          value={formatRupees(s.grandTotalPaise)}
          hint="All categories combined"
          accent="var(--amber)"
          icon={
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4.5">
              <path d="M7 5h6a4 4 0 0 1 0 8H7m0 0h7M7 5v14" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          }
        />
        <StatCard
          label="Advance paid"
          value={formatRupees(s.advanceTotalPaise)}
          hint={
            s.advanceCount === 0
              ? "No advance payments yet"
              : `${s.advanceCount} advance ${s.advanceCount === 1 ? "payment" : "payments"} · shown separately`
          }
          accent="var(--teal)"
          icon={
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4.5">
              <path d="M12 3v18M7 7h7a3 3 0 0 1 0 6H7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          }
        />
      </div>

      {/* Advance vs regular split — only when there is an advance to show. */}
      {s.advanceCount > 0 ? (
        <Panel className="mt-3 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-sand/50 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-lg bg-amber/15 text-amber-foreground">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4">
                  <path d="M12 3v18M7 7h7a3 3 0 0 1 0 6H7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <div>
                <h2 className="text-[14.5px] font-bold tracking-tight">
                  Advance payments <span className="font-semibold text-muted-foreground">· એડવાન્સ</span>
                </h2>
                <p className="text-[11.5px] text-muted-foreground">
                  Money paid up front, kept separate from completed purchases.
                </p>
              </div>
            </div>
            <span className="tnum text-[19px] font-extrabold tracking-tight text-amber-foreground">
              {formatRupees(s.advanceTotalPaise)}
            </span>
          </div>
          <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            <div className="px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-amber-foreground">
                Advance
              </p>
              <p className="tnum mt-1 text-[17px] font-extrabold tracking-tight">
                {formatRupees(s.advanceTotalPaise)}
              </p>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                {s.advanceCount} {s.advanceCount === 1 ? "entry" : "entries"} · {sharePercent(s.advanceTotalPaise, s.grandTotalPaise)}% of grand total
              </p>
            </div>
            <div className="px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-teal">Regular</p>
              <p className="tnum mt-1 text-[17px] font-extrabold tracking-tight">
                {formatRupees(s.regularTotalPaise)}
              </p>
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                {s.regularCount} {s.regularCount === 1 ? "entry" : "entries"} · {sharePercent(s.regularTotalPaise, s.grandTotalPaise)}% of grand total
              </p>
            </div>
          </div>
          <div className="h-1.5 w-full overflow-hidden bg-muted">
            <div
              className="h-full bg-amber"
              style={{ width: `${sharePercent(s.advanceTotalPaise, s.grandTotalPaise)}%` }}
            />
          </div>
        </Panel>
      ) : null}

      {/* ── Add expense (only when categories exist) ─────────────────────── */}
      {!isBlank ? (
        <Panel className="mt-4 p-4 sm:p-5">
          <SectionHeading
            title="ખર્ચ ઉમેરો · Add expense"
            hint="Pick a category, name the expense, enter the amount. Attach a receipt photo if you have one."
            className="mb-3"
          />
          <AddExpenseForm personId={personId} categories={categories} />
        </Panel>
      ) : null}

      {/* ── Category-wise summary ────────────────────────────────────────── */}
      <section className="mt-7">
        <SectionHeading
          title="Category-wise summary"
          hint={isBlank ? "Create your first category to begin." : "Tap a category to see and edit its expenses."}
        />

        {isBlank ? (
          <EmptyState
            title="This hisab is completely blank"
            description="No categories and no expenses yet. Create your first category — Colour, Plywood, Cement, Tiles, Electrical, Plumbing, or anything you like."
            action={
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newCategory.trim()) return setCatError("Category name is required.");
                  createCategory.mutate({ personId, name: newCategory.trim() });
                }}
                className="flex flex-col items-center gap-2"
              >
                <div className="flex items-center gap-2">
                  <Input
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    placeholder="e.g. Cement"
                    maxLength={80}
                    className="h-10 w-48 rounded-lg"
                    aria-label="New category name"
                  />
                  <Button type="submit" disabled={createCategory.isPending} className="h-10 rounded-lg px-4 font-semibold">
                    {createCategory.isPending ? "Creating…" : "Create category"}
                  </Button>
                </div>
                <FieldError>{catError}</FieldError>
              </form>
            }
          />
        ) : (
          <div className="flex flex-col gap-3">
            {s.categories.map((c) => (
              <CategoryCard
                key={c.id}
                personId={personId}
                category={c}
                expenses={byCategory.get(c.id) ?? []}
                categories={categories}
                grandTotal={s.grandTotalPaise}
              />
            ))}

            {/* Add another category */}
            <Panel className="p-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newCategory.trim()) return setCatError("Category name is required.");
                  createCategory.mutate({ personId, name: newCategory.trim() });
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <Input
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  placeholder="New category name"
                  maxLength={80}
                  className="h-10 min-w-[180px] flex-1 rounded-lg"
                  aria-label="New category name"
                />
                <Button type="submit" variant="outline" disabled={createCategory.isPending} className="h-10 rounded-lg px-4 font-semibold">
                  {createCategory.isPending ? "Adding…" : "+ Add category"}
                </Button>
              </form>
              <FieldError>{catError}</FieldError>
            </Panel>
          </div>
        )}
      </section>

      {/* ── Mobile sticky action ─────────────────────────────────────────── */}
      {!isBlank ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card/95 p-3 backdrop-blur sm:hidden">
          <a
            href="#add-expense"
            onClick={(e) => {
              e.preventDefault();
              document.getElementById("exp-name")?.scrollIntoView({ behavior: "smooth", block: "center" });
              document.getElementById("exp-name")?.focus({ preventScroll: true });
            }}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary text-[14.5px] font-bold text-primary-foreground shadow-sm"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className="size-4">
              <path d="M12 5v14M5 12h14" strokeLinecap="round" />
            </svg>
            ખર્ચ ઉમેરો · Add expense
          </a>
        </div>
      ) : null}
    </PageShell>
  );
}
