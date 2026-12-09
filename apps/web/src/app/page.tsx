"use client";

import { addDays } from "@app/ledger";
import { ArrowDownLeft, ArrowUpRight, ChevronRight, MessageSquareText, ClipboardCheck, Landmark, Plus, ReceiptText, ShoppingBag, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { formatDay, periodRange } from "@/books/dates";
import { activity, home, salesBars } from "@/books/selectors";
import { useBooks } from "@/books/store";
import { ActivityList } from "@/components/app/activity";
import { DemoMenu } from "@/components/app/demo-menu";
import { Amount, Loading, Logo, NightCard, Panel, Screen, STROKE } from "@/components/app/screen";
import { NudgeCard, useNudges } from "@/components/app/nudges";
import { OwnerOnly, useMentorLanding } from "@/components/app/viewing";
import { Button } from "@/components/ui/button";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

const ACTIONS: { href: string; label: string; hint: string; icon: LucideIcon; primary?: boolean }[] = [
  { href: "/sell", label: "Sell", hint: "Record a sale", icon: Plus, primary: true },
  { href: "/pay", label: "Buy stock", hint: "Stock in, paid now or later", icon: ShoppingBag },
  { href: "/expense", label: "Expense", hint: "Rent, transport, packaging…", icon: ReceiptText },
  { href: "/stock/count", label: "Count", hint: "Check what is on the shelf", icon: ClipboardCheck },
];

/** "Customers owe you" / "You owe suppliers". Read-only, they are figures, not links to the payment screens. */
function OwedTile({ href, mentor, children }: { href: string; mentor: boolean; children: React.ReactNode }) {
  const className = "flex flex-col gap-1 rounded-2xl bg-panel p-3.5";
  if (mentor) return <div className={className}>{children}</div>;
  return (
    <Link href={href} className={cn(className, "hover:bg-panel-strong")}>
      {children}
    </Link>
  );
}

export default function HomePage() {
  const { snapshot, markNoSales } = useBooks();
  const leaving = useMentorLanding();
  const nudges = useNudges();
  const data = useMemo(() => {
    if (!snapshot) return null;
    // A rolling week, so Monday morning (and a freshly reset demo) is never an empty card.
    const lastWeek = { from: addDays(snapshot.today, -6), to: snapshot.today };
    const week = periodRange("week", snapshot.today);
    return { h: home(snapshot, lastWeek), today: activity(snapshot, { date: snapshot.today }), bars: salesBars(snapshot, "week", week.from, week.to) };
  }, [snapshot]);
  if (!snapshot || !data || leaving) return <Loading />;
  const { h, today, bars } = data;
  const maxBar = Math.max(1, ...bars.map((b) => b.sales));
  const weekSales = bars.reduce((s, b) => s + b.sales, 0);
  const dateLine = formatDay(snapshot.today, { weekday: "long", day: "numeric", month: "short" });
  const business = snapshot.business;
  const mentor = snapshot.viewing === "mentor";
  // A daily business can mark a trading day with no sales, so it still counts as recorded.
  const offerNoSales =
    !mentor &&
    business.rhythm === "daily" &&
    (business.tradingDays as readonly number[]).includes(new Date(`${snapshot.today}T00:00:00Z`).getUTCDay()) &&
    !snapshot.noSales.has(snapshot.today) &&
    !snapshot.commands.some((c) => c.kind === "sale" && c.date === snapshot.today);

  return (
    <Screen
      nav
      header={
        <header className="flex items-center gap-3 px-5 pt-[18px] lg:px-0 lg:pt-0">
          <span className="lg:hidden">
            <Logo />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-px">
            <span className="text-base font-semibold tracking-[-0.01em] lg:text-[28px] lg:tracking-[-0.02em]">{business.name}</span>
            <span className="text-[13px] text-ink-muted lg:text-sm">
              {business.area} · {dateLine}
            </span>
          </span>
          <DemoMenu className="lg:hidden" />
          <OwnerOnly>
          <div className="hidden items-center gap-2 lg:flex">
            <Button asChild size="touch" className="h-11">
              <Link href="/sell">
                <Plus className="size-[18px]" strokeWidth={STROKE} aria-hidden /> New sale
              </Link>
            </Button>
            <Button asChild size="touch" variant="outline" className="h-11">
              <Link href="/pay">
                <ShoppingBag className="size-[18px]" strokeWidth={STROKE} aria-hidden /> Buy stock
              </Link>
            </Button>
          </div>
          </OwnerOnly>
        </header>
      }
    >
      {!snapshot.saved && (
        <p role="status" className="rounded-[14px] bg-negative-tint px-3.5 py-3 text-sm text-[#8A2F10]">
          This browser is not saving. Changes last until you close the page.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start lg:gap-6">
      <div className="flex min-w-0 flex-col gap-4">
      <NightCard aria-label="Your money" className="mt-1 flex flex-col gap-4 lg:mt-0">
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-night-muted">Cash and bank</span>
          <Amount cents={h.cashBox + h.bank} className="text-[38px]" centsClassName="text-night-muted" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Link href="/petty-cash" className="flex flex-col gap-1 rounded-[14px] bg-night-raised p-3 hover:bg-night-line">
            <span className="flex items-center gap-1.5 text-xs text-night-muted">
              <Wallet className="size-3.5" strokeWidth={STROKE} aria-hidden /> Petty cash
            </span>
            <span className="text-base font-semibold">{money(h.cashBox)}</span>
          </Link>
          <div className="flex flex-col gap-1 rounded-[14px] bg-night-raised p-3">
            <span className="flex items-center gap-1.5 text-xs text-night-muted">
              <Landmark className="size-3.5" strokeWidth={STROKE} aria-hidden /> Bank
            </span>
            <span className="text-base font-semibold">{money(h.bank)}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-night-line pt-3.5 text-[13px]">
          <span className="text-night-muted">Last 7 days</span>
          <span className="flex items-center gap-1 font-semibold text-accent">
            <ArrowUpRight className="size-3.5" strokeWidth={2.25} aria-hidden /> {money(h.moneyIn)} in
          </span>
          <span className="flex items-center gap-1 font-semibold">
            <ArrowDownLeft className="size-3.5" strokeWidth={2.25} aria-hidden /> {money(h.moneyOut)} out
          </span>
        </div>
      </NightCard>

      {!mentor && (
      <nav aria-label="Quick actions" className="mt-1 grid grid-cols-4 gap-2 lg:hidden">
        {ACTIONS.map(({ href, label, icon: Icon, primary }) => (
          <Link key={href} href={href} className="group flex flex-col items-center gap-2 text-[13px] font-medium">
            <span
              className={cn(
                "flex size-14 items-center justify-center rounded-[18px] transition-colors",
                primary ? "bg-brand text-white group-hover:bg-brand-strong" : "bg-panel text-brand group-hover:bg-panel-strong",
              )}
            >
              <Icon className="size-6" strokeWidth={STROKE} aria-hidden />
            </span>
            {label}
          </Link>
        ))}
      </nav>
      )}

      <div className="mt-1 grid grid-cols-2 gap-2">
        <OwedTile href="/customers" mentor={mentor}>
          <span className="text-xs text-ink-muted">{mentor ? "Customers owe" : "Customers owe you"}</span>
          <span className="text-[17px] font-semibold">{money(h.owedToYou)}</span>
        </OwedTile>
        <OwedTile href="/suppliers" mentor={mentor}>
          <span className="text-xs text-ink-muted">{mentor ? "Owed to suppliers" : "You owe suppliers"}</span>
          <span className="text-[17px] font-semibold">{money(h.owedToSuppliers)}</span>
        </OwedTile>
      </div>

      {!mentor && nudges.home.length > 0 && (
        <section aria-label="For you" className="mt-1.5 flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between px-1">
            <h2 className="text-[15px] font-semibold">For you</h2>
            <Link href="/nudges" className="text-[13px] font-medium text-brand hover:text-brand-strong">
              See all ({nudges.visible.length})
            </Link>
          </div>
          {nudges.home.map((n, i) => (
            <NudgeCard key={n.id} nudge={n} highlighted={i === 0} onDismiss={() => nudges.dismiss(n.id)} />
          ))}
        </section>
      )}

      {!mentor && (
        <Link href="/summary" className="flex items-center gap-3 rounded-2xl bg-panel px-3.5 py-3 hover:bg-panel-strong">
          <MessageSquareText className="size-5 shrink-0 text-brand" strokeWidth={STROKE} aria-hidden />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-[15px] font-semibold">{business.rhythm === "monthly" ? "Monthly summary" : "Weekly summary"}</span>
            <span className="text-[13px] text-ink-muted">{business.rhythm === "monthly" ? "Last month in a few lines" : "Last week in a few lines"}</span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-ink-faint" strokeWidth={STROKE} aria-hidden />
        </Link>
      )}

      <section aria-label="Today" className="mt-1.5 flex flex-col gap-2.5">
        <div className="flex items-baseline justify-between px-1">
          <h2 className="text-[15px] font-semibold">Today</h2>
          <Link href="/accountant" className="text-[13px] font-medium text-brand hover:text-brand-strong">
            See all
          </Link>
        </div>
        {today.length ? (
          <ActivityList rows={today} />
        ) : (
          <Panel className="flex flex-col items-center gap-2 px-4 py-5 text-center text-[15px] text-ink-muted">
            {mentor ? "Nothing recorded today." : snapshot.noSales.has(snapshot.today) ? "Marked as a day with no sales." : "Nothing recorded yet today. Start with Sell or Buy stock."}
            {offerNoSales && (
              <button type="button" onClick={() => markNoSales(snapshot.today)} className="min-h-11 rounded-full px-4 text-[15px] font-semibold text-brand hover:bg-panel-strong">
                No sales today
              </button>
            )}
          </Panel>
        )}
      </section>
      </div>

      <div className="hidden min-w-0 flex-col gap-4 lg:flex">
        {!mentor && (
        <nav aria-label="Quick actions" className="grid grid-cols-2 gap-3">
          {ACTIONS.map(({ href, label, hint, icon: Icon, primary }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex min-h-[132px] flex-col justify-between gap-4 rounded-[20px] p-4 transition-colors",
                primary ? "bg-brand text-white hover:bg-brand-strong" : "bg-panel text-ink hover:bg-panel-strong",
              )}
            >
              <span className={cn("flex size-12 items-center justify-center rounded-[14px]", primary ? "bg-white/15" : "bg-page text-brand")}>
                <Icon className="size-6" strokeWidth={STROKE} aria-hidden />
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="text-base font-semibold">{label}</span>
                <span className={cn("text-[13px]", primary ? "text-white/80" : "text-ink-muted")}>{hint}</span>
              </span>
            </Link>
          ))}
        </nav>
        )}
        <Panel aria-label="This week's sales" className="flex flex-col gap-3 rounded-[20px] px-4 pt-4 pb-3">
          <div className="flex items-baseline justify-between">
            <span className="text-[13px] font-medium text-ink-muted">This week</span>
            <span className="text-[15px] font-semibold">{money(weekSales)} sales</span>
          </div>
          <div role="img" aria-label={`Sales this week: ${bars.map((b) => `${b.label} ${money(b.sales)}`).join(", ")}`} className="flex h-[110px] items-end gap-2">
            {bars.map((b) => (
              <div key={b.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
                <div className={cn("min-h-1 w-full max-w-7 rounded-md", b.current ? "bg-brand" : "bg-chart-muted")} style={{ height: `${Math.round((b.sales / maxBar) * 84)}px` }} />
                <span className="text-[11px] text-ink-muted">{b.label}</span>
              </div>
            ))}
          </div>
          <Link href="/reports" className="self-start text-[13px] font-medium text-brand hover:text-brand-strong">
            Open reports
          </Link>
        </Panel>
      </div>
      </div>
    </Screen>
  );
}
