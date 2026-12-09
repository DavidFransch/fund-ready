"use client";

import { AlertTriangle, BookOpen, Share2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { Fragment } from "react";
import { percent, rands, RHYTHM_LABEL, TYPE_LABEL, type BusinessPanel as PanelData, type ProgrammeRow } from "@/books/programme";
import { useAllBooks, type BooksSnapshot } from "@/books/store";
import type { Summary } from "@/books/summary";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { Divider, Panel, STROKE } from "./screen";
import { SummaryBubble } from "./summary-bubble";
import { markBooksOpened } from "./viewing";

export const TONE_TEXT = { positive: "text-positive", warning: "text-warning", negative: "text-negative", brand: "text-brand", ink: "text-ink", muted: "text-ink-muted" } as const;

function Row({ label, value, tone = "ink" }: { label: string; value: string; tone?: keyof typeof TONE_TEXT }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-3.5 py-3">
      <span className="text-[15px] text-ink-muted">{label}</span>
      <span className={cn("text-right text-[15px] font-semibold", TONE_TEXT[tone])}>{value}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="px-1 text-[13px] font-semibold text-ink-muted">{title}</h3>
      <Panel className="flex flex-col py-0.5">{children}</Panel>
    </section>
  );
}

/** One business, for a mentor: a side panel on desktop, a full-screen sheet on phone. */
export function BusinessPanelSheet({
  open,
  onOpenChange,
  snapshot,
  row,
  panel,
  summary,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  snapshot: BooksSnapshot | null;
  row: ProgrammeRow | null;
  panel: PanelData | null;
  summary: Summary | null;
}) {
  const { setActiveBusiness } = useAllBooks();
  const router = useRouter();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" showCloseButton={false} onOpenAutoFocus={(e) => e.preventDefault()} className="w-full max-w-none gap-0 overflow-y-auto border-0 p-0 sm:max-w-[460px] lg:border-l lg:border-hairline">
        {snapshot && row && panel && (
          <div className="flex min-h-full flex-col gap-5 px-5 pt-4 pb-6">
            <div className="flex items-start gap-3">
              <div className="flex min-w-0 flex-1 flex-col gap-1 pt-2">
                <SheetTitle className="text-[22px] font-semibold tracking-[-0.02em]">{row.name}</SheetTitle>
                <SheetDescription className="text-[15px] text-ink-muted">
                  {TYPE_LABEL[snapshot.business.type]} · Owner: {snapshot.business.owner} · Catches up {RHYTHM_LABEL[snapshot.business.rhythm].toLowerCase()}
                </SheetDescription>
              </div>
              <SheetClose className="flex size-11 shrink-0 items-center justify-center rounded-full bg-panel hover:bg-panel-strong" aria-label="Close">
                <X className="size-5" strokeWidth={STROKE} aria-hidden />
              </SheetClose>
            </div>

            <div className="flex flex-col gap-2">
              <span className={cn("text-[17px] font-semibold", TONE_TEXT[row.statusTone])}>{row.statusText}</span>
              <span className="flex items-center gap-1.5 text-[13px] text-ink-muted">
                <Share2 className="size-3.5" strokeWidth={STROKE} aria-hidden /> Shared with you by {panel.sharedBy}
              </span>
              {row.flags.map((f) => (
                <span key={f} className="flex items-center gap-1.5 text-sm font-medium text-ink">
                  <AlertTriangle className="size-4 shrink-0 text-negative" strokeWidth={STROKE} aria-hidden /> {f}
                </span>
              ))}
            </div>

            <Section title="Record keeping">
              {panel.health.map((sentence, i) => (
                <Fragment key={sentence}>
                  {i > 0 && <Divider />}
                  <p className="px-3.5 py-3 text-[15px]">{sentence}</p>
                </Fragment>
              ))}
            </Section>

            <Section title={`Last full period · ${panel.period.label}`}>
              <Row label="Sales" value={rands(panel.period.sales)} />
              <Divider />
              <Row label="Profit" value={rands(panel.period.profit)} tone={panel.period.profit < 0 ? "negative" : "ink"} />
              <Divider />
              <Row label="Profit margin" value={panel.period.margin === null ? "No sales" : percent(panel.period.margin)} />
              {panel.period.topTags.length > 0 && (
                <>
                  <Divider />
                  <div className="flex flex-col gap-1 px-3.5 py-3">
                    <span className="text-[13px] text-ink-muted">Top sales by {snapshot.business.tagKind}</span>
                    <span className="text-[15px] font-medium">{panel.period.topTags.map((t) => `${t.tag}\u00a0${rands(t.sales).replace(/ /g, "\u00a0")}`).join(" · ")}</span>
                  </div>
                </>
              )}
            </Section>

            <Section title="Customers">
              <Row label="Customers owe" value={rands(panel.owedToYou)} />
              <Divider />
              <Row label="Overdue more than 30 days" value={rands(panel.overdue)} tone={panel.overdue > 0 ? "negative" : "ink"} />
            </Section>

            {summary && (
              <section className="flex flex-col gap-2">
                <h3 className="px-1 text-[13px] font-semibold text-ink-muted">Last summary</h3>
                <SummaryBubble summary={summary} className="self-stretch" />
              </section>
            )}

            <Button
              size="primary"
              className="mt-auto"
              onClick={() => {
                setActiveBusiness(snapshot.business.id);
                markBooksOpened();
                onOpenChange(false);
                router.push("/");
              }}
            >
              <BookOpen className="size-5" strokeWidth={STROKE} aria-hidden /> Open books (read-only)
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
