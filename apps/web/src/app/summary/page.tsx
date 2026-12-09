"use client";

import { Copy, Send } from "lucide-react";
import { useMemo } from "react";
import { toast } from "sonner";
import { whatsAppLink } from "@/books/describe";
import { healthOf } from "@/books/health";
import { nudgesFor } from "@/books/nudges";
import { useBooks } from "@/books/store";
import { summaryFor } from "@/books/summary";
import { Loading, Pill, Screen, STROKE } from "@/components/app/screen";
import { SummaryBubble } from "@/components/app/summary-bubble";
import { Button } from "@/components/ui/button";

/** The owner's weekly (or monthly) summary, as it would arrive on their phone. */
export default function SummaryPage() {
  const { snapshot } = useBooks();
  const summary = useMemo(() => {
    if (!snapshot) return null;
    const h = healthOf(snapshot);
    return summaryFor(snapshot, h, nudgesFor(h, snapshot));
  }, [snapshot]);
  if (!snapshot || !summary) return <Loading />;

  async function copy() {
    try {
      await navigator.clipboard.writeText(summary!.text);
      toast.success("Copied", { description: "Paste it wherever you like." });
    } catch {
      toast.error("This browser wouldn't copy it. Select the text and copy it instead.");
    }
  }

  return (
    <Screen title={summary.title} back="/" width="form" records>
      <p className="-mt-1 flex flex-wrap items-center gap-2 px-1 text-[15px] text-ink-muted">
        {summary.sendNote}
        <Pill>Preview</Pill>
      </p>
      <SummaryBubble summary={summary} />
      <div className="grid grid-cols-2 gap-2">
        <Button size="touch" variant="outline" onClick={copy}>
          <Copy className="size-[18px]" strokeWidth={STROKE} aria-hidden /> Copy
        </Button>
        <Button asChild size="touch">
          <a href={whatsAppLink("", summary.text)} target="_blank" rel="noopener noreferrer">
            <Send className="size-[18px]" strokeWidth={STROKE} aria-hidden /> Send on WhatsApp
          </a>
        </Button>
      </div>
    </Screen>
  );
}
