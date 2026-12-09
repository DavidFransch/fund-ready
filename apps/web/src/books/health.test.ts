import { Book, incomeStatement, rand, type Command, type Item } from "@app/ledger";
import { describe, expect, it } from "vitest";
import { EVERY_DAY, MON_TO_FRI, MON_TO_SAT, type BusinessProfile, type Weekday } from "./businesses";
import { HEALTH, largestCustomerShare, periodsBehind, recordKeepingHealth } from "./health";

const TUE_TO_SAT: Weekday[] = [2, 3, 4, 5, 6];
const SOAP: Item = { id: "soap", name: "Soap", kind: "stock", unit: "bars", salePrice: rand(20) };

/**
 * A tiny business: opening balance on `start`, then one cash sale on every trading day up to the
 * last date in `sales` (so it kept its books until then). `exact` puts sales on those dates only.
 */
function business(opts: { rhythm: BusinessProfile["rhythm"]; tradingDays: readonly Weekday[]; start: string; sales: string[]; exact?: boolean; stock?: boolean; counts?: string[]; cashCounts?: string[]; noSales?: string[]; today: string; recordedLate?: string[] }) {
  const items = opts.stock ? [SOAP] : [];
  const book = new Book(items);
  const commands: Command[] = [];
  const recordedAt = new Map<string, string>();
  const run = (c: Command, at = c.date) => {
    book.execute(c);
    commands.push(c);
    recordedAt.set(c.id, `${at}T09:00`);
  };
  run({ kind: "opening_balance", id: "open", date: opts.start, cashBox: rand(500), bank: rand(5000), stock: opts.stock ? [{ itemId: "soap", qty: 200, cost: rand(2000) }] : [] });
  const last = opts.sales.reduce<string | null>((m, d) => (m === null || d > m ? d : m), null);
  const days = opts.exact || !last ? opts.sales : tradingDaysFrom(opts.start, last, opts.tradingDays);
  days.forEach((d, i) =>
    run({ kind: "sale", id: `s${i}`, date: d, paidWith: "cash", lines: [opts.stock ? { itemId: "soap", description: "Soap", qty: 1, unitPrice: rand(20) } : { description: "Service", qty: 1, unitPrice: rand(200) }] }, opts.recordedLate?.includes(d) ? opts.today : d),
  );
  (opts.counts ?? []).forEach((d, i) => run({ kind: "stock_count", id: `k${i}`, date: d, counts: [{ itemId: "soap", counted: book.level("soap").qty }] }));
  (opts.cashCounts ?? []).forEach((d, i) => run({ kind: "cash_count", id: `cc${i}`, date: d, expected: rand(500), counted: rand(480) }));
  const noSales = new Map((opts.noSales ?? []).map((d) => [d, `${opts.today}T09:00`]));
  return { profile: { rhythm: opts.rhythm, tradingDays: opts.tradingDays }, commands, entries: book.entries, recordedAt, items, today: opts.today, noSales };
}

function tradingDaysFrom(from: string, to: string, open: readonly number[]): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDaysTo(d, 1)) if (open.includes(new Date(`${d}T00:00:00Z`).getUTCDay())) out.push(d);
  return out;
}

const health = (opts: Parameters<typeof business>[0]) => recordKeepingHealth(business(opts));

describe("daily rhythm", () => {
  // 2026-12-09 is a Wednesday.
  it("is up to date with an entry yesterday, slipping from 3 missed trading days, stopped after 8", () => {
    const base = { rhythm: "daily" as const, tradingDays: MON_TO_SAT, start: "2026-10-01", today: "2026-12-09" };
    expect(health({ ...base, sales: ["2026-12-08"] })).toMatchObject({ status: "Up to date", periodsBehind: 0, caughtUpTo: "2026-12-08" });
    expect(health({ ...base, sales: ["2026-12-05"] })).toMatchObject({ status: "Up to date", periodsBehind: 2 }); // Mon, Tue (Sunday closed)
    expect(health({ ...base, sales: ["2026-12-04"] })).toMatchObject({ status: "Slipping", periodsBehind: 3 });
    expect(health({ ...base, sales: ["2026-11-28"] })).toMatchObject({ status: "Slipping", periodsBehind: 8 });
    expect(health({ ...base, sales: ["2026-11-27"] })).toMatchObject({ status: "Stopped", periodsBehind: 9 });
  });

  it("never counts closed days against the business", () => {
    // Closed Sunday and Monday: last sale Saturday, checked on Tuesday, is no trading days missed.
    expect(health({ rhythm: "daily", tradingDays: TUE_TO_SAT, start: "2026-10-01", sales: ["2026-12-05"], today: "2026-12-08" })).toMatchObject({ status: "Up to date", periodsBehind: 0 });
    // The same gap for a shop open every day is two missed days.
    expect(health({ rhythm: "daily", tradingDays: EVERY_DAY, start: "2026-10-01", sales: ["2026-12-05"], today: "2026-12-08" }).periodsBehind).toBe(2);
    // A week-long closed stretch (open Tue–Sat only) still counts only Tue–Sat.
    expect(health({ rhythm: "daily", tradingDays: TUE_TO_SAT, start: "2026-10-01", sales: ["2026-12-01"], today: "2026-12-09" })).toMatchObject({ periodsBehind: 5, status: "Slipping" });
  });
});

describe("caught up, not fooled by one entry", () => {
  const base = { rhythm: "daily" as const, tradingDays: MON_TO_SAT, start: "2026-10-01", today: "2026-12-09" };

  it("a cash count alone doesn't make a business up to date", () => {
    expect(health({ ...base, sales: ["2026-11-28"], cashCounts: ["2026-12-09"] })).toMatchObject({ status: "Slipping", caughtUpTo: "2026-11-28", periodsBehind: 8 });
  });

  it("a daily business with a gap stays behind until the gap is filled or marked No sales", () => {
    // Sales every day except Wednesday 2 Dec, then right up to yesterday.
    const sales = tradingDaysFrom("2026-10-01", "2026-12-08", MON_TO_SAT).filter((d) => d !== "2026-12-02");
    expect(health({ ...base, sales, exact: true })).toMatchObject({ status: "Slipping", caughtUpTo: "2026-12-01", periodsBehind: 6 });
    expect(health({ ...base, sales, exact: true, noSales: ["2026-12-02"] })).toMatchObject({ status: "Up to date", caughtUpTo: "2026-12-08", periodsBehind: 0 });
    expect(health({ ...base, sales: [...sales, "2026-12-02"], exact: true })).toMatchObject({ status: "Up to date", caughtUpTo: "2026-12-08" });
  });

  it("a No sales mark today counts as today recorded", () => {
    expect(health({ ...base, sales: ["2026-12-08"], noSales: ["2026-12-09"] })).toMatchObject({ caughtUpTo: "2026-12-09", lastEntryRecordedAt: "2026-12-09T09:00" });
  });

  it("only looks back 30 trading days", () => {
    // A missing day long ago doesn't hold the business back for ever.
    const sales = tradingDaysFrom("2026-10-01", "2026-12-08", MON_TO_SAT).filter((d) => d !== "2026-10-05");
    expect(health({ ...base, sales, exact: true })).toMatchObject({ status: "Up to date", caughtUpTo: "2026-12-08" });
  });
});

describe("weekly rhythm", () => {
  const base = { rhythm: "weekly" as const, tradingDays: MON_TO_FRI, start: "2026-10-01" };

  it("is still up to date with nothing recorded for 5 days, when last week was caught up", () => {
    // Last week (Mon 30 Nov – Fri 4 Dec) is complete; nothing since. Checked on Thursday 10 Dec.
    expect(health({ ...base, sales: ["2026-12-04"], today: "2026-12-10" })).toMatchObject({ status: "Up to date", periodsBehind: 0 });
  });

  it("gives until Wednesday to catch up last week, then counts it as missed", () => {
    const sales = ["2026-11-27"]; // the week before last is complete, last week (30 Nov – 4 Dec) is not
    for (const today of ["2026-12-07", "2026-12-08", "2026-12-09"]) expect(health({ ...base, sales, today })).toMatchObject({ status: "Up to date", periodsBehind: 0 });
    expect(health({ ...base, sales, today: "2026-12-10" })).toMatchObject({ status: "Slipping", periodsBehind: 1 });
  });

  it("counts a week with at least one trading entry as recorded", () => {
    expect(health({ ...base, sales: ["2026-12-02"], today: "2026-12-10" })).toMatchObject({ status: "Up to date", periodsBehind: 0, caughtUpTo: "2026-12-02" });
  });

  it("doesn't count a week with only a cash count", () => {
    expect(health({ ...base, sales: ["2026-11-27"], cashCounts: ["2026-12-02"], today: "2026-12-10" })).toMatchObject({ status: "Slipping", periodsBehind: 1, caughtUpTo: "2026-11-27" });
  });

  it("is stopped from 3 missed weeks", () => {
    expect(health({ ...base, sales: ["2026-11-13"], today: "2026-12-10" })).toMatchObject({ status: "Stopped", periodsBehind: 3 });
    expect(health({ ...base, sales: ["2026-11-20"], today: "2026-12-10" })).toMatchObject({ status: "Slipping", periodsBehind: 2 });
  });
});

describe("monthly rhythm", () => {
  const base = { rhythm: "monthly" as const, tradingDays: MON_TO_SAT, start: "2026-08-01" };

  it("gives until the 7th to catch up last month, then counts it as missed", () => {
    const sales = ["2026-10-31"]; // October complete, November not entered
    expect(health({ ...base, sales, today: "2026-12-01" })).toMatchObject({ status: "Up to date", periodsBehind: 0 });
    expect(health({ ...base, sales, today: "2026-12-07" })).toMatchObject({ status: "Up to date", periodsBehind: 0 });
    expect(health({ ...base, sales, today: "2026-12-08" })).toMatchObject({ status: "Slipping", periodsBehind: 1 });
  });

  it("covers a month whose last trading day has an entry (a closed Sunday at month end doesn't matter)", () => {
    // 31 Jan 2027 is a Sunday; Saturday 30 Jan is the last trading day.
    expect(periodsBehind("monthly", "2027-01-30", "2027-02-20", MON_TO_SAT)).toBe(0);
    expect(periodsBehind("monthly", "2027-01-29", "2027-02-20", MON_TO_SAT)).toBe(1);
  });

  it("is stopped from 3 missed months", () => {
    expect(health({ ...base, sales: ["2026-08-31"], today: "2026-12-08" })).toMatchObject({ status: "Stopped", periodsBehind: 3 });
  });

  it("reports the last full month, so a monthly business isn't shown as R0 this month", () => {
    const input = business({ ...base, start: "2026-11-01", sales: ["2026-11-03", "2026-11-20"], exact: true, today: "2026-12-04" });
    const h = recordKeepingHealth(input);
    const pl = incomeStatement(input.entries, { from: "2026-11-01", to: "2026-11-30" });
    expect(h.lastCompletePeriod).toEqual({ kind: "month", from: "2026-11-01", to: "2026-11-30", sales: pl.totalRevenue, profit: pl.netProfit });
    expect(h.lastCompletePeriod.sales).toBe(rand(400));
  });
});

describe("stock counts", () => {
  const base = { rhythm: "daily" as const, tradingDays: MON_TO_SAT, start: "2026-10-01", sales: ["2026-12-08"], today: "2026-12-09", stock: true };

  it("allows 35 days since the last count, and marks the business slipping after that", () => {
    expect(health({ ...base, counts: ["2026-11-04"] })).toMatchObject({ status: "Up to date", lastStockCountDate: "2026-11-04", daysSinceStockCount: 35 });
    expect(health({ ...base, counts: ["2026-11-03"] })).toMatchObject({ status: "Slipping", daysSinceStockCount: 36 });
  });

  it("treats the opening stock as the first count", () => {
    expect(health({ ...base, start: "2026-11-20" })).toMatchObject({ status: "Up to date", lastStockCountDate: "2026-11-20" });
  });

  it("never marks down a business that holds no stock", () => {
    const h = health({ ...base, stock: false });
    expect(h).toMatchObject({ status: "Up to date", holdsStock: false, lastStockCountDate: null, daysSinceStockCount: null });
  });
});

describe("other figures", () => {
  it("shows New instead of the other statuses for the first two weeks", () => {
    const base = { rhythm: "daily" as const, tradingDays: MON_TO_SAT, sales: [], today: "2026-12-09" };
    expect(health({ ...base, start: addDaysTo("2026-12-09", -(HEALTH.newBusinessDays - 1)) }).status).toBe("New");
    expect(health({ ...base, start: addDaysTo("2026-12-09", -HEALTH.newBusinessDays) }).status).toBe("Stopped");
  });

  it("measures back-dated entries and the last time anything was recorded", () => {
    const h = health({ rhythm: "daily", tradingDays: MON_TO_SAT, start: "2026-10-01", sales: ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"], recordedLate: ["2026-12-03", "2026-12-04"], today: "2026-12-05" });
    expect(h.backdatedShareThisMonth).toBe(0.5);
    expect(h.lastEntryRecordedAt).toBe("2026-12-05T09:00");
  });

  it("finds the largest customer's share of sales", () => {
    const sale = (id: string, customer: string | undefined, amount: number): Command => ({ kind: "sale", id, date: "2026-12-01", paidWith: "credit", ...(customer ? { customer } : {}), lines: [{ description: "x", qty: 1, unitPrice: amount }] });
    const commands = [sale("a", "Big Retail", 600), sale("b", " big retail ", 0), sale("c", "Small shop", 100), sale("d", undefined, 300)];
    expect(largestCustomerShare(commands, "2026-11-01", "2026-12-31")).toEqual({ name: "Big Retail", share: 0.6 });
    expect(largestCustomerShare([sale("d", undefined, 300)], "2026-11-01", "2026-12-31")).toBeNull();
  });

  it("works out months of cash left from the last 3 months' net outflow, and none while cash comes in", () => {
    const input = business({ rhythm: "daily", tradingDays: MON_TO_SAT, start: "2026-08-01", sales: ["2026-11-01"], today: "2026-12-09" });
    expect(recordKeepingHealth(input).monthsOfCashLeft).toBeNull();
    const book = new Book([]);
    book.execute({ kind: "opening_balance", id: "o", date: "2026-08-01", cashBox: 0, bank: rand(9000), stock: [] });
    book.execute({ kind: "expense", id: "r", date: "2026-11-01", amount: rand(3000), category: "rent", paidFrom: "bank" });
    const h = recordKeepingHealth({ profile: { rhythm: "monthly", tradingDays: MON_TO_SAT }, commands: [], entries: book.entries, recordedAt: new Map(), items: [], today: "2026-12-09" });
    // R6 000 left, R3 000 out over 3 months = R1 000 a month.
    expect(h.monthsOfCashLeft).toBeCloseTo(6);
  });
});

function addDaysTo(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
