import { addDays, cashFlowSummary, incomeStatement, positions, times, type Command, type IsoDate, type Item, type JournalEntry } from "@app/ledger";
import type { BusinessProfile, Rhythm } from "./businesses";
import { periodRange, type PeriodKind } from "./dates";
import type { BooksSnapshot } from "./store";

/**
 * Record-keeping health, measured against each owner's own catch-up rhythm. Mentors tell us most
 * small businesses catch up weekly or monthly from bank statements, slips and voice notes, so a
 * weekly business that is up to date last week is "Up to date", not behind.
 *
 * Every threshold is a first guess, to tune with real businesses in the pilot.
 */
export const HEALTH = {
  /** Daily rhythm, in trading days with nothing recorded (closed days never count). */
  daily: { slippingFrom: 3, stoppedAbove: 8, lookbackTradingDays: 30 },
  /** Weekly rhythm, in whole weeks missed. A week is only missed once 3 days of the next week have passed (due by Wednesday). */
  weekly: { slippingFrom: 1, stoppedFrom: 3, graceDays: 3 },
  /** Monthly rhythm, in whole months missed. A month is only missed after the 7th of the next month. */
  monthly: { slippingFrom: 1, stoppedFrom: 3, graceDays: 7 },
  /** Days since the last stock count before it counts against the business. 35, not 30, so a monthly count on the 28th never lapses. */
  stockCountMaxDays: 35,
  /** Businesses whose books started fewer days ago than this show as "New" instead. */
  newBusinessDays: 14,
  /** Window for average monthly cash burn (about 3 months). */
  cashFlowDays: 90,
  /** Window for the largest customer's share of sales. */
  customerShareDays: 90,
} as const;

export type HealthStatus = "Up to date" | "Slipping" | "Stopped" | "New";

export interface CompletePeriod {
  kind: PeriodKind;
  from: IsoDate;
  to: IsoDate;
  sales: number;
  profit: number;
}

export interface RecordKeepingHealth {
  status: HealthStatus;
  rhythm: Rhythm;
  /** When the owner last recorded anything ("YYYY-MM-DDTHH:MM"), whatever date it was for. */
  lastEntryRecordedAt: string | null;
  /**
   * The latest date the books are complete up to. Only trading entries count (sales, expenses,
   * invoices, payments), never checks such as counts. Daily: the last trading day before the first
   * day with no sale (or "No sales" mark). Weekly or monthly: the last trading entry before the
   * first period with none.
   */
  caughtUpTo: IsoDate | null;
  /** Whole periods missed since then: trading days, weeks or months, by rhythm. */
  periodsBehind: number;
  holdsStock: boolean;
  /** Latest stock count (or the opening stock, if never counted). Null when the business holds no stock. */
  lastStockCountDate: IsoDate | null;
  daysSinceStockCount: number | null;
  /** Of what was recorded this month, the share entered later than the day it happened (0–1). */
  backdatedShareThisMonth: number | null;
  /** Last full month (or week, for a weekly business), so a monthly business isn't shown as R0 this month. */
  lastCompletePeriod: CompletePeriod;
  /** Cash box plus bank over the average monthly net outflow. Null when cash is coming in. */
  monthsOfCashLeft: number | null;
  largestCustomerShare: { name: string; share: number } | null;
}

export interface HealthInput {
  profile: Pick<BusinessProfile, "rhythm" | "tradingDays">;
  commands: readonly Command[];
  entries: readonly JournalEntry[];
  recordedAt: ReadonlyMap<string, string>;
  items: Iterable<Item>;
  today: IsoDate;
  /** Trading days the owner marked "No sales", with when they marked them ("YYYY-MM-DDTHH:MM"). */
  noSales?: ReadonlyMap<IsoDate, string>;
}

/** What counts as keeping the books: money in or out. Checks (counts) and moves between cash and bank don't. */
const TRADING = new Set<Command["kind"]>(["sale", "expense", "payment_received", "payment_made"]);
export const isTradingEntry = (c: Command) => TRADING.has(c.kind);

/**
 * Daily: the trading days in the last 30 (not before the books started) are checked oldest first;
 * the books are complete up to the last trading day before the first one with no sale or mark.
 */
function dailyCaughtUpTo(saleDays: ReadonlySet<IsoDate>, noSales: ReadonlyMap<IsoDate, string>, startedOn: IsoDate, today: IsoDate, open: readonly number[]): IsoDate {
  const recorded = (d: IsoDate) => saleDays.has(d) || noSales.has(d);
  const window: IsoDate[] = [];
  for (let d = addDays(today, -1); d >= startedOn && window.length < HEALTH.daily.lookbackTradingDays; d = addDays(d, -1)) {
    if (open.includes(weekday(d))) window.unshift(d);
  }
  const gap = window.findIndex((d) => !recorded(d));
  if (gap === 0) return addDays(window[0]!, -1);
  if (gap > 0) return window[gap - 1]!;
  if (recorded(today)) return today;
  return window.at(-1) ?? startedOn;
}

/**
 * Weekly or monthly: a finished period is recorded when it has at least one trading entry. The
 * books are complete up to the last trading entry before the first unrecorded period; that period
 * and every one after it count as missed once their grace days have passed.
 */
function periodHealth(rhythm: "weekly" | "monthly", tradingDates: readonly IsoDate[], startedOn: IsoDate, today: IsoDate, open: readonly number[]): { caughtUpTo: IsoDate; behind: number } {
  const kind = rhythm === "weekly" ? "week" : "month";
  const periods = [];
  for (let offset = -1; offset > -60; offset--) {
    const p = periodRange(kind, today, offset);
    if (p.to < startedOn) break;
    if (lastTradingDay(p.from < startedOn ? startedOn : p.from, p.to, open)) periods.unshift(p);
  }
  const first = periods.find((p) => !tradingDates.some((d) => d >= p.from && d <= p.to));
  const before = first ? tradingDates.filter((d) => d < first.from) : [...tradingDates];
  const latest = before.reduce<IsoDate | null>((max, d) => (max === null || d > max ? d : max), null);
  const { graceDays } = HEALTH[rhythm];
  const behind = first ? periods.filter((p) => p.from >= first.from && today > addDays(p.to, graceDays)).length : 0;
  return { caughtUpTo: latest ?? (first ? addDays(first.from, -1) : startedOn), behind };
}

const dayMs = 86_400_000;
/** Whole days from `from` to `to`. */
export const daysBetween = (from: IsoDate, to: IsoDate) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / dayMs);

const weekday = (d: IsoDate) => new Date(`${d}T00:00:00Z`).getUTCDay();

/** Trading days strictly after `after` and strictly before `before`. */
export function tradingDaysBetween(after: IsoDate, before: IsoDate, tradingDays: readonly number[]): number {
  let n = 0;
  for (let d = addDays(after, 1); d < before; d = addDays(d, 1)) if (tradingDays.includes(weekday(d))) n++;
  return n;
}

/** The last trading day on or before `to`, not earlier than `from`. */
function lastTradingDay(from: IsoDate, to: IsoDate, tradingDays: readonly number[]): IsoDate | null {
  for (let d = to; d >= from; d = addDays(d, -1)) if (tradingDays.includes(weekday(d))) return d;
  return null;
}

/**
 * Whole periods missed. A daily business counts finished trading days with nothing recorded.
 * A weekly or monthly business counts finished periods whose grace has passed and whose last
 * trading day isn't covered by the books yet.
 */
export function periodsBehind(rhythm: Rhythm, caughtUpTo: IsoDate, today: IsoDate, tradingDays: readonly number[]): number {
  if (rhythm === "daily") return tradingDaysBetween(caughtUpTo, today, tradingDays);
  const { graceDays } = HEALTH[rhythm];
  const kind = rhythm === "weekly" ? "week" : "month";
  let missed = 0;
  for (let offset = -1; ; offset--) {
    const p = periodRange(kind, today, offset);
    const last = lastTradingDay(p.from, p.to, tradingDays);
    if (!last || last <= caughtUpTo) {
      if (p.to < caughtUpTo) break;
      continue;
    }
    if (today > addDays(p.to, graceDays)) missed++;
  }
  return missed;
}

function statusFor(rhythm: Rhythm, behind: number): Exclude<HealthStatus, "New"> {
  if (rhythm === "daily") {
    const t = HEALTH.daily;
    return behind > t.stoppedAbove ? "Stopped" : behind >= t.slippingFrom ? "Slipping" : "Up to date";
  }
  const t = HEALTH[rhythm];
  return behind >= t.stoppedFrom ? "Stopped" : behind >= t.slippingFrom ? "Slipping" : "Up to date";
}

const saleTotal = (c: Extract<Command, { kind: "sale" }>) => c.lines.reduce((s, l) => s + times(l.unitPrice, l.qty), 0);

/** The biggest named customer's share of all sales in the window. */
export function largestCustomerShare(commands: readonly Command[], from: IsoDate, to: IsoDate): { name: string; share: number } | null {
  let total = 0;
  const byCustomer = new Map<string, { name: string; amount: number }>();
  for (const c of commands) {
    if (c.kind !== "sale" || c.date < from || c.date > to) continue;
    const amount = saleTotal(c);
    total += amount;
    const name = c.customer?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const row = byCustomer.get(key) ?? { name, amount: 0 };
    row.amount += amount;
    byCustomer.set(key, row);
  }
  const top = [...byCustomer.values()].sort((a, b) => b.amount - a.amount)[0];
  return top && total > 0 ? { name: top.name, share: top.amount / total } : null;
}

/** Cash box plus bank over the average monthly net outflow; null while more comes in than goes out. */
export function monthsOfCashLeft(entries: readonly JournalEntry[], today: IsoDate): number | null {
  // Opening balances aren't money coming in: they are what was already there.
  const trading = entries.filter((e) => e.source.type !== "opening_balance");
  const { leftOver } = cashFlowSummary(trading, { from: addDays(today, -HEALTH.cashFlowDays), to: today });
  if (leftOver >= 0) return null;
  const monthlyBurn = -leftOver / (HEALTH.cashFlowDays / 30);
  const { cashBox, bank } = positions(entries, today);
  return Math.max(0, cashBox + bank) / monthlyBurn;
}

export function recordKeepingHealth({ profile, commands, entries, recordedAt, items, today, noSales = new Map() }: HealthInput): RecordKeepingHealth {
  const { rhythm, tradingDays } = profile;
  const dated = commands.filter((c) => c.date <= today);
  const startedOn = dated.reduce<IsoDate | null>((min, c) => (min === null || c.date < min ? c.date : min), null);
  const trading = dated.filter(isTradingEntry);
  const byPeriod = startedOn && rhythm !== "daily" ? periodHealth(rhythm, trading.map((c) => c.date), startedOn, today, tradingDays) : null;
  const caughtUpTo = !startedOn
    ? null
    : rhythm === "daily"
      ? dailyCaughtUpTo(new Set(trading.filter((c) => c.kind === "sale").map((c) => c.date)), noSales, startedOn, today, tradingDays)
      : byPeriod!.caughtUpTo;

  const recorded = commands.flatMap((c) => (recordedAt.has(c.id) ? [{ c, at: recordedAt.get(c.id)! }] : []));
  const lastEntryRecordedAt = [...recorded.map((r) => r.at), ...noSales.values()].reduce<string | null>((max, at) => (max === null || at > max ? at : max), null);
  const thisMonth = today.slice(0, 7);
  const recordedThisMonth = recorded.filter((r) => r.at.slice(0, 7) === thisMonth);
  const backdatedShareThisMonth = recordedThisMonth.length ? recordedThisMonth.filter((r) => r.at.slice(0, 10) > r.c.date).length / recordedThisMonth.length : null;

  const holdsStock = [...items].some((i) => i.kind === "stock");
  const counts = dated.filter((c) => c.kind === "stock_count" || (c.kind === "opening_balance" && c.stock.length > 0));
  const lastStockCountDate = holdsStock ? counts.reduce<IsoDate | null>((max, c) => (max === null || c.date > max ? c.date : max), null) : null;
  const daysSinceStockCount = lastStockCountDate ? daysBetween(lastStockCountDate, today) : null;

  const behind = byPeriod ? byPeriod.behind : caughtUpTo ? periodsBehind(rhythm, caughtUpTo, today, tradingDays) : 0;
  const stockOverdue = holdsStock && (daysSinceStockCount === null || daysSinceStockCount > HEALTH.stockCountMaxDays);
  let status: HealthStatus = statusFor(rhythm, behind);
  if (status === "Up to date" && stockOverdue) status = "Slipping";
  if (!startedOn || daysBetween(startedOn, today) < HEALTH.newBusinessDays) status = "New";

  const period = periodRange(rhythm === "weekly" ? "week" : "month", today, -1);
  const pl = incomeStatement(entries, { from: period.from, to: period.to });

  return {
    status,
    rhythm,
    lastEntryRecordedAt,
    caughtUpTo,
    periodsBehind: behind,
    holdsStock,
    lastStockCountDate,
    daysSinceStockCount,
    backdatedShareThisMonth,
    lastCompletePeriod: { kind: period.kind, from: period.from, to: period.to, sales: pl.totalRevenue, profit: pl.netProfit },
    monthsOfCashLeft: monthsOfCashLeft(entries, today),
    largestCustomerShare: largestCustomerShare(dated, addDays(today, -HEALTH.customerShareDays), today),
  };
}

/** Health of one business in the demo store. */
export function healthOf(s: BooksSnapshot): RecordKeepingHealth {
  return recordKeepingHealth({ profile: s.business, commands: s.commands, entries: s.book.entries, recordedAt: s.recordedAt, items: s.book.items.values(), today: s.today, noSales: s.noSales });
}
