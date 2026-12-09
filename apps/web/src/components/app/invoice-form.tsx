"use client";

import { ACC, type Command, type SaleLine } from "@app/ledger";
import { Tag, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { effectOn, invoiceText, whatsAppLink } from "@/books/describe";
import { newId } from "@/books/ids";
import { nextInvoiceNumber, stockRows } from "@/books/selectors";
import { useBooks } from "@/books/store";
import { useConfirmedAction } from "@/components/app/confirm";
import { isEmail, MoneyInput, parseRand, TextInput } from "@/components/app/inputs";
import { BasketLines, BasketProfit, BasketTotal, useLineItems } from "@/components/app/line-items";
import { usePrefill } from "@/components/app/prefill";
import { FormActions, InfoStrip, Loading, Panel, Screen, STROKE } from "@/components/app/screen";
import { money } from "@/lib/format";

/** An invoice for a customer who pays later, with one line per stock item. */
export function InvoiceForm() {
  const { snapshot, check, sheet } = useConfirmedAction();
  const { preview } = useBooks();
  // A "ready to bill" nudge opens this for a job: /invoice?customer=…&tag=Job 014 – …
  const prefill = usePrefill();
  const tag = prefill.get("tag")?.trim() || null;
  const [customer, setCustomer] = useState(() => prefill.get("customer") ?? "");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  // Work on a job isn't a stock item: one line with a description and an amount.
  const [workText, setWorkText] = useState(() => (tag ? `Balance on completion: ${tag.replace(/^Job \d+ – /, "")}` : ""));
  const [workAmountText, setWorkAmountText] = useState("");

  const rows = useMemo(() => (snapshot ? stockRows(snapshot) : []), [snapshot]);
  const basket = useLineItems(rows);
  if (!snapshot) return <Loading />;
  const invoiceNumber = nextInvoiceNumber(snapshot);

  const { priced, unpriced, overStock } = basket;
  const workAmount = tag ? parseRand(workAmountText) : null;
  const workLines: SaleLine[] = workAmount ? [{ description: workText.trim() || tag!, qty: 1, unitPrice: workAmount }] : [];
  const sendTo = email.trim();
  const badEmail = sendTo !== "" && !isEmail(sendTo);
  const missing = !priced.length && !workLines.length
    ? tag
      ? "Type the amount to invoice"
      : "Add what you are invoicing"
    : unpriced
      ? `Type the price for ${unpriced.item.name}`
      : overStock
        ? `Only ${overStock.item.qty} ${overStock.item.name} in stock`
      : !customer.trim()
        ? "Say who will pay"
        : badEmail
          ? "Check the email address"
          : null;

  const cmd: Command | null =
    (priced.length || workLines.length) && !unpriced
      ? {
          kind: "sale",
          id: "invoice-preview",
          date: snapshot.today,
          paidWith: "credit",
          lines: [...workLines, ...basket.saleLines()],
          customer: customer.trim() || "Customer",
          invoiceNumber,
          ...(tag ? { tag } : {}),
        }
      : null;
  const p = cmd ? preview(cmd) : null;
  const cost = p?.ok ? effectOn(p.result.entry, ACC.costOfSales) : 0;

  return (
    <Screen
      records
      title={`Invoice ${invoiceNumber}`}
      back="/"
      width="form"
      footer={
        <FormActions
          hint={missing}
          cancelHref="/"
          label="Review invoice"
          disabled={!!missing}
          onClick={() =>
            cmd &&
            !missing &&
            check(
              { ...cmd, id: newId() } as Command,
              {
                whatsApp: whatsAppLink(phone, invoiceText(cmd, snapshot.business.name)),
                ...(sendTo
                  ? {
                    saveLabel: "Save and send invoice",
                    // Sending isn't built yet: show what it will look like, and say so.
                    toast: { title: `Invoice ${invoiceNumber} sent`, description: `To ${sendTo}. Email is coming soon: nothing was sent yet.` },
                    }
                  : {}),
              },
            )
          }
        />
      }
    >
      {tag && (
        <Panel className="flex items-center gap-2.5 px-3.5 py-3 text-[15px]">
          <Tag className="size-[18px] shrink-0 text-brand" strokeWidth={STROKE} aria-hidden />
          <span className="text-ink-muted">For</span>
          <span className="min-w-0 font-semibold">{tag}</span>
        </Panel>
      )}
      <TextInput label="Who will pay?" value={customer} onChange={setCustomer} placeholder="Customer name" />
      <TextInput label="WhatsApp number" type="tel" value={phone} onChange={setPhone} placeholder="e.g. 082 123 4567" hint="Optional. Leave it empty to pick the chat in WhatsApp." />
      <TextInput label="Customer email" type="email" value={email} onChange={setEmail} placeholder="name@example.co.za" hint="Optional. We'll email them the invoice." />

      {tag && (
        <>
          <TextInput label="What is it for?" value={workText} onChange={setWorkText} />
          <MoneyInput label="Amount" value={workAmountText} onChange={setWorkAmountText} />
        </>
      )}
      {priced.length > 0 && <BasketTotal basket={basket} />}
      {(!tag || rows.length > 0) && <BasketLines basket={basket} label="On this invoice" emptyLabel={tag ? "Add stock items too?" : "What are you invoicing?"} />}
      {priced.length > 0 && <BasketProfit basket={basket} cost={cost} noun="invoice" />}
      {(priced.length > 0 || workLines.length > 0) && (
        <InfoStrip icon={Wallet}>
          {workLines.length && !priced.length ? `${money(workAmount!)} added` : "Added"} to what {customer.trim() || "the customer"} owes you
        </InfoStrip>
      )}
      {sheet}
    </Screen>
  );
}
