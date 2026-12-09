import { addDays, addMonths, firstDayOfMonth, monthOf, rand } from "@app/ledger";
import { weekStart } from "../dates";
import { dayOfWeek, rng, seeder, type CommandInput, type SampleBusiness } from "./kit";

/**
 * Steel fabrication workshop: custom stainless work, conveyor parts and machine maintenance
 * for factories. About R150 000 a month from 3–6 jobs. Each job is invoiced for a 50–60%
 * deposit up front and the balance on completion, both paid by EFT. Materials are bought per
 * job into "Materials for jobs", tagged with the job.
 *
 * Story: the owner catches up weekly, every Monday, but has been busy on a big installation.
 * The last catch-up covered the week that ended five weeks ago, and the two newest jobs are
 * finished but only their deposits have been invoiced.
 */

export const STEEL_CUSTOMERS = ["Blue Crane Bottling", "Karoo Packaging", "Umgeni Mills", "Atlantic Foods", "Valley Canners"] as const;

const JOB_NAMES = [
  "Conveyor rollers",
  "Stainless hopper",
  "Machine maintenance",
  "Guard rails",
  "Chute liners",
  "Mixing tank repair",
  "Conveyor frame",
  "Stainless worktables",
  "Pump mounting skid",
  "Bucket elevator parts",
  "Bottle line guides",
  "Platform and stairs",
];

const SUPPLIERS = { steel: "Steel merchant", parts: "Bearings and parts", laser: "Laser cutting service" } as const;

/** Moves a date forward to Monday when it falls on a weekend. */
const weekday = (d: string) => (dayOfWeek(d) === 6 ? addDays(d, 2) : dayOfWeek(d) === 0 ? addDays(d, 1) : d);
const round100 = (cents: number) => Math.round(cents / 10_000) * 10_000;

export function generateSteelWorkshop(today: string): SampleBusiness {
  const { add, result } = seeder("steel", today, []);
  const r = rng(`steel:${today}`);
  const start = firstDayOfMonth(addMonths(monthOf(today), -3));
  // The last catch-up covered the week ending five Sundays ago.
  const coverEnd = addDays(weekStart(today), -29);
  // Weekly catch-up: each week is entered on the Monday after it.
  const recordedOn = (d: string) => addDays(weekStart(d), 7);

  const events: CommandInput[] = [];
  const at = (cmd: CommandInput) => {
    if (cmd.date <= coverEnd) events.push(cmd);
  };
  let invoices = 0;
  const invoice = () => `INV-${String(++invoices).padStart(4, "0")}`;

  /** A job from deposit to (optionally) the balance invoice and its payment. */
  const job = (n: number, name: string, startDate: string, value: number, days: number, billBalance: boolean) => {
    const tag = `Job ${String(n).padStart(3, "0")} – ${name}`;
    const customer = STEEL_CUSTOMERS[n % STEEL_CUSTOMERS.length]!;
    const deposit = round100((value * r.int(50, 60)) / 100);
    const depositInvoice = invoice();
    at({ kind: "sale", date: startDate, paidWith: "credit", customer, invoiceNumber: depositInvoice, tag, lines: [{ description: `Deposit: ${name}`, qty: 1, unitPrice: deposit }] });
    at({ kind: "payment_received", date: weekday(addDays(startDate, r.int(1, 4))), amount: deposit, into: "bank", customer, invoiceNumber: depositInvoice });
    const done = weekday(addDays(startDate, days));
    const materials = round100((value * r.int(35, 45)) / 100);
    const split = [0.6, 0.25, 0.15];
    const sources = [SUPPLIERS.steel, SUPPLIERS.parts, SUPPLIERS.laser];
    split.forEach((share, i) => {
      const amount = i === split.length - 1 ? materials - split.slice(0, -1).reduce((s, x) => s + round100(materials * x), 0) : round100(materials * share);
      at({ kind: "expense", date: weekday(addDays(startDate, 1 + Math.floor((days * i) / split.length))), amount, category: "job_materials", paidFrom: "bank", supplier: sources[i]!, tag });
    });
    if (!billBalance) return done;
    const balanceInvoice = invoice();
    const balance = value - deposit;
    at({ kind: "sale", date: done, paidWith: "credit", customer, invoiceNumber: balanceInvoice, tag, lines: [{ description: `Balance on completion: ${name}`, qty: 1, unitPrice: balance }] });
    at({ kind: "payment_received", date: weekday(addDays(done, r.int(10, 18))), amount: balance, into: "bank", customer, invoiceNumber: balanceInvoice });
    return done;
  };

  // Ordinary jobs, each finished and billed inside the recorded weeks.
  let n = 9;
  for (let d = weekday(addDays(start, 1)); ; d = weekday(addDays(d, r.int(4, 8)))) {
    const days = r.int(10, 18);
    if (weekday(addDays(d, days)) > addDays(coverEnd, -21)) break;
    job(n, JOB_NAMES[n % JOB_NAMES.length]!, d, rand(r.int(30, 52) * 1000), days, true);
    n++;
  }
  // The two newest jobs: finished, but only their deposits are invoiced.
  job(n, "Conveyor line installation", weekday(addDays(coverEnd, -20)), rand(68_000), 12, false);
  job(n + 1, "Stainless hopper", weekday(addDays(coverEnd, -16)), rand(38_000), 9, false);

  // Running costs.
  for (let d = start; d <= coverEnd; d = addDays(d, 1)) {
    const dow = dayOfWeek(d);
    if (d === weekday(d.slice(0, 8) + "01")) {
      at({ kind: "expense", date: d, amount: rand(8500), category: "rent", paidFrom: "bank", supplier: "Landlord" });
      at({ kind: "expense", date: d, amount: rand(185), category: "bank_fees", paidFrom: "bank" });
    }
    if (d === weekday(d.slice(0, 8) + "15")) at({ kind: "expense", date: d, amount: rand(3400), category: "electricity", paidFrom: "bank", supplier: "City electricity" });
    if (dow === 3) at({ kind: "expense", date: d, amount: rand(420), category: "transport", paidFrom: "cash", supplier: "Fuel" });
    if (dow === 5) at({ kind: "expense", date: d, amount: rand(9800), category: "wages", paidFrom: "bank", supplier: "Weekly wages" });
  }

  add({ kind: "opening_balance", date: start, cashBox: rand(1500), bank: rand(85_000), stock: [] }, start);
  const ordered = events.map((e, i) => ({ e, i })).sort((a, b) => (a.e.date < b.e.date ? -1 : a.e.date > b.e.date ? 1 : a.i - b.i));
  let cash = rand(1500);
  for (const { e } of ordered) {
    // Petty cash is topped up from the bank on the day it runs short.
    if (e.kind === "expense" && e.paidFrom === "cash" && cash < e.amount) {
      add({ kind: "transfer", date: e.date, amount: rand(1500), from: "bank", to: "cash" }, recordedOn(e.date));
      cash += rand(1500);
    }
    if (add(e, recordedOn(e.date)) && e.kind === "expense" && e.paidFrom === "cash") cash -= e.amount;
  }
  return result(start, coverEnd);
}
