import { describe, expect, it } from "vitest";
import { ACC, incomeStatement, LedgerError, netBalances, NOT_TAGGED, positions, profitByTag, rand, reverseEntry, totalStockValue } from "../src";
import { nomsasBook } from "./fixtures";

const september = { from: "2026-09-01", to: "2026-09-30" };

describe("what it's for tags", () => {
  it("carries the tag onto every line of a sale, including cost of sales", () => {
    const book = nomsasBook();
    const r = book.execute({
      kind: "sale",
      id: "s1",
      date: "2026-09-02",
      paidWith: "card",
      lines: [{ itemId: "tray", description: "Samoosa tray", qty: 2, unitPrice: rand(500) }],
      tag: "  Online ",
    });
    expect(r.entry!.lines.every((l) => l.tag === "Online")).toBe(true);
    expect(netBalances(book.entries).get(ACC.stock) ?? 0).toBe(totalStockValue(book.levels.values()));
  });

  it("leaves lines untagged when the tag is blank, and refuses one that is too long", () => {
    const book = nomsasBook();
    const r = book.execute({ kind: "expense", id: "e1", date: "2026-09-02", amount: rand(50), category: "transport", paidFrom: "cash", tag: " " });
    expect(r.entry!.lines.some((l) => "tag" in l)).toBe(false);
    expect(() =>
      book.execute({ kind: "expense", id: "e2", date: "2026-09-02", amount: rand(50), category: "transport", paidFrom: "cash", tag: "x".repeat(61) }),
    ).toThrow(LedgerError);
  });

  it("keeps the tag when an entry is reversed", () => {
    const book = nomsasBook();
    const { entry } = book.execute({ kind: "expense", id: "e1", date: "2026-09-02", amount: rand(80), category: "other", paidFrom: "bank", tag: "Spinach" });
    const reversal = reverseEntry(entry!, { id: "r1", date: "2026-09-03" });
    expect(reversal.lines.every((l) => l.tag === "Spinach")).toBe(true);
  });
});

describe("materials for jobs", () => {
  it("posts to 5200 as a cost of sales", () => {
    const book = nomsasBook();
    book.execute({ kind: "expense", id: "m1", date: "2026-09-04", amount: rand(3200), category: "job_materials", paidFrom: "bank", tag: "Job 014 – Conveyor rollers" });
    expect(netBalances(book.entries).get(ACC.jobMaterials)).toBe(rand(3200));
    const pl = incomeStatement(book.entries, september);
    expect(pl.costOfSales.find((l) => l.code === ACC.jobMaterials)?.plainName).toBe("Materials for jobs");
  });
});

describe("cash count", () => {
  it("posts a shortfall to Cash short or over", () => {
    const book = nomsasBook();
    book.execute({ kind: "cash_count", id: "cc1", date: "2026-09-05", expected: rand(1000), counted: rand(760) });
    expect(positions(book.entries).cashBox).toBe(rand(760));
    expect(netBalances(book.entries).get(ACC.cashShortages)).toBe(rand(240));
  });

  it("puts extra cash found back in the cash box", () => {
    const book = nomsasBook();
    book.execute({ kind: "cash_count", id: "cc1", date: "2026-09-05", expected: rand(1000), counted: rand(1010) });
    expect(positions(book.entries).cashBox).toBe(rand(1010));
    expect(netBalances(book.entries).get(ACC.cashShortages)).toBe(-rand(10));
  });

  it("records a count that matches the books as a check, with no journal entry", () => {
    const book = nomsasBook();
    const r = book.execute({ kind: "cash_count", id: "cc1", date: "2026-09-05", expected: rand(1000), counted: rand(1000) });
    expect(r.entry).toBeNull();
    expect(positions(book.entries).cashBox).toBe(rand(1000));
  });
});

describe("profitByTag", () => {
  it("groups sales and direct costs per tag, leaves overheads apart and adds up to the income statement", () => {
    const book = nomsasBook();
    book.execute({ kind: "sale", id: "j1", date: "2026-09-03", paidWith: "credit", customer: "Factory", lines: [{ description: "Deposit", qty: 1, unitPrice: rand(6000) }], tag: "Job 014" });
    book.execute({ kind: "expense", id: "m1", date: "2026-09-04", amount: rand(2500), category: "job_materials", paidFrom: "bank", tag: "Job 014" });
    book.execute({ kind: "expense", id: "c1", date: "2026-09-04", amount: rand(400), category: "transport", paidFrom: "bank", tag: "Job 014" });
    book.execute({ kind: "sale", id: "s1", date: "2026-09-05", paidWith: "cash", lines: [{ itemId: "tray", description: "Tray", qty: 1, unitPrice: rand(500) }] });
    book.execute({ kind: "expense", id: "r1", date: "2026-09-06", amount: rand(1500), category: "rent", paidFrom: "bank" });

    const { rows, overheads } = profitByTag(book.entries, september);
    expect(rows).toEqual([
      { tag: "Job 014", sales: rand(6000), directCosts: rand(2900), profit: rand(3100), margin: 3100 / 6000 },
      { tag: NOT_TAGGED, sales: rand(500), directCosts: rand(200), profit: rand(300), margin: 0.6 },
    ]);
    expect(overheads).toBe(rand(1500));
    expect(rows.reduce((t, r) => t + r.profit, 0) - overheads).toBe(incomeStatement(book.entries, september).netProfit);
  });
});
