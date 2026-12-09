import { addDays, cashFlowSummary, incomeStatement, NOT_TAGGED, positions, profitByTag, type IsoDate } from "@app/ledger";
import { formatDay, periodRange, type PeriodRange } from "./dates";
import type { RecordKeepingHealth } from "./health";
import type { Nudge } from "./nudges";
import { overdueInvoices, rands } from "./programme";
import type { BooksSnapshot } from "./store";

/**
 * The weekly (or, for a monthly business, monthly) summary: at most six short, plain lines about
 * the last full period, sent to the owner and shown to their mentor. Encouraging, never shaming,
 * and honest: if the period isn't fully recorded, it says so instead of reporting part of it.
 */

export const SUMMARY = {
  maxLines: 6,
  /** When it would be sent. A preview only: nothing is sent yet. */
  weeklySend: "Sent every Monday at 7:00",
  monthlySend: "Sent on the 1st of every month at 7:00",
} as const;

export interface Summary {
  kind: "weekly" | "monthly";
  /** "Weekly summary" or "Monthly summary". */
  title: string;
  period: PeriodRange;
  /** "Hi Thandeka, here is last week (30 Nov – 6 Dec) at Mama Tee Spaza." */
  greeting: string;
  /** At most six short lines, in order. */
  lines: string[];
  /** Greeting and lines, ready to copy or send. */
  text: string;
  sendNote: string;
  /** The figures behind the lines, or null when the period isn't fully recorded. */
  figures: { profit: number; moneyIn: number; moneyOut: number; owed: number; overdue: number; cash: number } | null;
}

const day = (d: IsoDate) => formatDay(d, { day: "numeric", month: "short" });
const longDay = (d: IsoDate) => formatDay(d, { day: "numeric", month: "long" });
const sentence = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;

/** The best performer: the top-selling item for a business without tags, otherwise the tag with the most profit. */
function bestPerformer(s: BooksSnapshot, p: PeriodRange): string | null {
  if (s.business.tagKind) {
    const best = profitByTag(s.book.entries, { from: p.from, to: p.to })
      .rows.filter((r) => r.tag !== NOT_TAGGED && r.sales > 0)
      .sort((a, b) => b.profit - a.profit)[0];
    return best ? `${best.tag} earned the most: ${rands(best.sales)} in sales.` : null;
  }
  const sold = new Map<string, number>();
  for (const c of s.commands) {
    if (c.kind !== "sale" || c.date < p.from || c.date > p.to) continue;
    for (const l of c.lines) {
      const name = (l.itemId && s.book.items.get(l.itemId)?.name) || l.description;
      sold.set(name, (sold.get(name) ?? 0) + l.qty * l.unitPrice);
    }
  }
  const [name, amount] = [...sold].sort((a, b) => b[1] - a[1])[0] ?? [];
  return name ? `${name} sold best: ${rands(amount!)}.` : null;
}

export function summaryFor(s: BooksSnapshot, h: RecordKeepingHealth, nudges: readonly Nudge[], period?: PeriodRange): Summary {
  const monthly = s.business.rhythm === "monthly";
  const p = period ?? periodRange(monthly ? "month" : "week", s.today, -1);
  const when = monthly ? `in ${formatDay(p.from, { month: "long" })}` : "last week";
  const greeting = `Hi ${s.business.owner}, here is ${monthly ? formatDay(p.from, { month: "long" }) : `last week (${day(p.from)} – ${day(p.to)})`} at ${s.business.name}.`;
  const top = nudges.find((n) => n.kind !== "celebration" && n.tip);
  const tip = top ? `Tip: ${top.tip}.` : null;
  const { cashBox, bank } = positions(s.book.entries);
  const cash = cashBox + bank;
  const base = { kind: monthly ? ("monthly" as const) : ("weekly" as const), title: monthly ? "Monthly summary" : "Weekly summary", period: p, greeting, sendNote: monthly ? SUMMARY.monthlySend : SUMMARY.weeklySend };
  const finish = (lines: (string | null)[], figures: Summary["figures"]): Summary => {
    const kept = lines.filter((l): l is string => !!l).slice(0, SUMMARY.maxLines);
    return { ...base, lines: kept, text: [greeting, ...kept].join("\n"), figures };
  };

  if (h.status === "Stopped") {
    const since = h.caughtUpTo ? ` since ${longDay(h.caughtUpTo)}` : "";
    return finish([`We haven't seen any records${since}. A 15-minute catch-up gets you back on track.`, tip], null);
  }

  // Not fully recorded: say so, rather than report part of the period as if it were all of it.
  const lastDay = [...Array(7).keys()].map((i) => addDays(p.to, -i)).find((d) => s.business.tradingDays.includes(new Date(`${d}T00:00:00Z`).getUTCDay() as never)) ?? p.to;
  if (!h.caughtUpTo || h.caughtUpTo < lastDay) {
    const upTo = h.caughtUpTo ? `Your books are complete up to ${day(h.caughtUpTo)}.` : "Your books don't have any entries yet.";
    return finish([`${upTo} Catch up the rest to see ${monthly ? `${formatDay(p.from, { month: "long" })}'s` : "last week's"} full picture.`, `Cash and bank: ${rands(cash)}.`, tip], null);
  }

  const pl = incomeStatement(s.book.entries, { from: p.from, to: p.to });
  const flow = cashFlowSummary(s.book.entries, { from: p.from, to: p.to });
  const owed = positions(s.book.entries).owedToYou;
  const overdue = overdueInvoices(s.commands, h.caughtUpTo, s.today).reduce((t, i) => t + i.amount, 0);
  const profit =
    pl.netProfit > 0
      ? sentence(`${when} you made ${rands(pl.netProfit)} profit`)
      : pl.netProfit === 0
        ? sentence(`${when} you broke even`)
        : `${sentence(`${when} costs were ${rands(-pl.netProfit)} more than sales`)} Your books show where it went.`;
  return finish(
    [
      profit,
      `Money in ${rands(flow.moneyIn)}, money out ${rands(flow.moneyOut)}.`,
      bestPerformer(s, p),
      owed > 0 ? `Customers owe you ${rands(owed)}${overdue > 0 ? `, ${rands(overdue)} of it overdue` : ""}.` : null,
      `Cash and bank: ${rands(cash)}.`,
      tip,
    ],
    { profit: pl.netProfit, moneyIn: flow.moneyIn, moneyOut: flow.moneyOut, owed, overdue, cash },
  );
}
