import { Book, positions, rand, type Command } from "@app/ledger";
import { describe, expect, it } from "vitest";
import { DEMO_BUSINESSES, EVERY_DAY, MON_TO_FRI, MON_TO_SAT, PROGRAMME, type BusinessProfile, type DemoBusiness, type Weekday } from "./businesses";
import { healthOf } from "./health";
import { homeNudges, NUDGES, nudgesFor, visibleNudges, type Nudge } from "./nudges";
import { seeder, type CommandInput } from "./seeds/kit";
import { buildBusiness } from "./store";

const demo = (id: string) => DEMO_BUSINESSES.find((b) => b.profile.id === id)!;
const nudges = (b: DemoBusiness, today: string) => {
  const s = buildBusiness(b, today, undefined, 1, today);
  return nudgesFor(healthOf(s), s, today);
};
const kinds = (n: Nudge[]) => n.map((x) => x.kind);
const href = (n: Nudge) => (n.action && "href" in n.action ? n.action.href : null);

/** A small made-up business: an opening balance, then the given commands (dates relative to nothing). */
function custom(rhythm: BusinessProfile["rhythm"], tradingDays: readonly Weekday[], commands: CommandInput[]): DemoBusiness {
  const profile: BusinessProfile = { id: "test", name: "Test Shop", owner: "Sam", area: "Test", type: "services", rhythm, tradingDays, programme: PROGRAMME, tagKind: null };
  return {
    profile,
    items: [],
    generate: () => {
      const { add, result } = seeder("test", "x", []);
      // The books start the day before the first entry, so there are no empty weeks or months before it.
      const first = commands.reduce((m, c) => (c.date < m ? c.date : m), "2026-11-02");
      add({ kind: "opening_balance", date: first, cashBox: rand(500), bank: rand(5000), stock: [] });
      commands.forEach((c) => add(c));
      return result("2026-08-01", "2026-12-31");
    },
  };
}
const sale = (date: string, paidWith: "cash" | "card" = "card"): CommandInput => ({ kind: "sale", date, paidWith, lines: [{ description: "Service", qty: 1, unitPrice: rand(100) }] });
/** One sale on every listed trading day from `from` to `to`. */
function salesEvery(from: string, to: string, days: readonly number[]): CommandInput[] {
  const out: CommandInput[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    if (days.includes(d.getUTCDay())) out.push(sale(d.toISOString().slice(0, 10)));
  }
  return out;
}

describe("the four sample businesses (9 Dec 2026)", () => {
  const today = "2026-12-09";

  it("Mama Tee: a celebration on Home, with the first cash count in the list only", () => {
    const n = nudges(demo("mama-tee"), today);
    expect(kinds(homeNudges(n))).toEqual(["celebration"]);
    expect(n[0]).toMatchObject({ title: "2 of 2 trading days recorded this week. Nice work.", action: null });
    expect(n.find((x) => x.kind === "first-cash-count")).toMatchObject({ home: false, once: true, title: "Try your first cash count: it takes a minute." });
  });

  it("Mama Tee: a stock count of her 3 best sellers when it is due", () => {
    const n = nudges(demo("mama-tee"), "2026-12-27"); // last counted 28 Nov
    expect(kinds(homeNudges(n))).toEqual(["stock-count"]);
    expect(n[0]!.title).toBe("Count your 3 best sellers: 1 minute.");
    expect(href(n[0]!)).toMatch(/^\/stock\/count\?items=[a-z]+,[a-z]+,[a-z]+$/);
  });

  it("Sizwe Steel: catch-up due, then the jobs ready to bill", () => {
    const n = nudges(demo("steel"), today);
    expect(kinds(n)).toEqual(["catch-up", "job-to-bill", "job-to-bill"]);
    expect(n[0]).toMatchObject({ title: "Catch up the last 3 weeks: about 15 minutes a week.", detail: "Your books are complete up to 6 Nov." });
    expect(href(n[0]!)).toBe("/sell?date=2026-11-09");
    expect(n[1]!.title).toMatch(/^Job \d{3} – Conveyor line installation may be ready to invoice the balance\.$/);
    const invoice = new URLSearchParams(href(n[1]!)!.split("?")[1]);
    expect(invoice.get("tag")).toMatch(/^Job \d{3} – Conveyor line installation$/);
    expect(invoice.get("customer")).toBeTruthy();
    expect(kinds(homeNudges(n))).toEqual(["catch-up", "job-to-bill"]);
  });

  it("Ayana Naturals: days missing, then a cash count with the expected amount", () => {
    const n = nudges(demo("naturals"), today);
    expect(kinds(n)).toEqual(["days-missing", "cash-count"]);
    expect(n[0]).toMatchObject({ title: "Add Monday 30 Nov's sales?", detail: "It takes 30 seconds. 8 trading days are waiting." });
    expect(href(n[0]!)).toBe("/sell?date=2026-11-30");
    expect(n[1]!.title).toMatch(/^Count today's cash: R[\d ]+ expected\.$/);
    expect(href(n[1]!)).toBe("/petty-cash?count=cash");
  });

  it("Lindiwe's farm: November's books are complete, so a celebration (nothing was overdue by 30 Nov)", () => {
    const n = nudges(demo("farm"), today);
    expect(n).toEqual([expect.objectContaining({ kind: "celebration", title: "November's books are complete.", action: null })]);
    expect(n[0]!.detail).toMatch(/^You made R[\d ]+ profit\.$/);
  });

  it("Lindiwe's farm: a friendly WhatsApp reminder when an invoice in its recorded months is overdue", () => {
    const farm = withUnpaidOctoberInvoice();
    const n = nudges(farm, today);
    expect(kinds(n)).toEqual(["overdue"]);
    expect(n[0]!.title).toMatch(/^FreshWay Stores owes R[\d ]+ from October\. Send a friendly reminder\?$/);
    const link = n[0]!.action && "whatsApp" in n[0]!.action ? n[0]!.action.whatsApp : "";
    const text = decodeURIComponent(link.replace("https://wa.me/?text=", ""));
    expect(text).toMatch(/^Hello FreshWay Stores, a friendly reminder from Lindiwe's Fresh Produce\./);
    expect(text).toMatch(/INV-\d{4} \(\d+ Oct\): R[\d ]+\.\d\d/);
    expect(text).toMatch(/Total: R[\d ]+\.\d\d/);
  });

  it("Lindiwe's farm: invoices waiting for payments not entered yet are not overdue", () => {
    // Late November invoices are more than 30 days old by mid-January, but the farm is only
    // complete up to 31 December: their payments may be in January's unentered statement.
    const n = nudges(demo("farm"), "2027-01-05");
    expect(kinds(n)).not.toContain("overdue");
  });
});

/** The farm, with FreshWay's payment for one early-October invoice taken out. */
function withUnpaidOctoberInvoice(): DemoBusiness {
  const farm = demo("farm");
  return {
    ...farm,
    generate: (t) => {
      const g = farm.generate(t);
      const invoice = g.commands.find((c) => c.kind === "sale" && c.paidWith === "credit" && c.date.startsWith("2026-10-0"));
      const drop = g.commands.find((c) => c.kind === "payment_received" && invoice?.kind === "sale" && c.invoiceNumber === invoice.invoiceNumber)!;
      const book = new Book([]);
      const commands = g.commands.filter((c) => c !== drop);
      commands.forEach((c) => book.execute(c));
      return { ...g, book, commands };
    },
  };
}

describe("a count that matches still counts", () => {
  /** A business's snapshot on `today`, with extra commands the owner just recorded. */
  function after(id: string, today: string, extra: (s: ReturnType<typeof buildBusiness>) => Command[]) {
    const s = buildBusiness(demo(id), today, undefined, 1, today);
    const cmds = extra(s);
    const results = cmds.map((c) => s.book.execute(c));
    const next = { ...s, commands: [...s.commands, ...cmds] };
    return { s: next, results, health: healthOf(next), nudges: nudgesFor(healthOf(next), next, today) };
  }

  it("a cash count that matches is recorded with no journal entry and clears the cash nudge", () => {
    const today = "2026-12-09";
    const { results, nudges: n, s } = after("naturals", today, (s) => [{ kind: "cash_count", id: "cc", date: today, expected: positions(s.book.entries).cashBox, counted: positions(s.book.entries).cashBox }]);
    expect(results[0]!.entry).toBeNull();
    expect(s.commands.at(-1)).toMatchObject({ kind: "cash_count", date: today });
    expect(kinds(n)).not.toContain("cash-count");
    // A count is a check, not a trading entry: Ayana is still behind on her sales.
    expect(kinds(n)).toContain("days-missing");
  });

  it("a first cash count that matches clears the first-count nudge for good", () => {
    const today = "2026-12-09";
    const { nudges: n } = after("mama-tee", today, (s) => [{ kind: "cash_count", id: "cc", date: today, expected: positions(s.book.entries).cashBox, counted: positions(s.book.entries).cashBox }]);
    expect(kinds(n)).not.toContain("first-cash-count");
  });

  it("a stock count that matches updates the last count date and clears the stock nudge", () => {
    const today = "2026-12-27";
    const { results, health, nudges: n } = after("mama-tee", today, (s) => [{ kind: "stock_count", id: "sc", date: today, counts: [...s.book.levels.values()].slice(0, 3).map((l) => ({ itemId: l.itemId, counted: l.qty })) }]);
    expect(results[0]!.entry).toBeNull();
    expect(health.lastStockCountDate).toBe(today);
    expect(kinds(n)).not.toContain("stock-count");
  });
});

describe("dates, rhythms and grace days", () => {
  it("weekly: last week isn't due until Thursday", () => {
    // Recorded up to Fri 27 Nov; last week is 30 Nov – 6 Dec.
    const b = custom("weekly", MON_TO_FRI, salesEvery("2026-11-02", "2026-11-27", MON_TO_FRI));
    for (const today of ["2026-12-07", "2026-12-08", "2026-12-09"]) expect(kinds(nudges(b, today)), today).not.toContain("catch-up");
    const thursday = nudges(b, "2026-12-10");
    expect(thursday[0]).toMatchObject({ kind: "catch-up", title: "Catch up last week's books: about 15 minutes." });
    expect(href(thursday[0]!)).toBe("/sell?date=2026-11-30");
  });

  it("weekly: celebrates weeks caught up in a row", () => {
    const b = custom("weekly", MON_TO_FRI, salesEvery("2026-11-02", "2026-12-04", MON_TO_FRI));
    expect(nudges(b, "2026-12-09")[0]).toMatchObject({ kind: "celebration", title: "Caught up 5 weeks in a row." });
  });

  it("monthly: November isn't due until the 8th of December", () => {
    const b = custom("monthly", MON_TO_SAT, salesEvery("2026-09-01", "2026-10-31", MON_TO_SAT));
    expect(kinds(nudges(b, "2026-12-07"))).not.toContain("catch-up");
    expect(nudges(b, "2026-12-08")[0]).toMatchObject({ kind: "catch-up", title: "November's books are due: about 30 minutes." });
  });

  it("daily: one missing trading day is fine, two get a nudge", () => {
    const upTo = (to: string) => custom("daily", MON_TO_SAT, salesEvery("2026-11-02", to, MON_TO_SAT));
    expect(kinds(nudges(upTo("2026-12-07"), "2026-12-09"))).not.toContain("days-missing"); // Tue 8 missing
    const n = nudges(upTo("2026-12-05"), "2026-12-09"); // Mon 7 and Tue 8 missing
    expect(n[0]).toMatchObject({ kind: "days-missing", title: "Add Monday's sales?" });
    expect(href(n[0]!)).toBe("/sell?date=2026-12-07");
  });

  it("daily: closed days never count", () => {
    const tueToSat: Weekday[] = [2, 3, 4, 5, 6];
    // Last sale Saturday; checked on Tuesday. Sunday and Monday are closed.
    const b = custom("daily", tueToSat, salesEvery("2026-11-03", "2026-12-05", tueToSat));
    expect(kinds(nudges(b, "2026-12-08"))).toEqual(["celebration"]);
  });

  it("asks for a cash count only once they have counted before, 7 days later", () => {
    const counted = (on: string) => custom("daily", EVERY_DAY, [...salesEvery("2026-11-20", "2026-12-08", EVERY_DAY).map((c) => ({ ...c, paidWith: "cash" as const })), { kind: "cash_count", date: on, expected: rand(500), counted: rand(490) }]);
    expect(kinds(nudges(counted("2026-12-03"), "2026-12-09"))).not.toContain("cash-count");
    expect(kinds(nudges(counted("2026-12-02"), "2026-12-09"))).toContain("cash-count");
  });
});

describe("celebrations", () => {
  it("celebrates a daily business only when most of the week is recorded", () => {
    const b = (days: string[]) => custom("daily", MON_TO_SAT, [...salesEvery("2026-11-02", "2026-11-28", MON_TO_SAT), ...days.map((d) => sale(d))]);
    // Thursday 10 Dec: Mon–Wed have finished.
    expect(nudges(b(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-07", "2026-12-08", "2026-12-09"]), "2026-12-10")[0]).toMatchObject({ kind: "celebration", title: "3 of 3 trading days recorded this week. Nice work." });
    // A count today, after a gap, doesn't earn "1 of 4. Nice work".
    const gap = custom("daily", MON_TO_SAT, [...salesEvery("2026-11-02", "2026-12-05", MON_TO_SAT), { kind: "cash_count", date: "2026-12-10", expected: rand(500), counted: rand(490) }]);
    expect(kinds(nudges(gap, "2026-12-10"))).not.toContain("celebration");
  });
});

describe("Not now", () => {
  const n = nudges(demo("steel"), "2026-12-09");

  it("hides a nudge until the next day", () => {
    const dismissed = { [n[0]!.id]: "2026-12-09" };
    expect(visibleNudges(n, dismissed, "2026-12-09").map((x) => x.id)).not.toContain(n[0]!.id);
    expect(visibleNudges(n, dismissed, "2026-12-10").map((x) => x.id)).toContain(n[0]!.id);
  });

  it("keeps a one-off nudge hidden for good", () => {
    const m = nudges(demo("mama-tee"), "2026-12-09");
    const first = m.find((x) => x.once)!;
    expect(visibleNudges(m, { [first.id]: "2026-12-09" }, "2027-02-01")).not.toContainEqual(first);
  });

  it("shows at most 2 Home cards, Home ones only, highest priority first", () => {
    expect(homeNudges(n)).toHaveLength(NUDGES.homeCards);
    expect(homeNudges(visibleNudges(n, { [n[0]!.id]: "2026-12-09" }, "2026-12-09")).map((x) => x.id)).toEqual([n[1]!.id, n[2]!.id]);
  });

  it("gives the same ids on the same situation, so dismissals stick across reloads", () => {
    expect(nudges(demo("steel"), "2026-12-09").map((x) => x.id)).toEqual(n.map((x) => x.id));
  });
});
