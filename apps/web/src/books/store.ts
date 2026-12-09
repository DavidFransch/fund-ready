import { LedgerError, post, type Book, type Command, type PostingResult } from "@app/ledger";
import { useSyncExternalStore } from "react";
import { localToday } from "./dates";
import { clearDismissals } from "./nudge-dismissals";
import { DEFAULT_BUSINESS_ID, DEMO_BUSINESSES, demoBusiness, type BusinessProfile, type DemoBusiness } from "./businesses";
import { clearSaved, readSaved, writeSaved, type SavedBusiness, type SavedDemo, type ViewingMode } from "./storage";

export type { ViewingMode };

/**
 * The demo's books, held in the browser. Screens only talk to `useBooks()`, so this
 * can later be swapped for server actions backed by packages/db.
 */

export interface BooksSnapshot {
  /** Changes on every update, and differs between businesses; use it as a memo key for derived data. */
  version: number;
  business: BusinessProfile;
  today: string;
  anchorDate: string;
  book: Book;
  /** Every accepted command in order: sample history first, then the user's. */
  commands: readonly Command[];
  userCommandIds: ReadonlySet<string>;
  /** Time of day ("HH:MM") each entry was recorded, for entries recorded on their own day. */
  times: ReadonlyMap<string, string>;
  /** When each entry was recorded ("YYYY-MM-DDTHH:MM"), which can be later than its date. */
  recordedAt: ReadonlyMap<string, string>;
  /** Trading days the owner marked "No sales" (day markers, not journal entries), with when. */
  noSales: ReadonlyMap<string, string>;
  /** False when the browser refuses storage: changes last until the page is closed. */
  saved: boolean;
  /** "mentor" is read-only: the store refuses every change. */
  viewing: ViewingMode;
}

export type ExecuteOutcome = { ok: true; result: PostingResult } | { ok: false; message: string };
export type PreviewOutcome = ExecuteOutcome;

export interface BooksBackend {
  subscribe(listener: () => void): () => void;
  /** The business the app is showing. */
  getSnapshot(): BooksSnapshot | null;
  /** Every business in the demo programme, in a stable order. */
  getAll(): readonly BooksSnapshot[] | null;
  setActiveBusiness(id: string): void;
  /** Owner can record; Mentor is read-only. The open business stays open. */
  setViewingMode(mode: ViewingMode): void;
  preview(cmd: Command): PreviewOutcome;
  execute(cmd: Command): ExecuteOutcome;
  /** Marks a trading day as recorded with no sales: a day marker, not a journal entry. */
  markNoSales(date: string): { ok: true } | { ok: false; message: string };
  /** Restores every business to its sample history, in Owner mode with Thandeka's shop open. */
  reset(): void;
}

export const READ_ONLY_MESSAGE = "You're viewing these books read-only as a mentor. Switch to Owner to record anything.";

const message = (e: unknown) => (e instanceof LedgerError ? e.message : "Something went wrong. Please try again.");

export function buildBusiness(demo: DemoBusiness, anchorDate: string, saved: SavedBusiness | undefined, version: number, today = localToday(), viewing: ViewingMode = "owner"): BooksSnapshot {
  const { book, commands, times, recordedAt } = demo.generate(anchorDate);
  const all = [...commands];
  const userIds = new Set<string>();
  for (const cmd of saved?.userCommands ?? []) {
    try {
      book.execute(cmd);
      all.push(cmd);
      userIds.add(cmd.id);
      const time = saved?.times?.[cmd.id];
      // A back-dated entry has no time of day: it wasn't recorded on that day.
      if (time && cmd.date >= anchorDate) times.set(cmd.id, time);
      const at = saved?.recordedAt?.[cmd.id];
      if (at) recordedAt.set(cmd.id, at);
    } catch {
      // A stored command the books no longer accept is dropped rather than breaking the demo.
    }
  }
  return { version, business: demo.profile, today, anchorDate, book, commands: all, userCommandIds: userIds, times, recordedAt, noSales: new Map(Object.entries(saved?.noSales ?? {})), saved: true, viewing };
}

function savedBusiness(s: BooksSnapshot): SavedBusiness {
  const userCommands = s.commands.filter((c) => s.userCommandIds.has(c.id));
  const pick = (m: ReadonlyMap<string, string>) => Object.fromEntries(userCommands.flatMap((c) => (m.has(c.id) ? [[c.id, m.get(c.id)!]] : [])));
  return { userCommands, times: pick(s.times), recordedAt: pick(s.recordedAt), noSales: Object.fromEntries(s.noSales) };
}

function clockNow(now = new Date()): string {
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

export function createLocalBackend(): BooksBackend {
  let snapshots: Map<string, BooksSnapshot> | null = null;
  let all: BooksSnapshot[] | null = null;
  let activeId = DEFAULT_BUSINESS_ID;
  let viewing: ViewingMode = "owner";
  let anchorDate = "";
  let version = 0;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  const persist = (): boolean => {
    if (!snapshots) return false;
    const businesses = Object.fromEntries([...snapshots].map(([id, s]) => [id, savedBusiness(s)]));
    return writeSaved({ anchorDate, activeBusinessId: activeId, viewing, businesses });
  };

  /** Replaces one business's snapshot and stores everything. */
  const update = (next: BooksSnapshot) => {
    snapshots!.set(next.business.id, next);
    snapshots!.set(next.business.id, { ...next, saved: persist() });
    all = null;
  };

  const buildAll = (anchor: string, saved: SavedDemo | null) => {
    anchorDate = anchor;
    snapshots = new Map(DEMO_BUSINESSES.map((b) => [b.profile.id, buildBusiness(b, anchor, saved?.businesses[b.profile.id], ++version, localToday(), viewing)]));
    all = null;
    const ok = persist();
    if (!ok) for (const [id, s] of snapshots) snapshots.set(id, { ...s, saved: false });
  };

  const load = () => {
    const saved = readSaved();
    const anyRecorded = saved && Object.values(saved.businesses).some((b) => b.userCommands.length > 0);
    // With nothing recorded yet, keep the histories ending yesterday so "today" starts empty.
    activeId = saved && demoBusiness(saved.activeBusinessId) ? saved.activeBusinessId : DEFAULT_BUSINESS_ID;
    viewing = saved?.viewing === "mentor" ? "mentor" : "owner";
    buildAll(anyRecorded ? saved.anchorDate : localToday(), saved);
  };

  const ready = () => {
    if (typeof window === "undefined") return null;
    if (!snapshots) load();
    return snapshots!;
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      return ready()?.get(activeId) ?? null;
    },
    getAll() {
      const map = ready();
      if (!map) return null;
      all ??= DEMO_BUSINESSES.map((b) => map.get(b.profile.id)!);
      return all;
    },
    setActiveBusiness(id) {
      if (!ready() || id === activeId || !demoBusiness(id)) return;
      activeId = id;
      persist();
      emit();
    },
    setViewingMode(mode) {
      const map = ready();
      if (!map || mode === viewing) return;
      // The business that is open stays open: a mentor can switch to Owner to see it as its owner would.
      viewing = mode;
      for (const [id, s] of map) map.set(id, { ...s, viewing, version: ++version });
      all = null;
      persist();
      emit();
    },
    preview(cmd) {
      const s = this.getSnapshot();
      if (!s) return { ok: false, message: "Still loading" };
      if (s.viewing === "mentor") return { ok: false, message: READ_ONLY_MESSAGE };
      try {
        return { ok: true, result: post(cmd, { items: s.book.items, levels: s.book.levels, closedThrough: s.book.closedThrough }) };
      } catch (e) {
        return { ok: false, message: message(e) };
      }
    },
    execute(cmd) {
      const s = this.getSnapshot();
      if (!s) return { ok: false, message: "Still loading" };
      // Read-only is enforced here, not just by hiding buttons.
      if (s.viewing === "mentor") return { ok: false, message: READ_ONLY_MESSAGE };
      try {
        const result = s.book.execute(cmd);
        const today = localToday();
        const now = clockNow();
        const times = new Map(s.times);
        if (cmd.date === today) times.set(cmd.id, now);
        const recordedAt = new Map(s.recordedAt).set(cmd.id, `${today}T${now}`);
        update({
          ...s,
          version: ++version,
          commands: [...s.commands, cmd],
          userCommandIds: new Set(s.userCommandIds).add(cmd.id),
          times,
          recordedAt,
          today,
        });
        emit();
        return { ok: true, result };
      } catch (e) {
        return { ok: false, message: message(e) };
      }
    },
    markNoSales(date) {
      const s = this.getSnapshot();
      if (!s) return { ok: false, message: "Still loading" };
      if (s.viewing === "mentor") return { ok: false, message: READ_ONLY_MESSAGE };
      const today = localToday();
      if (date > today) return { ok: false, message: "That day hasn't happened yet" };
      if (s.noSales.has(date)) return { ok: true };
      update({ ...s, version: ++version, noSales: new Map(s.noSales).set(date, `${today}T${clockNow()}`), today });
      emit();
      return { ok: true };
    },
    reset() {
      clearSaved();
      clearDismissals();
      activeId = DEFAULT_BUSINESS_ID;
      viewing = "owner";
      buildAll(localToday(), null);
      emit();
    },
  };
}

export const books: BooksBackend = createLocalBackend();

const serverSnapshot = () => null;

/** The books, or null while loading (on the server and during hydration). */
export function useBooks() {
  const snapshot = useSyncExternalStore(books.subscribe, () => books.getSnapshot(), serverSnapshot);
  return {
    snapshot,
    preview: books.preview.bind(books),
    execute: books.execute.bind(books),
    markNoSales: books.markNoSales.bind(books),
    reset: books.reset.bind(books),
    setActiveBusiness: books.setActiveBusiness.bind(books),
    setViewingMode: books.setViewingMode.bind(books),
  };
}

/** Every business in the demo programme, or null while loading. */
export function useAllBooks() {
  const all = useSyncExternalStore(books.subscribe, () => books.getAll(), serverSnapshot);
  return { all, setActiveBusiness: books.setActiveBusiness.bind(books), setViewingMode: books.setViewingMode.bind(books) };
}
