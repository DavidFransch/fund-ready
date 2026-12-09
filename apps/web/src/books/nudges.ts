import { addDays, formatRand, incomeStatement, lastDayOfMonth, positions, type IsoDate } from "@app/ledger";
import { formatDay, periodRange, weekStart } from "./dates";
import { whatsAppLink } from "./describe";
import type { RecordKeepingHealth } from "./health";
import { FLAGS, overdueInvoices, rands } from "./programme";
import type { BooksSnapshot } from "./store";

/**
 * Nudges: small, kind prompts that help an owner keep their books.
 *
 * Principles:
 * - One small action per nudge, one tap, opening the exact screen already filled in.
 * - At most one nudge highlighted a day (the highest priority), and at most 2 cards on Home.
 * - Follow each business's rhythm (daily, weekly, monthly). Closed days and grace periods never
 *   count against anyone.
 * - Warm, plain language. Never shame. Celebrate as often as you flag.
 * - Mentors see health, not the owner's nudges.
 */

/** Every threshold, in one place. First guesses, to tune in the pilot. */
export const NUDGES = {
  /** A daily business is nudged once this many finished trading days have nothing recorded. */
  daysMissingFrom: 2,
  /** Days since the last cash count before asking for another (only once they have counted before). */
  cashCountDays: 7,
  /** Days in which a cash sale makes this a business that takes cash. */
  takesCashDays: 30,
  /** Days since the last stock count before suggesting a quick one (health slips at 35). */
  stockCountDays: 28,
  /** How many best sellers to count, and over how many days. */
  topSellers: 3,
  topSellerDays: 30,
  /** A job whose latest materials are older than this may be finished. */
  jobMaterialsDays: 14,
  /** A daily business is celebrated when at least this share of the week's trading days is recorded. */
  celebrateDailyShare: 0.6,
  /** Cards on Home; the first is highlighted. */
  homeCards: 2,
} as const;

export type NudgeKind = "catch-up" | "days-missing" | "cash-count" | "first-cash-count" | "stock-count" | "overdue" | "job-to-bill" | "celebration";

export type NudgeAction = { label: string; href: string } | { label: string; whatsApp: string };

export interface Nudge {
  /** Stable, so a dismissal sticks until the situation changes. */
  id: string;
  kind: NudgeKind;
  title: string;
  /** One sentence. */
  detail: string;
  /** The same nudge as a short tip for the weekly summary, e.g. "count your 3 best sellers, it takes a minute". */
  tip?: string;
  action: NudgeAction | null;
  /** False: shown in the Nudges list only, never as a Home card. */
  home: boolean;
  /** Once dismissed, never shown again. */
  once?: boolean;
}

const weekday = (d: IsoDate) => new Date(`${d}T00:00:00Z`).getUTCDay();
const dayName = (d: IsoDate) => formatDay(d, { weekday: "long" });
const shortDay = (d: IsoDate) => formatDay(d, { day: "numeric", month: "short" });
const monthName = (d: IsoDate) => formatDay(d, { month: "long" });

/** Trading days from `from` to `to`, both included. */
function tradingDays(from: IsoDate, to: IsoDate, open: readonly number[]): IsoDate[] {
  const out: IsoDate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (open.includes(weekday(d))) out.push(d);
  return out;
}

/** The first trading day after `after`. */
function nextTradingDay(after: IsoDate, open: readonly number[]): IsoDate {
  let d = addDays(after, 1);
  for (let i = 0; i < 7 && !open.includes(weekday(d)); i++) d = addDays(d, 1);
  return d;
}

const sellOn = (date: IsoDate) => `/sell?date=${date}`;

function catchUp(h: RecordKeepingHealth, s: BooksSnapshot): Nudge | null {
  const { rhythm, tradingDays: open } = s.business;
  if (rhythm === "daily" || h.periodsBehind < 1 || !h.caughtUpTo) return null;
  const first = nextTradingDay(h.caughtUpTo, open);
  const n = h.periodsBehind;
  const action = { label: "Start catching up", href: sellOn(first) };
  const detail = `Your books are complete up to ${shortDay(h.caughtUpTo)}.`;
  if (rhythm === "weekly") {
    const title = n === 1 ? "Catch up last week's books: about 15 minutes." : `Catch up the last ${n} weeks: about 15 minutes a week.`;
    const tip = n === 1 ? "catch up last week's books, it takes about 15 minutes" : `start with the week of ${shortDay(weekStart(first))}, about 15 minutes a week`;
    return { id: `catch-up:${first}`, kind: "catch-up", title, detail, tip, action, home: true };
  }
  const due = periodRange("month", s.today, -1).from;
  const title = n === 1 ? `${monthName(due)}'s books are due: about 30 minutes.` : `${n} months of books are due: about 30 minutes each.`;
  const tip = n === 1 ? `catch up ${monthName(due)}'s books, it takes about 30 minutes` : `start with ${monthName(first)}, about 30 minutes a month`;
  return { id: `catch-up:${first}`, kind: "catch-up", title, detail, tip, action, home: true };
}

function daysMissing(h: RecordKeepingHealth, s: BooksSnapshot): Nudge | null {
  if (s.business.rhythm !== "daily" || h.periodsBehind < NUDGES.daysMissingFrom || !h.caughtUpTo) return null;
  const first = nextTradingDay(h.caughtUpTo, s.business.tradingDays);
  // A weekday name is only clear within the last week; further back, give the date too.
  const when = first >= addDays(s.today, -6) ? dayName(first) : `${dayName(first)} ${shortDay(first)}`;
  return {
    id: `missing:${first}`,
    kind: "days-missing",
    title: `Add ${when}'s sales?`,
    detail: `It takes 30 seconds. ${h.periodsBehind} trading days are waiting.`,
    tip: `add ${when}'s sales, it takes 30 seconds`,
    action: { label: `Add ${dayName(first)}'s sales`, href: sellOn(first) },
    home: true,
  };
}

function cashCount(s: BooksSnapshot): Nudge | null {
  if (s.business.rhythm !== "daily") return null;
  const since = addDays(s.today, -NUDGES.takesCashDays);
  const takesCash = s.commands.some((c) => c.kind === "sale" && c.paidWith === "cash" && c.date >= since);
  if (!takesCash) return null;
  const counts = s.commands.filter((c) => c.kind === "cash_count").map((c) => c.date);
  const action = { label: "Count cash", href: "/petty-cash?count=cash" };
  if (!counts.length) {
    return { id: "first-cash-count", kind: "first-cash-count", title: "Try your first cash count: it takes a minute.", detail: "Count the cash box and see if it matches your books.", tip: "try your first cash count, it takes a minute", action, home: false, once: true };
  }
  const last = counts.reduce((a, b) => (b > a ? b : a));
  if (last > addDays(s.today, -NUDGES.cashCountDays)) return null;
  const expected = positions(s.book.entries).cashBox;
  return { id: `cash-count:${last}`, kind: "cash-count", title: `Count today's cash: ${rands(expected)} expected.`, detail: `Your last count was on ${shortDay(last)}.`, tip: "count your cash, it takes a minute", action, home: true };
}

/** Stock items that sold most (by quantity) over the last 30 days, topped up with any stock items. */
export function topSellers(s: BooksSnapshot): string[] {
  const since = addDays(s.today, -NUDGES.topSellerDays);
  const stock = [...s.book.items.values()].filter((i) => i.kind === "stock").map((i) => i.id);
  const sold = new Map<string, number>();
  for (const c of s.commands) {
    if (c.kind !== "sale" || c.date < since) continue;
    for (const l of c.lines) if (l.itemId && stock.includes(l.itemId)) sold.set(l.itemId, (sold.get(l.itemId) ?? 0) + l.qty);
  }
  const ranked = [...sold].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id);
  return [...ranked, ...stock.filter((id) => !sold.has(id))].slice(0, NUDGES.topSellers);
}

function stockCount(h: RecordKeepingHealth, s: BooksSnapshot): Nudge | null {
  if (!h.holdsStock || h.daysSinceStockCount === null || h.daysSinceStockCount < NUDGES.stockCountDays) return null;
  const items = topSellers(s);
  return {
    id: `stock-count:${h.lastStockCountDate}`,
    kind: "stock-count",
    title: `Count your ${items.length} best sellers: 1 minute.`,
    detail: `Your last stock count was ${h.daysSinceStockCount} days ago.`,
    tip: `count your ${items.length} best sellers, it takes a minute`,
    action: { label: "Count stock", href: `/stock/count?items=${items.join(",")}` },
    home: true,
  };
}

/** Overdue as at the date the books are complete up to, so a monthly business isn't nagged about payments it simply hasn't entered yet. */
function overdue(h: RecordKeepingHealth, s: BooksSnapshot): Nudge | null {
  const late = overdueInvoices(s.commands, h.caughtUpTo, s.today);
  if (!late.length) return null;
  const byCustomer = new Map<string, typeof late>();
  for (const i of late) byCustomer.set(i.customer, [...(byCustomer.get(i.customer) ?? []), i]);
  const [customer, invoices] = [...byCustomer].sort((a, b) => b[1].reduce((t, i) => t + i.amount, 0) - a[1].reduce((t, i) => t + i.amount, 0))[0]!;
  const sorted = [...invoices].sort((a, b) => (a.date < b.date ? -1 : 1));
  const total = sorted.reduce((t, i) => t + i.amount, 0);
  const lines = sorted.map((i) => `${i.number} (${shortDay(i.date)}): ${formatRand(i.amount)}`);
  const text = [
    `Hello ${customer}, a friendly reminder from ${s.business.name}.`,
    `${sorted.length === 1 ? "This invoice is" : "These invoices are"} still open:`,
    ...lines,
    `Total: ${formatRand(total)}`,
    "If it's already paid, please ignore this. Thank you!",
  ].join("\n");
  return {
    id: `overdue:${customer}:${sorted[0]!.number}`,
    kind: "overdue",
    title: `${customer} owes ${rands(total)} from ${monthName(sorted[0]!.date)}. Send a friendly reminder?`,
    detail: `${sorted.length === 1 ? "1 invoice is" : `${sorted.length} invoices are`} more than ${FLAGS.overdueDays} days old.`,
    tip: `send ${customer} a friendly reminder about ${rands(total)}`,
    action: { label: "Send on WhatsApp", whatsApp: whatsAppLink("", text) },
    home: true,
  };
}

/** Jobs with only their deposit invoiced and no materials bought for a while: probably finished. */
function jobsToBill(s: BooksSnapshot): Nudge[] {
  if (s.business.tagKind !== "job") return [];
  const before = addDays(s.today, -NUDGES.jobMaterialsDays);
  const jobs = new Map<string, { invoices: number; customer?: string; deposit: number; materials: IsoDate | null }>();
  for (const c of s.commands) {
    if (!(c.kind === "sale" || c.kind === "expense") || !c.tag) continue;
    const j = jobs.get(c.tag) ?? { invoices: 0, deposit: 0, materials: null };
    if (c.kind === "sale") {
      j.invoices++;
      j.customer ??= c.customer;
      j.deposit += c.lines.reduce((t, l) => t + l.qty * l.unitPrice, 0);
    } else if (c.category === "job_materials" && (!j.materials || c.date > j.materials)) {
      j.materials = c.date;
    }
    jobs.set(c.tag, j);
  }
  return [...jobs]
    .filter(([, j]) => j.invoices === 1 && j.materials !== null && j.materials < before)
    .map(([tag, j]) => ({
      id: `bill:${tag}`,
      kind: "job-to-bill" as const,
      title: `${tag} may be ready to invoice the balance.`,
      detail: `Only the ${rands(j.deposit)} deposit is invoiced so far.`,
      tip: `invoice the balance for ${tag}`,
      action: { label: "Invoice the balance", href: `/invoice?${new URLSearchParams({ ...(j.customer ? { customer: j.customer } : {}), tag })}` },
      home: true,
    }));
}

function celebration(h: RecordKeepingHealth, s: BooksSnapshot): Nudge | null {
  const rhythm = s.business.rhythm;
  const open: readonly number[] = s.business.tradingDays;
  const dates = new Set(s.commands.filter((c) => c.kind !== "opening_balance").map((c) => c.date));
  if (rhythm === "daily") {
    let days = tradingDays(weekStart(s.today), addDays(s.today, -1), open);
    if (dates.has(s.today) && open.includes(weekday(s.today))) days.push(s.today);
    // Early on a Monday nothing has finished yet this week: celebrate last week instead.
    const lastWeek = !days.length;
    if (lastWeek) days = tradingDays(addDays(weekStart(s.today), -7), addDays(weekStart(s.today), -1), open);
    const recorded = days.filter((d) => dates.has(d)).length;
    if (!days.length || recorded / days.length < NUDGES.celebrateDailyShare) return null;
    return { id: `celebrate:week:${weekStart(s.today)}`, kind: "celebration", title: `${recorded} of ${days.length} trading ${days.length === 1 ? "day" : "days"} recorded ${lastWeek ? "last week" : "this week"}. Nice work.`, detail: "Keeping up a little every day makes month end easy.", action: null, home: true };
  }
  if (rhythm === "weekly") {
    let weeks = 0;
    for (let offset = -1; offset > -60; offset--) {
      const p = periodRange("week", s.today, offset);
      if (!tradingDays(p.from, p.to, open).some((d) => dates.has(d))) {
        // Last week may still be within its grace days; start counting from the week before.
        if (offset === -1 && weeks === 0) continue;
        break;
      }
      weeks++;
    }
    if (!weeks) return null;
    return { id: `celebrate:weeks:${weekStart(s.today)}`, kind: "celebration", title: `Caught up ${weeks} ${weeks === 1 ? "week" : "weeks in a row"}.`, detail: "Your weekly catch-up is working.", action: null, home: true };
  }
  return monthCelebration(h, s);
}

/** The latest month that is fully entered, with its profit. */
function monthCelebration(h: RecordKeepingHealth, s: BooksSnapshot): Nudge | null {
  if (!h.caughtUpTo) return null;
  for (const offset of [-1, -2]) {
    const p = periodRange("month", s.today, offset);
    const last = tradingDays(p.from, lastDayOfMonth(p.from.slice(0, 7)), s.business.tradingDays).at(-1);
    if (!last || h.caughtUpTo < last) continue;
    const pl = incomeStatement(s.book.entries, { from: p.from, to: p.to });
    if (pl.totalRevenue === 0) return null;
    const detail = pl.netProfit > 0 ? `You made ${rands(pl.netProfit)} profit.` : `Sales were ${rands(pl.totalRevenue)}. The books show exactly where the money went.`;
    return { id: `celebrate:month:${p.from}`, kind: "celebration", title: `${monthName(p.from)}'s books are complete.`, detail, action: null, home: true };
  }
  return null;
}

/** Every nudge for this business on `today`, most important first. */
export function nudgesFor(h: RecordKeepingHealth, snapshot: BooksSnapshot, today: IsoDate = snapshot.today): Nudge[] {
  const s = { ...snapshot, today };
  const cash = cashCount(s);
  const flagged = [catchUp(h, s), daysMissing(h, s), cash?.kind === "cash-count" ? cash : null, stockCount(h, s), overdue(h, s), ...jobsToBill(s)].filter((n): n is Nudge => n !== null);
  const happy = flagged.length ? null : celebration(h, s);
  return [...flagged, ...(happy ? [happy] : []), ...(cash?.kind === "first-cash-count" ? [cash] : [])];
}

/** Dismissed nudges, by id: the day "Not now" was tapped. */
export type Dismissals = Record<string, IsoDate>;

/** "Not now" hides a nudge for the rest of that day; a one-off nudge stays hidden. */
export function visibleNudges(nudges: readonly Nudge[], dismissed: Dismissals, today: IsoDate): Nudge[] {
  return nudges.filter((n) => {
    const on = dismissed[n.id];
    return !on || (!n.once && on < today);
  });
}

/** Up to two Home cards; the first is the one highlighted today. */
export function homeNudges(visible: readonly Nudge[]): Nudge[] {
  return visible.filter((n) => n.home).slice(0, NUDGES.homeCards);
}
