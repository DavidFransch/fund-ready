"use client";

import { AlertTriangle, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { PROGRAMME } from "@/books/businesses";
import { healthOf, type HealthStatus } from "@/books/health";
import { nudgesFor } from "@/books/nudges";
import { businessPanel, byWorstFirst, programmeRow, rands, type ProgrammeRow } from "@/books/programme";
import { summaryFor } from "@/books/summary";
import { useAllBooks, useBooks } from "@/books/store";
import { BusinessPanelSheet, TONE_TEXT } from "@/components/app/business-panel";
import { DemoMenu } from "@/components/app/demo-menu";
import { Loading, Panel, Screen, STROKE } from "@/components/app/screen";
import { ViewingAsControl } from "@/components/app/viewing";
import { cn } from "@/lib/utils";

const KPIS: { status: HealthStatus; tone: keyof typeof TONE_TEXT }[] = [
  { status: "Up to date", tone: "positive" },
  { status: "Slipping", tone: "warning" },
  { status: "Stopped", tone: "negative" },
  { status: "New", tone: "brand" },
];

const COLS = "grid grid-cols-[minmax(0,1.5fr)_minmax(0,1.35fr)_84px_minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1.4fr)_20px] items-center gap-4";

function Flags({ flags }: { flags: string[] }) {
  if (!flags.length) return <span />;
  return (
    <span className="flex flex-col gap-1">
      {flags.map((f) => (
        <span key={f} className="flex items-start gap-1.5 text-[13px] font-medium text-ink">
          <AlertTriangle className="mt-px size-3.5 shrink-0 text-negative" strokeWidth={STROKE} aria-hidden /> {f}
        </span>
      ))}
    </span>
  );
}

function Cash({ row }: { row: ProgrammeRow }) {
  return (
    <span className="flex flex-col gap-0.5">
      <span className="text-[15px] font-semibold">{rands(row.cash)}</span>
      {row.cashNote && <span className={cn("text-[13px] font-medium", TONE_TEXT[row.cashNote.tone])}>{row.cashNote.text}</span>}
    </span>
  );
}

export default function ProgrammePage() {
  const { snapshot } = useBooks();
  const { all } = useAllBooks();
  // The last business opened stays mounted while the panel slides away.
  const [openId, setOpenId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const show = (id: string) => {
    setOpenId(id);
    setPanelOpen(true);
  };
  const rows = useMemo(
    () =>
      all
        ?.map((s) => {
          const health = healthOf(s);
          // Mentors see the summary the owner was sent (including its tip), never the nudge cards themselves.
          return { snapshot: s, health, row: programmeRow(health, s), panel: businessPanel(health, s), summary: summaryFor(s, health, nudgesFor(health, s)) };
        })
        .sort(byWorstFirst) ?? [],
    [all],
  );
  if (!snapshot || !all) return <Loading />;

  const header = (
    <header className="flex items-center gap-3 px-5 pt-[22px] lg:px-0 lg:pt-0">
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <h1 className="text-2xl font-semibold lg:text-[28px]">{PROGRAMME.name}</h1>
        <span className="text-[13px] text-ink-muted lg:text-sm">{all.length} businesses</span>
      </span>
      <DemoMenu className="lg:hidden" />
    </header>
  );

  if (snapshot.viewing !== "mentor") {
    return (
      <Screen header={header} banner={false}>
        <Panel className="flex flex-col items-center gap-4 px-5 py-8 text-center">
          <p className="max-w-sm text-[15px] text-ink-muted">The programme view is for mentors and funders. Switch to Mentor to see every business, read-only.</p>
          <ViewingAsControl className="w-56" />
        </Panel>
      </Screen>
    );
  }

  const open = rows.find((r) => r.row.id === openId) ?? null;
  return (
    <Screen header={header} banner={false}>
      <section aria-label="Businesses by status" className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-3">
        {KPIS.map(({ status, tone }) => (
          <Panel key={status} className="flex flex-col gap-1 rounded-2xl p-3.5 lg:p-4">
            <span className={cn("text-[13px] font-semibold", TONE_TEXT[tone])}>{status}</span>
            <span className="text-[28px] leading-none font-semibold tracking-[-0.02em]">{rows.filter((r) => r.row.status === status).length}</span>
          </Panel>
        ))}
      </section>

      {/* Desktop: one table, worst first. */}
      <Panel className="hidden flex-col py-1 lg:flex" aria-label="Businesses">
        <div className={cn(COLS, "px-4 py-2.5 text-xs font-medium text-ink-muted")}>
          <span>Business</span>
          <span>Status</span>
          <span>Rhythm</span>
          <span>Last full period</span>
          <span>Cash</span>
          <span>Watch</span>
          <span />
        </div>
        {rows.map(({ row }) => (
          <button key={row.id} type="button" onClick={() => show(row.id)} className={cn(COLS, "border-t border-divider px-4 py-3.5 text-left hover:bg-panel-strong")}>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate text-[15px] font-semibold">{row.name}</span>
              <span className="truncate text-[13px] text-ink-muted">{row.subtitle}</span>
            </span>
            <span className={cn("text-[15px] font-semibold", TONE_TEXT[row.statusTone])}>{row.statusText}</span>
            <span className="text-[15px]">{row.rhythm}</span>
            <span className="text-[15px]">{row.lastPeriod}</span>
            <Cash row={row} />
            <Flags flags={row.flags} />
            <ChevronRight className="size-5 text-ink-faint" strokeWidth={STROKE} aria-hidden />
          </button>
        ))}
      </Panel>

      {/* Phone and tablet: the same, as stacked cards. */}
      <section aria-label="Businesses" className="flex flex-col gap-2.5 lg:hidden">
        {rows.map(({ row }) => (
          <button key={row.id} type="button" onClick={() => show(row.id)} className="flex flex-col gap-3 rounded-[18px] bg-panel p-4 text-left hover:bg-panel-strong">
            <span className="flex items-start gap-2">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-base font-semibold">{row.name}</span>
                <span className="text-[13px] text-ink-muted">
                  {row.subtitle} · {row.rhythm}
                </span>
              </span>
              <ChevronRight className="mt-0.5 size-5 shrink-0 text-ink-faint" strokeWidth={STROKE} aria-hidden />
            </span>
            <span className={cn("text-[15px] font-semibold", TONE_TEXT[row.statusTone])}>{row.statusText}</span>
            <span className="grid grid-cols-2 gap-3 border-t border-divider pt-3">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-xs text-ink-muted">Last full period</span>
                <span className="text-sm font-medium">{row.lastPeriod}</span>
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-xs text-ink-muted">Cash</span>
                <Cash row={row} />
              </span>
            </span>
            <Flags flags={row.flags} />
          </button>
        ))}
      </section>

      <BusinessPanelSheet open={panelOpen && !!open} onOpenChange={setPanelOpen} snapshot={open?.snapshot ?? null} row={open?.row ?? null} panel={open?.panel ?? null} summary={open?.summary ?? null} />
    </Screen>
  );
}
