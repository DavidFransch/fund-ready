import { ACC, addMonths, balanceSheet, firstDayOfMonth, incomeStatement, lastDayOfMonth, monthOf, netBalances, profitByTag, rand, totalStockValue, trialBalance } from "@app/ledger";
import { describe, expect, it } from "vitest";
import { DEMO_BUSINESSES, type DemoBusiness } from "./businesses";
import { healthOf, type HealthStatus } from "./health";
import { FARM_RETAILER } from "./seeds/farm";
import { NATURALS_CASH_SHORT } from "./seeds/naturals";
import { buildBusiness } from "./store";

/** A Wednesday, a Monday, a Sunday, the 1st, the 8th (end of the monthly grace), mid-month and a few more. */
const ANCHORS = ["2026-12-16", "2026-12-09", "2026-12-07", "2026-12-13", "2027-01-01", "2027-01-08", "2027-01-15", "2027-03-04", "2027-05-28", "2027-07-31", "2027-10-20"];

const EXPECTED: Record<string, HealthStatus> = { "mama-tee": "Up to date", steel: "Stopped", naturals: "Slipping", farm: "Up to date" };

/** R2.3m a year, as a monthly ceiling. */
const VAT_MONTH = rand(2_300_000) / 12;

const snapshot = (b: DemoBusiness, today: string) => buildBusiness(b, today, undefined, 1, today);
const business = (id: string) => DEMO_BUSINESSES.find((b) => b.profile.id === id)!;

describe("the four demo businesses", () => {
  it("are all in the programme, with Thandeka's shop first", () => {
    expect(DEMO_BUSINESSES.map((b) => b.profile.id)).toEqual(["mama-tee", "steel", "naturals", "farm"]);
    expect(new Set(DEMO_BUSINESSES.map((b) => b.profile.programme.name))).toEqual(new Set(["Growth Programme 2027 (demo)"]));
  });

  for (const b of DEMO_BUSINESSES) {
    describe(b.profile.name, () => {
      it("is accepted in full by the ledger, keeps the books sound and is the same every time", () => {
        for (const today of ANCHORS) {
          const g = b.generate(today);
          expect(g.rejected, today).toBe(0);
          expect(trialBalance(g.book.entries).balanced, today).toBe(true);
          expect(balanceSheet(g.book.entries, today).balanced, today).toBe(true);
          expect(netBalances(g.book.entries).get(ACC.stock) ?? 0, today).toBe(totalStockValue(g.book.levels.values()));
          expect(g.commands.every((c) => c.date < today), today).toBe(true);
          expect(b.generate(today).commands).toEqual(g.commands);
        }
      });

      it(`comes out "${EXPECTED[b.profile.id]}" on any day`, () => {
        for (const today of ANCHORS) expect(healthOf(snapshot(b, today)).status, today).toBe(EXPECTED[b.profile.id]);
      });

      it("notes when every entry was recorded: on or after its date, never in the future", () => {
        for (const today of ANCHORS) {
          const g = b.generate(today);
          for (const c of g.commands) {
            const at = g.recordedAt.get(c.id)!;
            expect(at, c.date).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
            expect(at.slice(0, 10) >= c.date && at.slice(0, 10) <= today, `${c.date} recorded ${at}`).toBe(true);
          }
        }
      });

      it("stays under the R2.3m VAT line, and its profit by tag adds up to the income statement", () => {
        for (const today of ANCHORS) {
          const g = b.generate(today);
          for (const n of [-3, -2, -1, 0]) {
            const m = addMonths(monthOf(today), n);
            const period = { from: firstDayOfMonth(m), to: lastDayOfMonth(m) };
            const pl = incomeStatement(g.book.entries, period);
            expect(pl.totalRevenue, `${today} ${m}`).toBeLessThan(VAT_MONTH);
            const byTag = profitByTag(g.book.entries, period);
            expect(byTag.rows.reduce((t, r) => t + r.sales, 0)).toBe(pl.totalRevenue);
            expect(byTag.rows.reduce((t, r) => t + r.profit, 0) - byTag.overheads).toBe(pl.netProfit);
          }
        }
      });
    });
  }
});

describe("their stories", () => {
  it("steel workshop: tagged by job, and the two newest jobs have only their deposits invoiced", () => {
    for (const today of ANCHORS) {
      const g = business("steel").generate(today);
      const invoicesPerJob = new Map<string, number>();
      for (const c of g.commands) if (c.kind === "sale") invoicesPerJob.set(c.tag!, (invoicesPerJob.get(c.tag!) ?? 0) + 1);
      const depositOnly = [...invoicesPerJob].filter(([, n]) => n === 1).map(([tag]) => tag);
      expect(depositOnly.map((t) => t.replace(/^Job \d+ – /, "")), today).toEqual(["Conveyor line installation", "Stainless hopper"]);
      expect([...invoicesPerJob.values()].every((n) => n <= 2)).toBe(true);
      expect(g.commands.filter((c) => c.kind === "expense" && c.category === "job_materials").every((c) => c.kind === "expense" && c.tag?.startsWith("Job "))).toBe(true);
    }
  });

  it("natural products brand: last full catch-up 10 days ago, with the till R1 240 short", () => {
    for (const today of ANCHORS) {
      const s = snapshot(business("naturals"), today);
      const counts = s.commands.filter((c) => c.kind === "cash_count");
      expect(counts).toHaveLength(1);
      const count = counts[0]!;
      expect(count.kind === "cash_count" && count.expected - count.counted).toBe(NATURALS_CASH_SHORT);
      // Always on a trading day (Mon–Sat): ten days ago, or the Saturday before when that was a Sunday.
      expect(new Date(`${count.date}T00:00:00Z`).getUTCDay(), today).not.toBe(0);
      expect(netBalances(s.book.entries).get(ACC.cashShortages)).toBe(rand(1240));
      const h = healthOf(s);
      expect(h.caughtUpTo! >= count.date).toBe(true);
      expect(h.daysSinceStockCount).toBeLessThanOrEqual(21);
      expect(new Set(s.commands.flatMap((c) => (c.kind === "sale" ? [c.tag] : [])))).toEqual(new Set(["Walk-in", "Online", "WhatsApp", "Salon"]));
    }
  });

  it("farm: about 60% of sales to the retailer, no stock, last month fully entered", () => {
    for (const today of ANCHORS) {
      const s = snapshot(business("farm"), today);
      const h = healthOf(s);
      expect(h.largestCustomerShare?.name).toBe(FARM_RETAILER);
      expect(h.largestCustomerShare!.share).toBeGreaterThan(0.5);
      expect(h.largestCustomerShare!.share).toBeLessThan(0.7);
      expect(h.holdsStock).toBe(false);
      expect(h.caughtUpTo! >= addMonths(monthOf(today), -1)).toBe(true);
      expect(h.lastCompletePeriod.sales).toBeGreaterThan(0);
      // Every sale is tagged by crop or Transport; only wages, bank fees and the market stall fee are untagged.
      expect(s.commands.every((c) => c.kind !== "sale" || c.tag)).toBe(true);
      const untagged = s.commands.flatMap((c) => (c.kind === "expense" && !c.tag ? [c.supplier ?? c.category] : []));
      expect(new Set(untagged)).toEqual(new Set(["Farm workers", "bank_fees", "Market stall fee"]));
    }
  });

  it("Thandeka's shop: recorded daily, counted within 35 days, and no tags", () => {
    for (const today of ANCHORS) {
      const s = snapshot(business("mama-tee"), today);
      const h = healthOf(s);
      expect(h.periodsBehind).toBe(0);
      expect(h.daysSinceStockCount).toBeLessThanOrEqual(35);
      expect(s.commands.some((c) => (c.kind === "sale" || c.kind === "expense") && c.tag)).toBe(false);
    }
  });
});
