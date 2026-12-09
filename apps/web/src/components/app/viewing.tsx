"use client";

import { ArrowLeft, ChevronDown, Eye } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { DEMO_BUSINESSES } from "@/books/businesses";
import { useBooks, type ViewingMode } from "@/books/store";
import { cn } from "@/lib/utils";
import { Panel, STROKE } from "./screen";

/** True while a mentor is looking: every screen is read-only. */
export function useMentor(): boolean {
  return useBooks().snapshot?.viewing === "mentor";
}

/** Renders its children only for the owner: hides anything that would change the books. */
export function OwnerOnly({ children }: { children: React.ReactNode }) {
  return useMentor() ? null : <>{children}</>;
}

// Mentor mode opens on the programme. Set when a mentor opens a business's books, so Home
// shows them instead; a fresh page load starts on the programme again.
let booksOpened = false;
export const markBooksOpened = () => {
  booksOpened = true;
};

/** On Home: a mentor who hasn't opened a business yet is sent to the programme. */
export function useMentorLanding() {
  const mentor = useMentor();
  const router = useRouter();
  useEffect(() => {
    if (mentor && !booksOpened) router.replace("/programme");
  }, [mentor, router]);
  return mentor && !booksOpened;
}

const MODES: { value: ViewingMode; label: string }[] = [
  { value: "owner", label: "Owner" },
  { value: "mentor", label: "Mentor" },
];

/** "Viewing as: Owner / Mentor". Owner records; Mentor sees the programme, read-only. */
export function ViewingAsControl({ className, onChange }: { className?: string; onChange?: () => void }) {
  const { snapshot, setViewingMode, setActiveBusiness } = useBooks();
  const router = useRouter();
  const current = snapshot?.viewing ?? "owner";
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <span id="viewing-as" className="px-1 text-xs font-medium text-ink-muted">
        Viewing as
      </span>
      <div role="radiogroup" aria-labelledby="viewing-as" className="grid grid-cols-2 rounded-full bg-panel-strong p-1">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={current === m.value}
            disabled={!snapshot}
            onClick={() => {
              if (current === m.value) return;
              setViewingMode(m.value);
              booksOpened = false;
              onChange?.();
              router.push(m.value === "mentor" ? "/programme" : "/");
            }}
            className={cn(
              "h-9 rounded-full text-sm transition-colors",
              current === m.value ? "bg-page font-semibold text-ink shadow-[0_1px_3px_rgba(17,20,18,.1)]" : "font-medium text-ink-muted hover:text-ink",
            )}
          >
            {m.label}
          </button>
        ))}
      </div>
      {current === "owner" && snapshot && (
        <label className="mt-1.5 flex flex-col gap-1.5">
          <span className="px-1 text-xs font-medium text-ink-muted">Demo business (demo only)</span>
          <span className="relative">
            <select
              value={snapshot.business.id}
              onChange={(e) => {
                setActiveBusiness(e.target.value);
                onChange?.();
                router.push("/");
              }}
              className="h-10 w-full appearance-none rounded-[12px] border border-input-border bg-page pr-9 pl-3 text-sm font-medium text-ink"
            >
              {DEMO_BUSINESSES.map((b) => (
                <option key={b.profile.id} value={b.profile.id}>
                  {b.profile.name}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-muted" strokeWidth={STROKE} aria-hidden />
          </span>
        </label>
      )}
    </div>
  );
}

/** Above every business screen in Mentor mode. */
export function ReadOnlyBanner({ className }: { className?: string }) {
  const { snapshot } = useBooks();
  const mentor = snapshot?.viewing === "mentor";
  // A mentor on any business screen has these books open: Home shows them, not the programme.
  useEffect(() => {
    if (mentor) booksOpened = true;
  }, [mentor]);
  if (!snapshot || !mentor) return null;
  return (
    <div role="status" className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[14px] bg-brand-tint px-3.5 py-3 text-sm text-brand-strong", className)}>
      <Eye className="size-[18px] shrink-0" strokeWidth={STROKE} aria-hidden />
      {/* Wide enough that, on a phone, "Back to programme" moves to its own line instead of squeezing this. */}
      <span className="min-w-48 flex-1">
        Viewing <span className="font-semibold">{snapshot.business.name}</span> read-only
      </span>
      <Link href="/programme" className="flex items-center gap-1 font-semibold text-brand hover:text-brand-strong">
        <ArrowLeft className="size-4" strokeWidth={STROKE} aria-hidden /> Back to programme
      </Link>
    </div>
  );
}

/** Shown instead of a form in Mentor mode: nothing can be recorded. */
export function ReadOnlyNotice() {
  return (
    <Panel className="flex flex-col items-center gap-3 px-5 py-8 text-center">
      <Eye className="size-6 text-ink-muted" strokeWidth={STROKE} aria-hidden />
      <p className="max-w-sm text-[15px] text-ink-muted">You&apos;re viewing these books read-only. Only the owner can record here.</p>
      <Link href="/" className="text-[15px] font-semibold text-brand hover:text-brand-strong">
        Back to Home
      </Link>
    </Panel>
  );
}
