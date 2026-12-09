import type { Summary } from "@/books/summary";
import { cn } from "@/lib/utils";

/** The summary as a plain message bubble: no app logos or borrowed chat styling. */
export function SummaryBubble({ summary, className }: { summary: Summary; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2 self-start rounded-[18px] rounded-tl-md bg-panel px-4 py-3.5 text-[15px] leading-[1.5]", className)}>
      <p className="font-semibold">{summary.greeting}</p>
      {summary.lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}
