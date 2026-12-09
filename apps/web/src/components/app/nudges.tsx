"use client";

import { CalendarClock, CalendarPlus, ClipboardCheck, Coins, FileText, MessageCircle, Sparkles, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { healthOf } from "@/books/health";
import { dismissNudge, readDismissals, useDismissalsVersion } from "@/books/nudge-dismissals";
import { homeNudges, nudgesFor, visibleNudges, type Nudge, type NudgeKind } from "@/books/nudges";
import { useBooks } from "@/books/store";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { STROKE } from "./screen";

/** The owner's nudges for the open business today, with "Not now" taken into account. Empty for mentors. */
export function useNudges() {
  const { snapshot } = useBooks();
  const version = useDismissalsVersion();
  const all = useMemo(() => (snapshot && snapshot.viewing === "owner" ? nudgesFor(healthOf(snapshot), snapshot) : []), [snapshot]);
  const visible = useMemo(
    () => (snapshot ? visibleNudges(all, readDismissals(snapshot.business.id), snapshot.today) : []),
    // `version` changes when a nudge is dismissed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, snapshot, version],
  );
  return {
    visible,
    home: homeNudges(visible),
    dismiss: (id: string) => snapshot && dismissNudge(snapshot.business.id, id, snapshot.today),
  };
}

const ICON: Record<NudgeKind, LucideIcon> = {
  "catch-up": CalendarClock,
  "days-missing": CalendarPlus,
  "cash-count": Coins,
  "first-cash-count": Coins,
  "stock-count": ClipboardCheck,
  overdue: MessageCircle,
  "job-to-bill": FileText,
  celebration: Sparkles,
};

/** One nudge: what, why, one action and "Not now". The day's top nudge is highlighted. */
export function NudgeCard({ nudge, highlighted = false, onDismiss }: { nudge: Nudge; highlighted?: boolean; onDismiss: () => void }) {
  const Icon = ICON[nudge.kind];
  const action = nudge.action;
  const actionClass = "h-11 rounded-full px-4 text-sm font-semibold";
  return (
    <section aria-label={nudge.title} className={cn("flex gap-3 rounded-[18px] p-3.5", highlighted ? "bg-brand-tint" : "bg-panel")}>
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", highlighted ? "bg-page text-brand" : "bg-page text-ink-muted")}>
        <Icon className="size-5" strokeWidth={STROKE} aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <div className="flex flex-col gap-0.5">
          <span className={cn("text-[15px] font-semibold", highlighted ? "text-brand-strong" : "text-ink")}>{nudge.title}</span>
          <span className={cn("text-[13px]", highlighted ? "text-brand-strong/80" : "text-ink-muted")}>{nudge.detail}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {action &&
            ("href" in action ? (
              <Button asChild size="touch" variant={highlighted ? "default" : "outline"} className={actionClass}>
                <Link href={action.href}>{action.label}</Link>
              </Button>
            ) : (
              <Button asChild size="touch" variant={highlighted ? "default" : "outline"} className={actionClass}>
                <a href={action.whatsApp} target="_blank" rel="noopener noreferrer">
                  {action.label}
                </a>
              </Button>
            ))}
          <button type="button" onClick={onDismiss} className="h-11 rounded-full px-3 text-sm font-medium text-ink-muted hover:text-ink">
            Not now
          </button>
        </div>
      </div>
    </section>
  );
}
