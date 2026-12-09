import { addDays, positions, profitByTag, NOT_TAGGED, type Command, type IsoDate } from "@app/ledger";
import type { BusinessType, Rhythm } from "./businesses";
import { formatDay, weekStart } from "./dates";
import { daysBetween, HEALTH, type HealthStatus, type RecordKeepingHealth } from "./health";
import type { BooksSnapshot } from "./store";

/**
 * What the programme view shows for each business, worked out here so the screen only renders.
 * The wording follows the design: plain words, status as coloured text.
 */

/** When a flag is worth raising. First guesses, like the health thresholds. */
export const FLAGS = {
  /** One customer with this share of sales (or more) is a concentration risk. */
  customerShare: 0.3,
  /** Show months of cash left only when it is under this. */
  monthsOfCashLeft: 6,
  /** A job with only its deposit invoiced this long ago is taken to be finished (jobs take about two weeks). */
  jobDays: 14,
  /** Invoices older than this are overdue. */
  overdueDays: 30,
  maxFlags: 2,
} as const;

export type Tone = "positive" | "warning" | "negative" | "brand" | "ink" | "muted";

export const TYPE_LABEL: Record<BusinessType, string> = { retail: "Retail", services: "Services", agriculture: "Agriculture", manufacturing: "Manufacturing" };
export const RHYTHM_LABEL: Record<Rhythm, string> = { daily: "Daily", weekly: "Weekly", monthly: "Monthly" };

const STATUS_TONE: Record<HealthStatus, Tone> = { "Up to date": "positive", Slipping: "warning", Stopped: "negative", New: "brand" };
/** Worst first. */
const STATUS_RANK: Record<HealthStatus, number> = { Stopped: 0, Slipping: 1, New: 2, "Up to date": 3 };

export interface ProgrammeRow {
  id: string;
  name: string;
  /** e.g. "Manufacturing · Sizwe" */
  subtitle: string;
  status: HealthStatus;
  statusText: string;
  statusTone: Tone;
  rhythm: string;
  /** e.g. "Nov · R157 070 · 49%", or "Last recorded: week of 2 Nov" for a stopped business. */
  lastPeriod: string;
  /** Cash box plus bank. */
  cash: number;
  cashNote: { text: string; tone: Tone } | null;
  /** At most two, most important first. */
  flags: string[];
}

/** Whole rand with spaces: R157 070. */
export function rands(cents: number): string {
  const sign = cents < 0 ? "−" : "";
  return `${sign}R${Math.round(Math.abs(cents) / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ")}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const shortDay = (d: IsoDate) => formatDay(d, { day: "numeric", month: "short" });
export const percent = (share: number) => `${Math.round(share * 100)}%`;

function behindText(h: RecordKeepingHealth): string {
  const unit = h.rhythm === "daily" ? "trading day" : h.rhythm === "weekly" ? "week" : "month";
  return `${plural(h.periodsBehind, unit)} behind`;
}

export function statusText(h: RecordKeepingHealth, startedOn: IsoDate | null, today: IsoDate): string {
  switch (h.status) {
    case "Up to date":
      return "Up to date";
    case "Stopped":
      return `Stopped: nothing since ${h.caughtUpTo ? shortDay(h.caughtUpTo) : "the start"}`;
    case "New": {
      const days = startedOn ? daysBetween(startedOn, today) : 0;
      return `New: started ${days === 0 ? "today" : `${plural(days, "day")} ago`}`;
    }
    case "Slipping": {
      const behind = h.rhythm === "daily" ? h.periodsBehind >= HEALTH.daily.slippingFrom : h.periodsBehind >= HEALTH[h.rhythm].slippingFrom;
      return behind ? `Slipping: ${behindText(h)}` : `Slipping: stock last counted ${plural(h.daysSinceStockCount ?? 0, "day")} ago`;
    }
  }
}

/** "Nov" for a month, "Week of 30 Nov" for a week. */
export function periodLabel(p: RecordKeepingHealth["lastCompletePeriod"]): string {
  return p.kind === "month" ? formatDay(p.from, { month: "short" }) : `Week of ${shortDay(p.from)}`;
}

export const margin = (sales: number, profit: number) => (sales > 0 ? profit / sales : null);

/** Money still owed on each invoice, with its date (the same matching as openInvoices). */
export function owedInvoices(commands: readonly Command[]): { number: string; customer: string; date: IsoDate; amount: number }[] {
  const paid = new Map<string, number>();
  for (const c of commands) if (c.kind === "payment_received" && c.invoiceNumber) paid.set(c.invoiceNumber, (paid.get(c.invoiceNumber) ?? 0) + c.amount);
  return commands.flatMap((c) => {
    if (c.kind !== "sale" || c.paidWith !== "credit" || !c.invoiceNumber) return [];
    const amount = c.lines.reduce((t, l) => t + l.qty * l.unitPrice, 0) - (paid.get(c.invoiceNumber) ?? 0);
    return amount > 0 ? [{ number: c.invoiceNumber, customer: c.customer ?? "Customer", date: c.date, amount }] : [];
  });
}

/**
 * Invoices more than 30 days old as at the date the books are complete up to, not today: a
 * payment that arrived after that date may simply not be recorded yet.
 */
export function overdueInvoices(commands: readonly Command[], caughtUpTo: IsoDate | null, today: IsoDate) {
  const before = addDays(caughtUpTo ?? today, -FLAGS.overdueDays);
  return owedInvoices(commands).filter((i) => i.date < before);
}

/** Jobs with only one invoice (the deposit), first invoiced long enough ago to be finished. */
export function jobsNotInvoiced(commands: readonly Command[], today: IsoDate): number {
  const invoices = new Map<string, { count: number; first: IsoDate }>();
  for (const c of commands) {
    if (c.kind !== "sale" || !c.tag) continue;
    const j = invoices.get(c.tag) ?? { count: 0, first: c.date };
    invoices.set(c.tag, { count: j.count + 1, first: c.date < j.first ? c.date : j.first });
  }
  return [...invoices.values()].filter((j) => j.count === 1 && j.first <= addDays(today, -FLAGS.jobDays)).length;
}

/** The latest cash count, when it came out short. */
export function lastCashShort(commands: readonly Command[]): number | null {
  const counts = commands.filter((c) => c.kind === "cash_count");
  const last = counts.reduce<(typeof counts)[number] | null>((l, c) => (!l || c.date >= l.date ? c : l), null);
  return last && last.kind === "cash_count" && last.counted < last.expected ? last.expected - last.counted : null;
}

export function programmeRow(h: RecordKeepingHealth, s: BooksSnapshot): ProgrammeRow {
  const { business: b, commands, today } = s;
  const startedOn = commands.reduce<IsoDate | null>((min, c) => (min === null || c.date < min ? c.date : min), null);
  const p = h.lastCompletePeriod;
  const m = margin(p.sales, p.profit);
  const lastPeriod =
    h.status === "Stopped"
      ? `Last recorded: week of ${h.caughtUpTo ? shortDay(weekStart(h.caughtUpTo)) : "—"}`
      : `${periodLabel(p)} · ${rands(p.sales)}${m === null ? "" : ` · ${percent(m)}`}`;

  const { cashBox, bank } = positions(s.book.entries);
  const cashNote =
    h.status === "Stopped"
      ? { text: "Records out of date", tone: "muted" as const }
      : h.monthsOfCashLeft !== null && h.monthsOfCashLeft < FLAGS.monthsOfCashLeft
        ? { text: `${h.monthsOfCashLeft.toFixed(1)} months left`, tone: "negative" as const }
        : null;

  const flags: string[] = [];
  const short = lastCashShort(commands);
  if (short) flags.push(`Cash short ${rands(short)} at last count`);
  if (b.tagKind === "job") {
    const jobs = jobsNotInvoiced(commands, today);
    if (jobs) flags.push(`${plural(jobs, "finished job")} not invoiced`);
  }
  const top = h.largestCustomerShare;
  if (top && top.share >= FLAGS.customerShare) flags.push(`${percent(top.share)} of sales from ${top.name}`);

  return {
    id: b.id,
    name: b.name,
    subtitle: `${TYPE_LABEL[b.type]} · ${b.owner}`,
    status: h.status,
    statusText: statusText(h, startedOn, today),
    statusTone: STATUS_TONE[h.status],
    rhythm: RHYTHM_LABEL[b.rhythm],
    lastPeriod,
    cash: cashBox + bank,
    cashNote,
    flags: flags.slice(0, FLAGS.maxFlags),
  };
}

/** Worst status first; within a status, furthest behind first. */
export function byWorstFirst(a: { row: ProgrammeRow; health: RecordKeepingHealth }, b: { row: ProgrammeRow; health: RecordKeepingHealth }): number {
  return STATUS_RANK[a.row.status] - STATUS_RANK[b.row.status] || b.health.periodsBehind - a.health.periodsBehind || a.row.name.localeCompare(b.row.name);
}

export interface BusinessPanel {
  sharedBy: string;
  /** Plain sentences about the books. */
  health: string[];
  period: { label: string; sales: number; profit: number; margin: number | null; topTags: { tag: string; sales: number }[] };
  owedToYou: number;
  overdue: number;
}

export function businessPanel(h: RecordKeepingHealth, s: BooksSnapshot): BusinessPanel {
  const b = s.business;
  const sentences: string[] = [];
  sentences.push(h.caughtUpTo ? `Books complete up to ${shortDay(h.caughtUpTo)}` : "Nothing recorded yet");
  if (h.lastEntryRecordedAt) sentences.push(`Last recorded on ${shortDay(h.lastEntryRecordedAt.slice(0, 10))}`);
  if (h.daysSinceStockCount !== null) sentences.push(h.daysSinceStockCount === 0 ? "Stock counted today" : `Last stock count ${plural(h.daysSinceStockCount, "day")} ago`);
  sentences.push(`Usually catches up ${b.rhythm}`);
  if (b.rhythm === "daily" && h.backdatedShareThisMonth !== null) sentences.push(`${percent(h.backdatedShareThisMonth)} of this month's entries were back-dated`);

  const p = h.lastCompletePeriod;
  const topTags = b.tagKind
    ? profitByTag(s.book.entries, { from: p.from, to: p.to })
        .rows.filter((r) => r.tag !== NOT_TAGGED && r.sales > 0)
        .slice(0, 3)
        .map((r) => ({ tag: r.tag, sales: r.sales }))
    : [];
  const overdue = overdueInvoices(s.commands, h.caughtUpTo, s.today);
  return {
    sharedBy: b.owner,
    health: sentences,
    period: { label: p.kind === "month" ? formatDay(p.from, { month: "long", year: "numeric" }) : periodLabel(p), sales: p.sales, profit: p.profit, margin: margin(p.sales, p.profit), topTags },
    owedToYou: positions(s.book.entries).owedToYou,
    overdue: overdue.reduce((t, i) => t + i.amount, 0),
  };
}
