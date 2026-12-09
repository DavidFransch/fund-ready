"use client";

import { ACC, type Command } from "@app/ledger";
import { Fragment, useMemo, useState } from "react";
import { effectOn } from "@/books/describe";
import { newId } from "@/books/ids";
import { stockRows } from "@/books/selectors";
import { useBooks } from "@/books/store";
import { useConfirmedAction } from "@/components/app/confirm";
import { FreshOnEachVisit } from "@/components/app/fresh";
import { usePrefill } from "@/components/app/prefill";
import { RadioPills, Stepper } from "@/components/app/inputs";
import { Divider, FormActions, Loading, NightCard, Panel, Screen } from "@/components/app/screen";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

type Reason = "lost" | "shop_use" | "own_use";
const REASONS = [
  { value: "lost" as const, label: "Lost or stolen", tone: "negative" as const },
  { value: "shop_use" as const, label: "Used in the shop", tone: "brand" as const },
  { value: "own_use" as const, label: "Taken for own use", tone: "brand" as const },
];

export default function CountPage() {
  return (
    <FreshOnEachVisit>
      <CountForm />
    </FreshOnEachVisit>
  );
}

function CountForm() {
  const { check, sheet } = useConfirmedAction({ after: "/stock" });
  const { snapshot, preview } = useBooks();
  const [counted, setCounted] = useState<Record<string, number>>({});
  const [reasons, setReasons] = useState<Record<string, Reason>>({});
  // A stock-count nudge opens this for a few best sellers (/stock/count?items=a,b,c).
  const prefill = usePrefill();
  const [picked] = useState(() => prefill.get("items")?.split(",").filter(Boolean) ?? []);
  const [showAll, setShowAll] = useState(false);
  const all = useMemo(() => (snapshot ? stockRows(snapshot) : []), [snapshot]);
  if (!snapshot) return <Loading />;
  const few = all.filter((r) => picked.includes(r.id));
  const quick = few.length > 0 && !showAll;
  const rows = quick ? few : all;

  const changed = rows.filter((r) => counted[r.id] !== undefined && counted[r.id] !== r.qty);
  // Nothing different is still a count worth saving: it's recorded as a check, with no journal entry.
  const counts = changed.length ? changed : rows;
  const cmd: Command | null = counts.length
    ? { kind: "stock_count", id: "count-preview", date: snapshot.today, counts: counts.map((r) => ({ itemId: r.id, counted: counted[r.id] ?? r.qty, reason: reasons[r.id] ?? "lost" })) }
    : null;
  const p = cmd ? preview(cmd) : null;
  const entry = p?.ok ? p.result.entry : null;
  const lost = effectOn(entry, ACC.stockAdjustments);
  const shopUse = effectOn(entry, ACC.consumables);
  const ownUse = effectOn(entry, ACC.ownerLoan);
  const parts = [
    { amount: Math.max(0, lost), headline: "stock loss", note: "Recorded as stock lost or stolen", short: "lost" },
    { amount: shopUse, headline: "used in the shop", note: "Recorded as shop supplies", short: "shop use" },
    { amount: ownUse, headline: "taken for own use", note: "Charged to your shareholder loan", short: "own use" },
  ].filter((x) => x.amount > 0);

  let headline = "Everything matches";
  let note = "Nothing to record";
  if (parts.length === 1) [headline, note] = [`${money(parts[0]!.amount)} ${parts[0]!.headline}`, parts[0]!.note];
  else if (parts.length > 1) [headline, note] = [`${money(parts.reduce((t, x) => t + x.amount, 0))} short`, parts.map((x) => `${money(x.amount)} ${x.short}`).join(" · ")];
  else if (lost < 0) [headline, note] = [`${money(-lost)} extra`, "Recorded as stock found"];

  return (
    <Screen
      records
      title="Count stock"
      back="/stock"
      width="form"
      footer={
        <>
          <NightCard aria-label="Count result" className="flex items-center justify-between gap-3 rounded-[20px] px-[18px] py-4">
            <span className="flex flex-col gap-1">
              <span className="text-[13px] text-night-muted">{changed.length === 1 ? "1 item is different" : `${changed.length} items are different`}</span>
              <span className="text-[22px] font-semibold tracking-[-0.02em] whitespace-nowrap">{headline}</span>
            </span>
            <span className="max-w-[120px] text-right text-[13px] leading-snug text-night-muted">{note}</span>
          </NightCard>
          <FormActions cancelHref="/stock" label="Save count" disabled={!cmd} onClick={() => cmd && check({ ...cmd, id: newId() } as Command, changed.length ? {} : { saveLabel: "Save count", toast: { title: "Stock matches. Count recorded.", description: "Your stock is as the books say." } })} />
        </>
      }
    >
      <p className="-mt-1 px-1 text-[15px] leading-[1.45] text-ink-muted">
        {quick ? `A quick count of your ${few.length} best sellers. Change any number that is different.` : "Count what is on the shelf. Change any number that is different."}
      </p>
      <Panel className="flex flex-col">
        {rows.map((r, i) => {
          const value = counted[r.id] ?? r.qty;
          const diff = value - r.qty;
          return (
            <Fragment key={r.id}>
              {i > 0 && <Divider className="mx-0" />}
              <div className="flex flex-col gap-2.5 py-3 pr-2.5 pl-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
                    <span className="text-[15px] font-semibold">{r.name}</span>
                    <span className={cn("text-[13px]", diff === 0 ? "text-ink-muted" : diff < 0 ? "font-semibold text-negative" : "font-semibold text-positive")}>
                      {diff === 0 ? `Expected ${r.qty} · matches` : diff < 0 ? `Expected ${r.qty} · ${-diff} short` : `Expected ${r.qty} · ${diff} extra`}
                    </span>
                  </span>
                  <Stepper value={value} onChange={(v) => setCounted({ ...counted, [r.id]: v })} label={r.unit} />
                </div>
                {diff < 0 && (
                  <RadioPills label={`Why is ${r.name} short?`} options={REASONS} value={reasons[r.id] ?? "lost"} onChange={(v) => setReasons({ ...reasons, [r.id]: v })} />
                )}
              </div>
            </Fragment>
          );
        })}
      </Panel>
      {quick && (
        <button type="button" onClick={() => setShowAll(true)} className="self-start px-1 text-[15px] font-medium text-brand hover:text-brand-strong">
          Count every item ({all.length})
        </button>
      )}
      {sheet}
    </Screen>
  );
}
