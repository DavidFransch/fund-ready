import { describe, expect, it } from "vitest";
import { DEMO_BUSINESSES } from "./businesses";
import { healthOf, type RecordKeepingHealth } from "./health";
import { businessPanel, byWorstFirst, jobsNotInvoiced, owedInvoices, programmeRow, rands } from "./programme";
import { openInvoices } from "./selectors";
import { buildBusiness, type BooksSnapshot } from "./store";

const today = "2026-12-09";
const snap = (id: string) => buildBusiness(DEMO_BUSINESSES.find((b) => b.profile.id === id)!, today, undefined, 1, today);
const row = (id: string) => {
  const s = snap(id);
  return programmeRow(healthOf(s), s);
};

/** The real health of a business, with some figures changed. */
function tweaked(id: string, change: Partial<RecordKeepingHealth>): { h: RecordKeepingHealth; s: BooksSnapshot } {
  const s = snap(id);
  return { h: { ...healthOf(s), ...change }, s };
}

describe("programme rows", () => {
  it("shows the steel workshop as stopped, with its last week and its unbilled jobs", () => {
    expect(row("steel")).toMatchObject({
      name: "Sizwe Steel & Engineering",
      subtitle: "Manufacturing · Sizwe",
      statusText: "Stopped: nothing since 6 Nov",
      statusTone: "negative",
      rhythm: "Weekly",
      lastPeriod: "Last recorded: week of 2 Nov",
      cashNote: { text: "Records out of date", tone: "muted" },
      flags: ["2 finished jobs not invoiced"],
    });
  });

  it("shows the brand as slipping by trading days, with last month's sales and margin and the cash shortfall", () => {
    const r = row("naturals");
    expect(r).toMatchObject({ statusText: "Slipping: 8 trading days behind", statusTone: "warning", rhythm: "Daily", cashNote: null, flags: ["Cash short R1 240 at last count"] });
    expect(r.lastPeriod).toMatch(/^Nov · R156 050 · 48%$/);
  });

  it("shows the farm as up to date, with its retailer as a concentration risk", () => {
    expect(row("farm")).toMatchObject({ statusText: "Up to date", statusTone: "positive", rhythm: "Monthly", flags: ["61% of sales from FreshWay Stores"] });
    expect(row("farm").lastPeriod).toBe("Nov · R34 470 · 35%");
  });

  it("raises no flags for Thandeka's shop (her only named customer is a tiny share)", () => {
    expect(row("mama-tee")).toMatchObject({ statusText: "Up to date", flags: [], cashNote: null, subtitle: "Retail · Thandeka" });
  });

  it("sorts worst status first", () => {
    const rows = DEMO_BUSINESSES.map((b) => snap(b.profile.id)).map((s) => ({ health: healthOf(s), row: programmeRow(healthOf(s), s) }));
    expect(rows.sort(byWorstFirst).map((r) => r.row.id)).toEqual(["steel", "naturals", "farm", "mama-tee"]);
  });

  it("shows months of cash left only under 6 months, and never for a stopped business", () => {
    const low = tweaked("farm", { monthsOfCashLeft: 2.43 });
    expect(programmeRow(low.h, low.s).cashNote).toEqual({ text: "2.4 months left", tone: "negative" });
    const fine = tweaked("farm", { monthsOfCashLeft: 6 });
    expect(programmeRow(fine.h, fine.s).cashNote).toBeNull();
    const stopped = tweaked("steel", { monthsOfCashLeft: 1.2 });
    expect(programmeRow(stopped.h, stopped.s).cashNote?.text).toBe("Records out of date");
  });

  it("keeps at most two flags", () => {
    const s = snap("steel");
    const h = { ...healthOf(s), largestCustomerShare: { name: "Valley Canners", share: 0.45 } };
    const withShort = { ...s, commands: [...s.commands, { kind: "cash_count" as const, id: "cc", date: "2026-11-06", expected: 50_000, counted: 40_000 }] };
    expect(programmeRow(h, withShort).flags).toEqual(["Cash short R100 at last count", "2 finished jobs not invoiced"]);
  });

  it("words the other statuses plainly", () => {
    const n = tweaked("farm", { status: "New" });
    expect(programmeRow(n.h, { ...n.s, commands: n.s.commands.map((c) => ({ ...c, date: c.date < "2026-12-03" ? "2026-12-03" : c.date })) }).statusText).toBe("New: started 6 days ago");
    const weekly = tweaked("steel", { status: "Slipping", periodsBehind: 1 });
    expect(programmeRow(weekly.h, weekly.s).statusText).toBe("Slipping: 1 week behind");
    const stock = tweaked("mama-tee", { status: "Slipping", periodsBehind: 0, daysSinceStockCount: 40 });
    expect(programmeRow(stock.h, stock.s).statusText).toBe("Slipping: stock last counted 40 days ago");
  });
});

describe("business panel", () => {
  it("describes the brand's health in plain sentences, with back-dating for a daily business", () => {
    const s = snap("naturals");
    const p = businessPanel(healthOf(s), s);
    expect(p.sharedBy).toBe("Ayana");
    expect(p.health).toEqual(["Books complete up to 28 Nov", "Last recorded on 28 Nov", "Last stock count 20 days ago", "Usually catches up daily"]);
    expect(p.period.topTags.map((t) => t.tag)).toEqual(["Salon", "Walk-in", "Online"]);
  });

  it("shows the farm's top three crops, what customers owe and what is overdue, and no back-dating for a monthly business", () => {
    const s = snap("farm");
    const p = businessPanel(healthOf(s), s);
    expect(p.health).toEqual(["Books complete up to 30 Nov", "Last recorded on 2 Dec", "Usually catches up monthly"]);
    expect(p.period).toMatchObject({ label: "November 2026", sales: 3_447_000 });
    expect(p.period.topTags.map((t) => `${t.tag} ${rands(t.sales)}`)).toEqual(["Spinach R8 160", "Herbs R6 220", "Tomatoes R6 150"]);
    expect(p.owedToYou).toBe(owedInvoices(s.commands).reduce((t, i) => t + i.amount, 0));
    // Complete up to 30 Nov: nothing was more than 30 days old by then, though some is by today.
    expect(p.owedToYou).toBeGreaterThan(0);
    expect(p.overdue).toBe(0);
  });

  it("has no tag breakdown for a business that doesn't tag", () => {
    const s = snap("mama-tee");
    expect(businessPanel(healthOf(s), s).period.topTags).toEqual([]);
  });

  it("agrees with the customers screen on what is still owed", () => {
    for (const b of DEMO_BUSINESSES) {
      const s = snap(b.profile.id);
      expect(owedInvoices(s.commands).reduce((t, i) => t + i.amount, 0)).toBe(openInvoices(s).reduce((t, i) => t + i.amount, 0));
    }
  });

  it("counts only jobs whose deposit was invoiced at least two weeks ago", () => {
    const s = snap("steel");
    expect(jobsNotInvoiced(s.commands, today)).toBe(2);
    expect(jobsNotInvoiced(s.commands, "2026-10-20")).toBe(0);
  });
});
