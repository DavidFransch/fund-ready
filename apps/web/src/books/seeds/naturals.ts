import { addDays, addMonths, firstDayOfMonth, monthOf, positions, rand, type Item, type SaleLine } from "@app/ledger";
import { dayOfWeek, rng, seeder, type SampleBusiness } from "./kit";

/**
 * Natural hair and skin care brand with a salon. It makes its own products and sells them
 * walk-in (cash or card), through an online shop and on WhatsApp, alongside salon treatments.
 * About R175 000 a month in many small sales, tagged by channel. Trades Monday to Saturday.
 *
 * Batches it makes go into stock at cost through a stock purchase: that purchase stands in for
 * the ingredients and containers bought for the batch (real production costing comes later),
 * so ingredients aren't also expensed and nothing is counted twice.
 *
 * Story: a cash-heavy business that should record daily. The last full catch-up was 10 days
 * ago, and that day's cash count was R1 240 short.
 */

interface Product extends Item {
  cost: number;
}

const PRODUCTS: Product[] = [
  { id: "shampoo", name: "Rooibos shampoo 250ml", kind: "stock", unit: "bottles", salePrice: rand(145), reorderLevel: 25, cost: rand(48) },
  { id: "conditioner", name: "Marula conditioner 250ml", kind: "stock", unit: "bottles", salePrice: rand(155), reorderLevel: 25, cost: rand(52) },
  { id: "butter", name: "Shea body butter 200ml", kind: "stock", unit: "tubs", salePrice: rand(180), reorderLevel: 20, cost: rand(55) },
  { id: "oil", name: "Hair growth oil 100ml", kind: "stock", unit: "bottles", salePrice: rand(165), reorderLevel: 20, cost: rand(40) },
  { id: "serum", name: "Baobab face serum 30ml", kind: "stock", unit: "bottles", salePrice: rand(220), reorderLevel: 15, cost: rand(60) },
  { id: "curl", name: "Curl cream 250ml", kind: "stock", unit: "tubs", salePrice: rand(160), reorderLevel: 20, cost: rand(50) },
];

const TREATMENTS: Item[] = [
  { id: "wash", name: "Wash and treatment", kind: "non_stock", unit: "treatments", salePrice: rand(350) },
  { id: "braids", name: "Braids", kind: "non_stock", unit: "treatments", salePrice: rand(650) },
  { id: "facial", name: "Facial", kind: "non_stock", unit: "treatments", salePrice: rand(400) },
  { id: "locs", name: "Loc retwist", kind: "non_stock", unit: "treatments", salePrice: rand(450) },
];

export const NATURALS_ITEMS: Item[] = [
  ...PRODUCTS.map((p) => ({ id: p.id, name: p.name, kind: p.kind, unit: p.unit, salePrice: p.salePrice, ...(p.reorderLevel != null ? { reorderLevel: p.reorderLevel } : {}) })),
  ...TREATMENTS,
];

const WHATSAPP_CUSTOMERS = ["Zanele M", "Kagiso", "Ayesha", "Nomvula", "Precious", "Refilwe", "Busi", "Lerato", "Thando", "Naledi", "Sibongile", "Palesa"];

export const NATURALS_CASH_SHORT = rand(1240);
const BATCH = 60;
const FLOAT = rand(2500);

export function generateNaturals(today: string): SampleBusiness {
  const { book, add, result } = seeder("naturals", today, NATURALS_ITEMS);
  const r = rng(`naturals:${today}`);
  const start = firstDayOfMonth(addMonths(monthOf(today), -3));
  // Ten days ago, moved back to the Saturday when that is a Sunday (closed), so the cash count is on a trading day.
  const tenDaysAgo = addDays(today, -10);
  const lastCatchUp = dayOfWeek(tenDaysAgo) === 0 ? addDays(tenDaysAgo, -1) : tenDaysAgo;
  const qty = (id: string) => book.level(id).qty;
  const cash = () => positions(book.entries).cashBox;
  // Monthly stock counts, the last one about 20 days ago (moved off a Sunday).
  const countDays = [20, 50, 80].map((n) => addDays(today, -n)).map((d) => (dayOfWeek(d) === 0 ? addDays(d, -1) : d));

  const productLines = (max: number): SaleLine[] =>
    PRODUCTS.filter(() => r.chance(max / PRODUCTS.length))
      .slice(0, max)
      .map((p) => ({ itemId: p.id, description: p.name, qty: Math.min(qty(p.id), r.int(1, 2)), unitPrice: p.salePrice }))
      .filter((l) => l.qty > 0);

  add(
    {
      kind: "opening_balance",
      date: start,
      cashBox: FLOAT,
      bank: rand(40_000),
      stock: PRODUCTS.map((p) => ({ itemId: p.id, qty: BATCH, cost: p.cost * BATCH })),
    },
    start,
  );

  for (let d = start; d <= lastCatchUp; d = addDays(d, 1)) {
    const dow = dayOfWeek(d);
    // Most days are entered the same evening; some the next morning.
    const on = d < lastCatchUp && r.chance(0.15) ? addDays(d, 1) : d;
    if (d.endsWith("-01")) add({ kind: "expense", date: d, amount: rand(14_000), category: "rent", paidFrom: "bank", supplier: "Landlord" }, on);
    if (d.endsWith("-05")) add({ kind: "expense", date: d, amount: rand(599), category: "data", paidFrom: "bank", supplier: "Fibre and data" }, on);
    if (d.endsWith("-15")) add({ kind: "expense", date: d, amount: rand(2800), category: "electricity", paidFrom: "bank", supplier: "Prepaid electricity" }, on);
    if (dow === 0) continue; // closed on Sundays

    for (let i = r.int(3, 4); i > 0; i--) {
      const lines = productLines(2);
      if (lines.length) add({ kind: "sale", date: d, paidWith: r.chance(0.6) ? "cash" : "card", tag: "Walk-in", lines }, on);
    }
    for (let i = r.int(1, 3); i > 0; i--) {
      const lines = productLines(3);
      if (lines.length) add({ kind: "sale", date: d, paidWith: "eft", tag: "Online", lines }, on);
    }
    for (let i = r.int(1, 2); i > 0; i--) {
      const lines = productLines(3);
      if (lines.length) add({ kind: "sale", date: d, paidWith: "eft", customer: r.pick(WHATSAPP_CUSTOMERS), tag: "WhatsApp", lines }, on);
    }
    for (let i = r.int(5, 7); i > 0; i--) {
      const t = r.pick(TREATMENTS);
      add({ kind: "sale", date: d, paidWith: r.chance(0.55) ? "card" : "cash", tag: "Salon", lines: [{ itemId: t.id, description: t.name, qty: 1, unitPrice: t.salePrice }] }, on);
    }

    // A new batch of anything running low, made from ingredients and containers bought for it.
    const low = PRODUCTS.filter((p) => qty(p.id) < (p.reorderLevel ?? 20));
    if (low.length) {
      const stockLines = low.map((p) => ({ itemId: p.id, qty: BATCH, cost: p.cost * BATCH }));
      add({ kind: "expense", date: d, amount: stockLines.reduce((s, l) => s + l.cost, 0), category: "stock", paidFrom: "bank", supplier: "Ingredients and containers", stockLines }, on);
    }
    if (dow === 2 || dow === 5) add({ kind: "expense", date: d, amount: rand(380), category: "transport", paidFrom: "bank", supplier: "Courier", tag: "Online" }, on);
    if (dow === 3) add({ kind: "expense", date: d, amount: rand(450), category: "packaging", paidFrom: "cash", supplier: "Labels and boxes" }, on);
    if (dow === 6) add({ kind: "expense", date: d, amount: rand(7500), category: "wages", paidFrom: "bank", supplier: "Salon staff" }, on);
    if (countDays.includes(d) && d >= start) {
      add({ kind: "stock_count", date: d, counts: PRODUCTS.map((p) => ({ itemId: p.id, counted: Math.max(0, qty(p.id) - r.int(0, 1)), reason: "lost" as const })) }, on);
    }
    // Cash is banked on Mondays, leaving a float in the till.
    if (dow === 1 && cash() > FLOAT * 2) add({ kind: "transfer", date: d, amount: Math.floor((cash() - FLOAT) / 10_000) * 10_000, from: "cash", to: "bank" }, on);
  }
  // The till was short when it was counted at the last catch-up.
  add({ kind: "cash_count", date: lastCatchUp, expected: cash(), counted: cash() - NATURALS_CASH_SHORT });
  return result(start, lastCatchUp);
}
