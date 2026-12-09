import { cashFlowSummary, incomeStatement } from "@app/ledger";
import { describe, expect, it } from "vitest";
import { DEMO_BUSINESSES } from "./businesses";
import { periodRange } from "./dates";
import { healthOf } from "./health";
import { nudgesFor } from "./nudges";
import { rands } from "./programme";
import { buildBusiness } from "./store";
import { SUMMARY, summaryFor } from "./summary";

const summary = (id: string, today: string) => {
  const s = buildBusiness(DEMO_BUSINESSES.find((b) => b.profile.id === id)!, today, undefined, 1, today);
  const h = healthOf(s);
  return { s, h, summary: summaryFor(s, h, nudgesFor(h, s)) };
};

describe("weekly summary", () => {
  const today = "2026-12-09";

  it("Mama Tee: last week's profit, money in and out, best seller, owed, cash and a tip", () => {
    const { s, summary: m } = summary("mama-tee", today);
    const week = periodRange("week", today, -1);
    expect(m).toMatchObject({ kind: "weekly", title: "Weekly summary", sendNote: "Sent every Monday at 7:00" });
    expect(m.period).toMatchObject({ from: "2026-11-30", to: "2026-12-06" });
    expect(m.greeting).toBe("Hi Thandeka, here is last week (30 Nov – 6 Dec) at Mama Tee Spaza.");
    expect(m.lines).toHaveLength(6);
    expect(m.lines[1]).toMatch(/^Money in R[\d ]+, money out R[\d ]+\.$/);
    expect(m.lines[2]).toMatch(/ sold best: R[\d ]+\.$/);
    expect(m.lines[3]).toBe("Customers owe you R152.");
    expect(m.lines[5]).toBe("Tip: try your first cash count, it takes a minute.");
    // The figures are the books' own.
    const pl = incomeStatement(s.book.entries, { from: week.from, to: week.to });
    const flow = cashFlowSummary(s.book.entries, { from: week.from, to: week.to });
    expect(m.figures).toMatchObject({ profit: pl.netProfit, moneyIn: flow.moneyIn, moneyOut: flow.moneyOut });
    expect(m.lines[1]).toBe(`Money in ${rands(flow.moneyIn)}, money out ${rands(flow.moneyOut)}.`);
    expect(m.lines[0]).toContain(rands(Math.abs(pl.netProfit)));
  });

  it("Farm: a monthly summary of November, with the best crop", () => {
    const { s, summary: m } = summary("farm", today);
    const pl = incomeStatement(s.book.entries, { from: "2026-11-01", to: "2026-11-30" });
    expect(m).toMatchObject({ kind: "monthly", title: "Monthly summary", sendNote: SUMMARY.monthlySend });
    expect(m.lines[0]).toBe(`In November you made ${rands(pl.netProfit)} profit.`);
    expect(m.figures!.profit).toBe(pl.netProfit);
    expect(m.lines[2]).toMatch(/^[A-Z][a-z]+ earned the most: R[\d ]+ in sales\.$/);
    expect(m.figures!.overdue).toBe(0);
  });

  it("Steel (Stopped): a gentle catch-up message and the catch-up tip, no figures", () => {
    const { summary: m } = summary("steel", today);
    expect(m.lines).toEqual(["We haven't seen any records since 6 November. A 15-minute catch-up gets you back on track.", "Tip: start with the week of 9 Nov, about 15 minutes a week."]);
    expect(m.figures).toBeNull();
  });

  it("Ayana (Slipping): says plainly the week isn't fully recorded, rather than half the figures", () => {
    const { summary: m } = summary("naturals", today);
    expect(m.lines[0]).toBe("Your books are complete up to 28 Nov. Catch up the rest to see last week's full picture.");
    expect(m.lines.some((l) => l.includes("profit"))).toBe(false);
    expect(m.lines.at(-1)).toBe("Tip: add Monday 30 Nov's sales, it takes 30 seconds.");
    expect(m.figures).toBeNull();
  });

  it("never has more than six lines, and the text is the greeting and the lines", () => {
    for (const b of DEMO_BUSINESSES) {
      for (const d of ["2026-12-09", "2027-01-04", "2027-02-15"]) {
        const { summary: m } = summary(b.profile.id, d);
        expect(m.lines.length).toBeLessThanOrEqual(SUMMARY.maxLines);
        expect(m.text).toBe([m.greeting, ...m.lines].join("\n"));
      }
    }
  });
});
