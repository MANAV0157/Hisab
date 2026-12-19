import { Link } from "wouter";
import { PageShell, Panel } from "@/components/ghar/primitives";

// Friendly not-found page — never a bare "Not found" string.
export default function NotFound() {
  return (
    <PageShell>
      <Panel className="flex flex-col items-center gap-4 px-6 py-16 text-center">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-sand text-primary">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className="size-7">
            <path d="M3 10.5 12 3l9 7.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M5 9.5V21h14V9.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M9.5 14.5h5" strokeLinecap="round" />
          </svg>
        </div>
        <div>
          <h1 className="text-[22px] font-extrabold tracking-tight">This page is not part of the hisab</h1>
          <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">
            The link may be mistyped. Hisab keeps a separate hisab for every person you add, plus a PDF report for each.
          </p>
        </div>
        <Link
          href="/"
          className="inline-flex h-10 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
        >
          Go to all hisabs
        </Link>
      </Panel>
    </PageShell>
  );
}
