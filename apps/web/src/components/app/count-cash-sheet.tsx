"use client";

import { positions } from "@app/ledger";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { newId } from "@/books/ids";
import { useBooks } from "@/books/store";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";
import { MoneyInput, parseRand } from "./inputs";
import { Amount, Panel } from "./screen";
import { SHEET_HANDLE, SHEET_OR_DIALOG } from "./sheet-style";

/**
 * Count the cash box: type what is there, see the difference from the books, save it.
 * The difference is posted to Cash short or over (a cash_count), so the cash box matches again.
 * A count that matches is saved too, as a check with no journal entry.
 */
export function CountCashSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { snapshot, execute } = useBooks();
  const router = useRouter();
  const [text, setText] = useState("");
  if (!snapshot) return null;

  const expected = positions(snapshot.book.entries).cashBox;
  // An empty cash box ("0" or "R0.00") is a real count too.
  const counted = parseRand(text) ?? (/^\s*R?\s*0+([.,]0+)?\s*$/i.test(text) ? 0 : null);
  const diff = counted === null ? null : counted - expected;
  const close = (o: boolean) => {
    onOpenChange(o);
    if (!o) setText("");
  };

  function save() {
    if (counted === null || diff === null) return;
    const id = newId();
    const r = execute({ kind: "cash_count", id, date: snapshot!.today, expected, counted });
    if (!r.ok) {
      toast.error(r.message);
      return;
    }
    close(false);
    // A count that matches is still recorded: it shows the owner checked, and clears the nudge.
    if (diff === 0) {
      toast.success("Cash matches. Count recorded.");
      return;
    }
    toast.success("Saved", { description: diff < 0 ? `${money(-diff)} short, now in your books.` : `${money(diff)} extra, now in your books.`, action: { label: "See it in the books", onClick: () => router.push(`/accountant?entry=${id}`) } });
  }

  return (
    <Sheet open={open} onOpenChange={close}>
      <SheetContent side="bottom" showCloseButton={false} onOpenAutoFocus={(e) => e.preventDefault()} className={cn(SHEET_OR_DIALOG, "gap-4")}>
        <span aria-hidden className={SHEET_HANDLE} />
        <SheetHeader className="gap-1 p-0">
          <SheetTitle className="text-[22px] font-semibold tracking-[-0.02em]">Count cash</SheetTitle>
          <SheetDescription className="text-[15px] text-ink-muted">Count the notes and coins in the cash box.</SheetDescription>
        </SheetHeader>
        <Panel className="flex items-center justify-between gap-3 px-4 py-3.5">
          <span className="text-[15px] text-ink-muted">Your books expect</span>
          <Amount cents={expected} className="text-[22px]" />
        </Panel>
        <MoneyInput label="How much is in the cash box?" value={text} onChange={setText} />
        <p aria-live="polite" className={cn("min-h-6 px-1 text-[15px] font-semibold", diff === null ? "text-ink-muted" : diff < 0 ? "text-negative" : diff > 0 ? "text-positive" : "text-ink")}>
          {diff === null ? "" : diff === 0 ? "Matches your books" : diff < 0 ? `${money(-diff)} short` : `${money(diff)} extra`}
        </p>
        <div className="flex flex-col gap-2">
          <Button size="primary" disabled={counted === null} onClick={save}>
            Save count
          </Button>
          <Button variant="tertiary" size="touch" onClick={() => close(false)}>
            Cancel
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
