import { ACC, expenseCategory, type AccountCode, type ExpenseCategoryId } from "./accounts";
import { assertIsoDate, type IsoDate, type IsoMonth } from "./dates";
import { LedgerError } from "./errors";
import {
  applyMovement,
  costOfIssue,
  emptyLevel,
  unitCost,
  type Item,
  type StockLevel,
  type StockMovement,
} from "./inventory";
import { assertPeriodOpen, cr, dr, makeEntry, type JournalEntry, type JournalLine } from "./journal";
import { assertCents, sumCents, times, type Cents } from "./money";

/**
 * Commands are what the user does in plain language. `post()` turns each command
 * into one balanced journal entry plus any stock movements. Every command carries
 * a client-generated `id`, which becomes the entry id (idempotency key).
 */

export type PaymentMethod = "cash" | "card" | "eft" | "credit";
export type MoneyPlace = "cash" | "bank";

export interface SaleLine {
  /** Set for items from the catalogue. Free-text lines have no item. */
  itemId?: string;
  description: string;
  qty: number;
  unitPrice: Cents;
}

export interface RecordSale {
  kind: "sale";
  id: string;
  date: IsoDate;
  lines: SaleLine[];
  /** "credit" means the customer pays later (an invoice). */
  paidWith: PaymentMethod;
  customer?: string;
  invoiceNumber?: string;
  /** What the sale was for: a job, a channel or a crop. Carried onto every journal line. */
  tag?: string;
}

export interface ReceivePayment {
  kind: "payment_received";
  id: string;
  date: IsoDate;
  amount: Cents;
  into: MoneyPlace;
  customer?: string;
  invoiceNumber?: string;
}

export interface StockPurchaseLine {
  itemId: string;
  qty: number;
  cost: Cents;
}

export interface RecordExpense {
  kind: "expense";
  id: string;
  date: IsoDate;
  amount: Cents;
  category: ExpenseCategoryId;
  /**
   * "own" means the owner paid from their own pocket: the business now owes them.
   * "credit" means the supplier is paid later: the business owes the supplier.
   */
  paidFrom: MoneyPlace | "own" | "credit";
  supplier?: string;
  /** Required when category is "stock"; costs must add up to `amount`. */
  stockLines?: StockPurchaseLine[];
  /** What the expense was for: a job, a channel or a crop. Carried onto every journal line. */
  tag?: string;
}

/** Pay a supplier for something bought earlier on credit. */
export interface PaySupplier {
  kind: "payment_made";
  id: string;
  date: IsoDate;
  amount: Cents;
  from: MoneyPlace;
  supplier: string;
}

export type StockShortReason = "lost" | "shop_use" | "own_use" | "production" | "used";

/** Where each kind of shortfall is expensed (or, for own use, charged to the owner). */
const SHORT_ACCOUNT: Record<StockShortReason, AccountCode> = {
  lost: ACC.stockAdjustments,
  shop_use: ACC.consumables,
  own_use: ACC.ownerLoan,
  production: ACC.costOfSales,
  used: ACC.costOfSales,
};

const SHORT_MEMO: Record<StockShortReason, string> = {
  lost: "Stock lost",
  shop_use: "Used in the shop",
  own_use: "Taken for own use",
  production: "Stock used",
  used: "Stock used",
};

export interface RecordStockCount {
  kind: "stock_count";
  id: string;
  date: IsoDate;
  /**
   * `reason` applies when there is less than recorded: "lost" (default), "shop_use" (used up
   * in the business), "own_use" (taken by the owner) or "production" (e.g. ingredients cooked,
   * so cost of sales). "used" is the older name for "production".
   */
  counts: { itemId: string; counted: number; reason?: StockShortReason }[];
}

export interface Transfer {
  kind: "transfer";
  id: string;
  date: IsoDate;
  amount: Cents;
  from: MoneyPlace;
  to: MoneyPlace;
}

export interface OwnerContribution {
  kind: "owner_contribution";
  id: string;
  date: IsoDate;
  amount: Cents;
  into: MoneyPlace;
  /** "loan": the owner lends it to the business (2100 Shareholder loan); default is capital (3000). */
  as?: "capital" | "loan";
}

/** Money in that isn't from selling, e.g. interest from the bank. */
export interface OtherIncome {
  kind: "other_income";
  id: string;
  date: IsoDate;
  amount: Cents;
  into: MoneyPlace;
  description?: string;
}

/** The owner takes money out of the business for themselves (not a business expense). */
export interface OwnerDrawing {
  kind: "owner_drawing";
  id: string;
  date: IsoDate;
  amount: Cents;
  from: MoneyPlace;
}

/**
 * Counting the cash box. `expected` is what the books say should be there (the screen shows
 * it before the count); the difference is posted to Cash short or over. A count that matches
 * posts nothing but is still a recorded check.
 */
export interface CashCount {
  kind: "cash_count";
  id: string;
  date: IsoDate;
  expected: Cents;
  counted: Cents;
}

export interface OpeningBalances {
  kind: "opening_balance";
  id: string;
  date: IsoDate;
  cashBox: Cents;
  bank: Cents;
  stock: StockPurchaseLine[];
}

export type Command =
  | RecordSale
  | ReceivePayment
  | PaySupplier
  | RecordExpense
  | RecordStockCount
  | Transfer
  | OwnerContribution
  | OwnerDrawing
  | OtherIncome
  | CashCount
  | OpeningBalances;

export interface PostingContext {
  items: ReadonlyMap<string, Item>;
  levels: ReadonlyMap<string, StockLevel>;
  closedThrough?: IsoMonth;
}

export interface PostingResult {
  entry: JournalEntry | null;
  movements: StockMovement[];
}

const PLACE_ACCOUNT: Record<MoneyPlace, AccountCode> = { cash: ACC.cashBox, bank: ACC.bank };

function paymentAccount(method: PaymentMethod): AccountCode {
  switch (method) {
    case "cash":
      return ACC.cashBox;
    case "card":
    case "eft":
      return ACC.bank;
    case "credit":
      return ACC.debtors;
  }
}

function positive(amount: Cents, label: string): void {
  assertCents(amount, label);
  if (amount <= 0) throw new LedgerError(`${label} must be more than zero`);
}

function wholePositive(qty: number, label: string): void {
  if (!Number.isSafeInteger(qty) || qty <= 0) throw new LedgerError(`${label} must be a whole number above zero`);
}

/** Tracks stock levels while one command is being posted, so repeated items are costed correctly. */
class LevelTracker {
  private readonly working = new Map<string, StockLevel>();
  constructor(private readonly base: ReadonlyMap<string, StockLevel>) {}
  get(itemId: string): StockLevel {
    return this.working.get(itemId) ?? this.base.get(itemId) ?? emptyLevel(itemId);
  }
  apply(m: StockMovement): void {
    this.working.set(m.itemId, applyMovement(this.get(m.itemId), m));
  }
}

const MAX_TAG_LENGTH = 60;

/** Copies a command's tag onto every line, so reports can group by what the money was for. */
function tagged(lines: JournalLine[], tag: string | undefined): JournalLine[] {
  const t = tag?.trim();
  if (!t) return lines;
  if (t.length > MAX_TAG_LENGTH) throw new LedgerError(`Keep "what it's for" under ${MAX_TAG_LENGTH} characters`);
  return lines.map((l) => ({ ...l, tag: t }));
}

function stockItem(ctx: PostingContext, itemId: string): Item {
  const item = ctx.items.get(itemId);
  if (!item) throw new LedgerError(`Unknown item ${itemId}`);
  return item;
}

export function post(cmd: Command, ctx: PostingContext): PostingResult {
  assertIsoDate(cmd.date, "date");
  assertPeriodOpen(cmd.date, ctx.closedThrough);
  switch (cmd.kind) {
    case "sale":
      return postSale(cmd, ctx);
    case "payment_received":
      return postPayment(cmd);
    case "payment_made":
      return postSupplierPayment(cmd);
    case "expense":
      return postExpense(cmd, ctx);
    case "stock_count":
      return postStockCount(cmd, ctx);
    case "transfer":
      return postTransfer(cmd);
    case "owner_contribution":
      return postContribution(cmd);
    case "owner_drawing":
      return postDrawing(cmd);
    case "other_income":
      return postOtherIncome(cmd);
    case "cash_count":
      return postCashCount(cmd);
    case "opening_balance":
      return postOpening(cmd, ctx);
  }
}

function postSale(cmd: RecordSale, ctx: PostingContext): PostingResult {
  if (cmd.lines.length === 0) throw new LedgerError("A sale needs at least one line");
  if (cmd.paidWith === "credit" && !cmd.customer) {
    throw new LedgerError("Say who owes the money when they pay later");
  }
  const tracker = new LevelTracker(ctx.levels);
  const movements: StockMovement[] = [];
  const lineTotals: Cents[] = [];
  let cost = 0;

  cmd.lines.forEach((line, i) => {
    wholePositive(line.qty, "Quantity");
    assertCents(line.unitPrice, "Price");
    if (line.unitPrice < 0) throw new LedgerError("Price cannot be negative");
    lineTotals.push(times(line.unitPrice, line.qty));
    if (!line.itemId) return;
    const item = stockItem(ctx, line.itemId);
    if (item.kind !== "stock") return;
    const issueCost = costOfIssue(tracker.get(item.id), line.qty);
    const m: StockMovement = {
      id: `${cmd.id}:${i}`,
      itemId: item.id,
      date: cmd.date,
      type: "sale",
      qty: -line.qty,
      cost: -issueCost,
      entryId: cmd.id,
    };
    tracker.apply(m);
    movements.push(m);
    cost += issueCost;
  });

  const total = sumCents(lineTotals);
  positive(total, "Sale total");
  const who = cmd.customer ? ` to ${cmd.customer}` : "";
  // TODO: a deposit invoiced before the job is done is posted as a sale for now. Strictly it is
  // money held for the customer (a liability) until the work is delivered. Adrian to confirm.
  const entry = makeEntry({
    id: cmd.id,
    date: cmd.date,
    memo: cmd.invoiceNumber ? `Invoice ${cmd.invoiceNumber}${who}` : `Sale${who}`,
    source: { type: "sale", ...(cmd.invoiceNumber ? { ref: cmd.invoiceNumber } : {}) },
    lines: tagged(
      [dr(paymentAccount(cmd.paidWith), total), cr(ACC.sales, total), dr(ACC.costOfSales, cost), cr(ACC.stock, cost)],
      cmd.tag,
    ),
  });
  return { entry, movements };
}

function postPayment(cmd: ReceivePayment): PostingResult {
  positive(cmd.amount, "Payment");
  const entry = makeEntry({
    id: cmd.id,
    date: cmd.date,
    memo: `Payment received${cmd.customer ? ` from ${cmd.customer}` : ""}`,
    source: { type: "payment_received", ...(cmd.invoiceNumber ? { ref: cmd.invoiceNumber } : {}) },
    lines: [dr(PLACE_ACCOUNT[cmd.into], cmd.amount), cr(ACC.debtors, cmd.amount)],
  });
  return { entry, movements: [] };
}

function postSupplierPayment(cmd: PaySupplier): PostingResult {
  positive(cmd.amount, "Payment");
  if (!cmd.supplier?.trim()) throw new LedgerError("Say which supplier you paid");
  const entry = makeEntry({
    id: cmd.id,
    date: cmd.date,
    memo: `Paid ${cmd.supplier.trim()}`,
    source: { type: "payment_made", ref: cmd.supplier.trim() },
    lines: [dr(ACC.creditors, cmd.amount), cr(PLACE_ACCOUNT[cmd.from], cmd.amount)],
  });
  return { entry, movements: [] };
}

function expenseCreditAccount(paidFrom: RecordExpense["paidFrom"]): AccountCode {
  if (paidFrom === "own") return ACC.ownerLoan;
  if (paidFrom === "credit") return ACC.creditors;
  return PLACE_ACCOUNT[paidFrom];
}

function postExpense(cmd: RecordExpense, ctx: PostingContext): PostingResult {
  positive(cmd.amount, "Amount");
  if (cmd.paidFrom === "credit" && !cmd.supplier?.trim()) {
    throw new LedgerError("Say which supplier you will pay later");
  }
  const credit = expenseCreditAccount(cmd.paidFrom);
  const category = expenseCategory(cmd.category);
  const movements: StockMovement[] = [];
  const debitLines: JournalLine[] = [];

  if (cmd.category === "stock") {
    const lines = cmd.stockLines ?? [];
    if (lines.length === 0) throw new LedgerError("Say which stock items were bought");
    const linesTotal = sumCents(lines.map((l) => l.cost));
    if (linesTotal !== cmd.amount) {
      throw new LedgerError(`Stock lines add up to ${linesTotal} cents but the slip total is ${cmd.amount}`);
    }
    const tracker = new LevelTracker(ctx.levels);
    let trueUp = 0;
    lines.forEach((l, i) => {
      const item = stockItem(ctx, l.itemId);
      if (item.kind !== "stock") throw new LedgerError(`${item.name} is not a stock item`);
      wholePositive(l.qty, "Quantity");
      positive(l.cost, "Line cost");
      const before = tracker.get(item.id);
      const purchase: StockMovement = {
        id: `${cmd.id}:${i}`,
        itemId: item.id,
        date: cmd.date,
        type: "purchase",
        qty: l.qty,
        cost: l.cost,
        entryId: cmd.id,
      };
      tracker.apply(purchase);
      movements.push(purchase);
      // Units sold before this purchase was recorded were costed at an estimate.
      // Now that the real cost is known, move the difference into cost of sales.
      if (before.qty < 0) {
        const backlog = Math.min(l.qty, -before.qty);
        const actual = Math.round((l.cost * backlog) / l.qty);
        const estimated = Math.round((-before.cost * backlog) / -before.qty);
        const adjustment = actual - estimated;
        if (adjustment !== 0) {
          const m: StockMovement = {
            id: `${cmd.id}:${i}:true-up`,
            itemId: item.id,
            date: cmd.date,
            type: "purchase",
            qty: 0,
            cost: -adjustment,
            entryId: cmd.id,
          };
          tracker.apply(m);
          movements.push(m);
          trueUp += adjustment;
        }
      }
    });
    debitLines.push(dr(ACC.stock, cmd.amount));
    if (trueUp > 0) debitLines.push(dr(ACC.costOfSales, trueUp, "Cost of earlier sales updated"), cr(ACC.stock, trueUp));
    if (trueUp < 0) debitLines.push(dr(ACC.stock, -trueUp), cr(ACC.costOfSales, -trueUp, "Cost of earlier sales updated"));
  } else {
    if (cmd.stockLines?.length) throw new LedgerError("Only stock purchases can add to stock");
    debitLines.push(dr(category.account, cmd.amount));
  }

  const entry = makeEntry({
    id: cmd.id,
    date: cmd.date,
    memo: `${category.label}${cmd.supplier ? ` from ${cmd.supplier}` : ""}${cmd.paidFrom === "own" ? " (paid by owner)" : ""}${cmd.paidFrom === "credit" ? " (pay later)" : ""}`,
    source: { type: "expense", ...(cmd.paidFrom === "credit" && cmd.supplier ? { ref: cmd.supplier.trim() } : {}) },
    lines: tagged([...debitLines, cr(credit, cmd.amount)], cmd.tag),
  });
  return { entry, movements };
}

function postStockCount(cmd: RecordStockCount, ctx: PostingContext): PostingResult {
  const movements: StockMovement[] = [];
  /** Cost taken out of stock per reason; a find (negative cost) goes against "lost". */
  const out = new Map<StockShortReason, number>();
  const seen = new Set<string>();
  cmd.counts.forEach((c, i) => {
    if (seen.has(c.itemId)) throw new LedgerError("Each item can only be counted once per count");
    seen.add(c.itemId);
    const item = stockItem(ctx, c.itemId);
    if (item.kind !== "stock") throw new LedgerError(`${item.name} is not a stock item and cannot be counted`);
    if (!Number.isSafeInteger(c.counted) || c.counted < 0) {
      throw new LedgerError("Counted quantity must be a whole number, zero or more");
    }
    const level = ctx.levels.get(item.id) ?? emptyLevel(item.id);
    const diff = c.counted - level.qty;
    if (diff === 0) return;
    // Losses take average cost out. Gains are valued so the result is exactly counted × unit cost.
    const cost =
      diff < 0
        ? -costOfIssue(level, -diff)
        : level.qty > 0
          ? diff * unitCost(level)
          : c.counted * unitCost(level) - level.cost;
    movements.push({
      id: `${cmd.id}:${i}`,
      itemId: item.id,
      date: cmd.date,
      type: "count_adjustment",
      qty: diff,
      cost,
      entryId: cmd.id,
    });
    // Extra stock found is credited against stock losses whatever reason was picked.
    const reason: StockShortReason = diff < 0 ? (c.reason ?? "lost") : "lost";
    out.set(reason, (out.get(reason) ?? 0) - cost);
  });
  const totals = [...out].filter(([, amount]) => amount !== 0);
  if (!totals.length) return { entry: null, movements };
  const lines: JournalLine[] = totals.map(([reason, amount]) =>
    amount > 0 ? dr(SHORT_ACCOUNT[reason], amount, SHORT_MEMO[reason]) : cr(SHORT_ACCOUNT[reason], -amount, "Extra stock found"),
  );
  const net = totals.reduce((t, [, amount]) => t + amount, 0);
  if (net > 0) lines.push(cr(ACC.stock, net));
  if (net < 0) lines.push(dr(ACC.stock, -net));
  const main = totals.reduce((a, b) => (b[1] > a[1] ? b : a));
  const entry = makeEntry({
    id: cmd.id,
    date: cmd.date,
    memo: main[1] > 0 ? `Stock count: ${SHORT_MEMO[main[0]].toLowerCase()}` : "Stock count: extra stock found",
    source: { type: "stock_count" },
    lines,
  });
  return { entry, movements };
}

function postTransfer(cmd: Transfer): PostingResult {
  positive(cmd.amount, "Amount");
  if (cmd.from === cmd.to) throw new LedgerError("Transfer needs two different places");
  const entry = makeEntry({
    id: cmd.id,
    date: cmd.date,
    memo: cmd.to === "bank" ? "Cash deposited at the bank" : "Cash drawn from the bank",
    source: { type: "transfer" },
    lines: [dr(PLACE_ACCOUNT[cmd.to], cmd.amount), cr(PLACE_ACCOUNT[cmd.from], cmd.amount)],
  });
  return { entry, movements: [] };
}

function postContribution(cmd: OwnerContribution): PostingResult {
  positive(cmd.amount, "Amount");
  const entry = makeEntry({
    id: cmd.id,
    date: cmd.date,
    memo: cmd.as === "loan" ? "Owner lent the business money" : "Owner put money into the business",
    source: { type: "owner_contribution" },
    lines: [dr(PLACE_ACCOUNT[cmd.into], cmd.amount), cr(cmd.as === "loan" ? ACC.ownerLoan : ACC.capital, cmd.amount)],
  });
  return { entry, movements: [] };
}

function postOtherIncome(cmd: OtherIncome): PostingResult {
  positive(cmd.amount, "Amount");
  const entry = makeEntry({
    id: cmd.id,
    date: cmd.date,
    memo: cmd.description?.trim() || "Other money in",
    source: { type: "other_income" },
    lines: [dr(PLACE_ACCOUNT[cmd.into], cmd.amount), cr(ACC.otherIncome, cmd.amount)],
  });
  return { entry, movements: [] };
}

function postCashCount(cmd: CashCount): PostingResult {
  assertCents(cmd.expected, "Expected cash");
  assertCents(cmd.counted, "Counted cash");
  if (cmd.counted < 0) throw new LedgerError("Counted cash cannot be negative");
  const diff = cmd.counted - cmd.expected;
  // A count that matches is still a check worth keeping: the command is recorded, with no entry.
  if (diff === 0) return { entry: null, movements: [] };
  const short = diff < 0;
  const entry = makeEntry({
    id: cmd.id,
    date: cmd.date,
    memo: short ? "Cash count: cash short" : "Cash count: extra cash found",
    source: { type: "cash_count" },
    lines: short
      ? [dr(ACC.cashShortages, -diff, "Cash short"), cr(ACC.cashBox, -diff)]
      : [dr(ACC.cashBox, diff), cr(ACC.cashShortages, diff, "Extra cash found")],
  });
  return { entry, movements: [] };
}

function postDrawing(cmd: OwnerDrawing): PostingResult {
  positive(cmd.amount, "Amount");
  const entry = makeEntry({
    id: cmd.id,
    date: cmd.date,
    memo: "Owner took money out",
    source: { type: "owner_drawing" },
    // Against the shareholder loan: the business repays what it owes the owner, or the owner ends up owing it.
    lines: [dr(ACC.ownerLoan, cmd.amount), cr(PLACE_ACCOUNT[cmd.from], cmd.amount)],
  });
  return { entry, movements: [] };
}

function postOpening(cmd: OpeningBalances, ctx: PostingContext): PostingResult {
  assertCents(cmd.cashBox, "Cash box");
  assertCents(cmd.bank, "Bank");
  if (cmd.cashBox < 0 || cmd.bank < 0) throw new LedgerError("Opening balances cannot be negative");
  const movements: StockMovement[] = cmd.stock.map((l, i) => {
    const item = stockItem(ctx, l.itemId);
    if (item.kind !== "stock") throw new LedgerError(`${item.name} is not a stock item`);
    wholePositive(l.qty, "Quantity");
    assertCents(l.cost, "Cost");
    return {
      id: `${cmd.id}:${i}`,
      itemId: item.id,
      date: cmd.date,
      type: "opening",
      qty: l.qty,
      cost: l.cost,
      entryId: cmd.id,
    };
  });
  const stockValue = sumCents(movements.map((m) => m.cost));
  const total = cmd.cashBox + cmd.bank + stockValue;
  positive(total, "Opening balances");
  const entry = makeEntry({
    id: cmd.id,
    date: cmd.date,
    memo: "Opening balances",
    source: { type: "opening_balance" },
    lines: [
      dr(ACC.cashBox, cmd.cashBox),
      dr(ACC.bank, cmd.bank),
      dr(ACC.stock, stockValue),
      cr(ACC.capital, total),
    ],
  });
  return { entry, movements };
}
