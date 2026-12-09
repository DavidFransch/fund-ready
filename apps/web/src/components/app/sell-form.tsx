"use client";

import { ACC, positions, type Command, type PaymentMethod } from "@app/ledger";
import { Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { formatDay } from "@/books/dates";
import { effectOn, invoiceText, whatsAppLink } from "@/books/describe";
import { newId } from "@/books/ids";
import { backdateRange, nextInvoiceNumber, stockRows } from "@/books/selectors";
import { useBooks } from "@/books/store";
import { useConfirmedAction } from "@/components/app/confirm";
import { Chips, DateInput, isEmail, TextInput } from "@/components/app/inputs";
import { BasketLines, BasketProfit, BasketTotal, useLineItems } from "@/components/app/line-items";
import { usePrefill } from "@/components/app/prefill";
import { FormActions, InfoStrip, Loading, Screen } from "@/components/app/screen";
import { money } from "@/lib/format";

const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "eft", label: "EFT" },
  { value: "credit", label: "Later" },
];

/** "New sale": one or more stock items. Paid now gets an optional receipt; paid later becomes an invoice. */
export function SellForm() {
  const { snapshot, check, sheet } = useConfirmedAction();
  const { preview, markNoSales } = useBooks();
  const router = useRouter();
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [customer, setCustomer] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  // A catch-up nudge opens this for a missed day (/sell?date=…). Otherwise a sale is always today's.
  const prefill = usePrefill();
  const [date, setDate] = useState<string | null>(() => prefill.get("date"));

  const rows = useMemo(() => (snapshot ? stockRows(snapshot) : []), [snapshot]);
  const basket = useLineItems(rows);
  if (!snapshot) return <Loading />;

  const { priced, unpriced, overStock, total } = basket;
  const range = backdateRange(snapshot);
  const day = date && date >= range.min && date <= range.max ? date : snapshot.today;
  const paidNow = method !== null && method !== "credit";
  // Paid now: a receipt. Paid later: the sale is an invoice, numbered like those from the Invoice screen.
  const invoiceNumber = method === "credit" ? nextInvoiceNumber(snapshot) : null;
  const sendTo = method ? email.trim() : "";
  const badEmail = sendTo !== "" && !isEmail(sendTo);
  const missing = !priced.length
    ? "Choose what you sold"
    : unpriced
      ? `Type the price for ${unpriced.item.name}`
      : overStock
        ? `Only ${overStock.item.qty} ${overStock.item.name} in stock`
      : !method
        ? "Choose how they paid"
        : method === "credit" && !customer.trim()
          ? "Say who will pay later"
          : badEmail
            ? "Check the email address"
            : null;

  const cmd: Command | null =
    priced.length && !unpriced
      ? {
          kind: "sale",
          id: "sale-preview",
          date: day,
          paidWith: method ?? "cash",
          lines: basket.saleLines(),
          ...(customer.trim() ? { customer: customer.trim() } : method === "credit" ? { customer: "Customer" } : {}),
          ...(invoiceNumber ? { invoiceNumber } : {}),
        }
      : null;
  const p = cmd ? preview(cmd) : null;
  const cost = p?.ok ? effectOn(p.result.entry, ACC.costOfSales) : 0;
  const cash = positions(snapshot.book.entries).cashBox;
  const moneyNote =
    method === "cash"
      ? `Cash goes into petty cash: ${money(cash)} → ${money(cash + total)}`
      : method === "card" || method === "eft"
        ? method === "card"
          ? "Card money lands in the bank"
          : "EFT money is already in the bank. Not paid yet? Choose Later to send an invoice."
        : invoiceNumber
          ? `This becomes invoice ${invoiceNumber}, added to what ${customer.trim() || "the customer"} owes you`
          : null;

  return (
    <Screen
      records
      title="New sale"
      back="/"
      width="form"
      footer={
        <FormActions
          hint={missing}
          cancelHref="/"
          label={invoiceNumber ? "Review invoice" : "Review sale"}
          disabled={!!missing}
          onClick={() =>
            cmd &&
            !missing &&
            check(
              { ...cmd, id: newId() } as Command,
              {
                ...(invoiceNumber ? { whatsApp: whatsAppLink(phone, invoiceText(cmd, snapshot.business.name)) } : {}),
                ...(sendTo
                  ? {
                    saveLabel: invoiceNumber ? "Save and send invoice" : "Save and send receipt",
                    // Sending isn't built yet: show what it will look like, and say so.
                    toast: { title: invoiceNumber ? `Invoice ${invoiceNumber} sent` : "Receipt sent", description: `To ${sendTo}. Email is coming soon: nothing was sent yet.` },
                    }
                  : {}),
              },
            )
          }
        />
      }
    >
      <div className="flex flex-col gap-4">
        {priced.length > 0 && <BasketTotal basket={basket} />}
        <BasketLines basket={basket} label="In this sale" emptyLabel="What did you sell?" />
      </div>

      {date !== null && <DateInput label="Date of the sale" value={day} onChange={setDate} min={range.min} max={range.max} />}
      {date !== null && snapshot.business.rhythm === "daily" && (
        <button
          type="button"
          onClick={() => {
            const r = markNoSales(day);
            if (!r.ok) return toast.error(r.message);
            toast.success(`${formatDay(day, { weekday: "long", day: "numeric", month: "short" })} marked: no sales`);
            router.push("/");
          }}
          className="-mt-1 min-h-11 self-start rounded-full px-1 text-[15px] font-semibold text-brand hover:text-brand-strong"
        >
          No sales on {formatDay(day, { weekday: "long", day: "numeric", month: "short" })}
        </button>
      )}
      <Chips label="Paid with" options={METHODS} value={method} onChange={setMethod} columns={4} />
      {method === "credit" && <TextInput label="Who will pay?" value={customer} onChange={setCustomer} placeholder="Customer name" />}
      {paidNow && <TextInput label="Email a receipt" type="email" value={email} onChange={setEmail} placeholder="name@example.co.za" hint="Optional. Leave it empty if they don't want one." />}
      {invoiceNumber && <TextInput label="WhatsApp number" type="tel" value={phone} onChange={setPhone} placeholder="e.g. 082 123 4567" hint="Optional. Leave it empty to pick the chat in WhatsApp." />}
      {invoiceNumber && <TextInput label="Email the invoice" type="email" value={email} onChange={setEmail} placeholder="name@example.co.za" hint="Optional. We'll email them the invoice." />}

      {priced.length > 0 && <BasketProfit basket={basket} cost={cost} noun="sale" />}
      {priced.length > 0 && moneyNote && <InfoStrip icon={Wallet}>{moneyNote}</InfoStrip>}
      {sheet}
    </Screen>
  );
}
