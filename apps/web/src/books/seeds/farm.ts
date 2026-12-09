import { addDays, addMonths, firstDayOfMonth, lastDayOfMonth, monthOf, positions, rand } from "@app/ledger";
import { dayOfWeek, rng, seeder, type SampleBusiness } from "./kit";

/**
 * Vegetable farm with a truck: vegetables, herbs and fruit, plus transport jobs. Seasonal,
 * from about R60 000 in a busy month to R15 000 in a quiet one. About 60% of sales go to one
 * large retailer on 30-day EFT terms; the rest is a Saturday market (cash), online orders
 * (paid up front) and truck hire. Sales and direct costs are tagged by crop or "Transport".
 * Seedlings, fertiliser and boxes are expenses: produce is perishable, so there is no stock.
 *
 * Story: the owner catches up once a month from the bank statement and slips. Last month was
 * entered in full early this month, and the quiet season is starting.
 */

export const FARM_RETAILER = "FreshWay Stores";
const CROPS = ["Spinach", "Tomatoes", "Herbs", "Butternut", "Strawberries"] as const;
const TRANSPORT_CUSTOMERS = ["Dlamini Farm", "Philippi Co-op", "Masiphumelele Growers"];

/** Share of a busy month's trade, oldest month first: the quiet season starts last month. */
const SEASON = [1, 0.95, 0.6];

const round10 = (cents: number) => Math.round(cents / 1000) * 1000;

export function generateFarm(today: string): SampleBusiness {
  const { book, add, result } = seeder("farm", today, []);
  const r = rng(`farm:${today}`);
  const thisMonth = monthOf(today);
  const months = [-3, -2, -1].map((n) => addMonths(thisMonth, n));
  const start = firstDayOfMonth(months[0]!);
  const end = lastDayOfMonth(months.at(-1)!);
  const cash = () => positions(book.entries).cashBox;

  add({ kind: "opening_balance", date: start, cashBox: rand(500), bank: rand(30_000), stock: [] }, start);

  /** Retailer invoices waiting for their 30-day EFT. */
  const unpaid: { due: string; amount: number; invoiceNumber: string }[] = [];
  let invoices = 0;

  months.forEach((month, mi) => {
    const season = SEASON[mi]!;
    // The whole month is entered in one sitting on the 2nd of the next month (or today, if sooner).
    const nextMonth2nd = addDays(firstDayOfMonth(addMonths(month, 1)), 1);
    const on = nextMonth2nd < today ? nextMonth2nd : today;
    const last = lastDayOfMonth(month);
    const lastTradingDay = dayOfWeek(last) === 0 ? addDays(last, -1) : last;
    const crop = () => r.pick(CROPS);

    // Inputs for the month, tagged by crop.
    for (const c of CROPS) {
      add({ kind: "expense", date: addDays(firstDayOfMonth(month), r.int(1, 5)), amount: round10(rand(r.int(500, 1100)) * season), category: "other", paidFrom: "bank", supplier: "Seedling nursery", tag: c }, on);
    }
    add({ kind: "expense", date: addDays(firstDayOfMonth(month), r.int(6, 12)), amount: round10(rand(1800) * season), category: "other", paidFrom: "bank", supplier: "Fertiliser", tag: crop() }, on);

    for (let d = firstDayOfMonth(month); d <= last; d = addDays(d, 1)) {
      const dow = dayOfWeek(d);
      for (const inv of unpaid.filter((u) => u.due === d)) {
        add({ kind: "payment_received", date: d, amount: inv.amount, into: "bank", customer: FARM_RETAILER, invoiceNumber: inv.invoiceNumber }, on);
      }
      if (dow === 0) continue;
      // Retailer deliveries on Mondays and Thursdays, one invoice per crop, paid 30 days later.
      if (dow === 1 || dow === 4) {
        for (const c of [crop(), crop()].filter((x, i, a) => a.indexOf(x) === i)) {
          const amount = round10(rand(r.int(1700, 2500)) * season);
          const invoiceNumber = `INV-${String(++invoices).padStart(4, "0")}`;
          add({ kind: "sale", date: d, paidWith: "credit", customer: FARM_RETAILER, invoiceNumber, tag: c, lines: [{ description: `${c} delivery`, qty: 1, unitPrice: amount }] }, on);
          unpaid.push({ due: addDays(d, 30), amount, invoiceNumber });
        }
        add({ kind: "expense", date: d, amount: round10(rand(220) * season), category: "packaging", paidFrom: "bank", supplier: "Box supplier", tag: crop() }, on);
      }
      // Online orders, paid up front by EFT.
      if (dow === 2 || dow === 5) {
        for (let i = r.int(1, 2); i > 0; i--) add({ kind: "sale", date: d, paidWith: "eft", tag: crop(), lines: [{ description: "Veg box", qty: 1, unitPrice: round10(rand(r.int(320, 520)) * season) }] }, on);
      }
      // Saturday market, cash.
      if (dow === 6) {
        add({ kind: "expense", date: d, amount: rand(150), category: "other", paidFrom: cash() >= rand(150) ? "cash" : "bank", supplier: "Market stall fee" }, on);
        for (const c of [crop(), crop()].filter((x, i, a) => a.indexOf(x) === i)) {
          add({ kind: "sale", date: d, paidWith: "cash", tag: c, lines: [{ description: `${c} at the market`, qty: 1, unitPrice: round10(rand(r.int(1100, 1700)) * season) }] }, on);
        }
      }
      // Truck hire for neighbours, paid up front.
      if (dow === 3 && r.chance(0.5)) {
        add({ kind: "sale", date: d, paidWith: "eft", customer: r.pick(TRANSPORT_CUSTOMERS), tag: "Transport", lines: [{ description: "Truck hire", qty: 1, unitPrice: rand(r.int(18, 30) * 100) }] }, on);
      }
      if (dow === 3) add({ kind: "expense", date: d, amount: rand(r.int(55, 80) * 10), category: "transport", paidFrom: "bank", supplier: "Diesel", tag: "Transport" }, on);
      // Market cash is banked on Mondays.
      if (dow === 1 && cash() > rand(1000)) add({ kind: "transfer", date: d, amount: Math.floor((cash() - rand(500)) / 10_000) * 10_000, from: "cash", to: "bank" }, on);
      if (d === lastTradingDay) {
        add({ kind: "expense", date: d, amount: rand(14_000), category: "wages", paidFrom: "bank", supplier: "Farm workers" }, on);
        add({ kind: "expense", date: d, amount: rand(165), category: "bank_fees", paidFrom: "bank" }, on);
      }
    }
  });
  return result(start, end);
}
