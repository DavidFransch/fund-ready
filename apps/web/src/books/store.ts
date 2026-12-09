import { LedgerError, post, type Book, type Command, type PostingResult } from "@app/ledger";
import { useSyncExternalStore } from "react";
import { localToday } from "./dates";
import { DEFAULT_BUSINESS_ID, DEMO_BUSINESSES, demoBusiness, type BusinessProfile, type DemoBusiness } from "./businesses";
import { clearSaved, readSaved, writeSaved, type SavedBusiness, type SavedDemo } from "./storage";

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
  /** False when the browser refuses storage: changes last until the page is closed. */
  saved: boolean;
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
  preview(cmd: Command): PreviewOutcome;
  execute(cmd: Command): ExecuteOutcome;
  /** Restores every business to its sample history. */
  reset(): void;
}

const message = (e: unknown) => (e instanceof LedgerError ? e.message : "Something went wrong. Please try again.");

export function buildBusiness(demo: DemoBusiness, anchorDate: string, saved: SavedBusiness | undefined, version: number, today = localToday()): BooksSnapshot {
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
  return { version, business: demo.profile, today, anchorDate, book, commands: all, userCommandIds: userIds, times, recordedAt, saved: true };
}

function savedBusiness(s: BooksSnapshot): SavedBusiness {
  const userCommands = s.commands.filter((c) => s.userCommandIds.has(c.id));
  const pick = (m: ReadonlyMap<string, string>) => Object.fromEntries(userCommands.flatMap((c) => (m.has(c.id) ? [[c.id, m.get(c.id)!]] : [])));
  return { userCommands, times: pick(s.times), recordedAt: pick(s.recordedAt) };
}

function clockNow(now = new Date()): string {
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

export function createLocalBackend(): BooksBackend {
  let snapshots: Map<string, BooksSnapshot> | null = null;
  let all: BooksSnapshot[] | null = null;
  let activeId = DEFAULT_BUSINESS_ID;
  let anchorDate = "";
  let version = 0;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  const persist = (): boolean => {
    if (!snapshots) return false;
    const businesses = Object.fromEntries([...snapshots].map(([id, s]) => [id, savedBusiness(s)]));
    return writeSaved({ anchorDate, activeBusinessId: activeId, businesses });
  };

  /** Replaces one business's snapshot and stores everything. */
  const update = (next: BooksSnapshot) => {
    snapshots!.set(next.business.id, next);
    snapshots!.set(next.business.id, { ...next, saved: persist() });
    all = null;
  };

  const buildAll = (anchor: string, saved: SavedDemo | null) => {
    anchorDate = anchor;
    snapshots = new Map(DEMO_BUSINESSES.map((b) => [b.profile.id, buildBusiness(b, anchor, saved?.businesses[b.profile.id], ++version)]));
    all = null;
    const ok = persist();
    if (!ok) for (const [id, s] of snapshots) snapshots.set(id, { ...s, saved: false });
  };

  const load = () => {
    const saved = readSaved();
    const anyRecorded = saved && Object.values(saved.businesses).some((b) => b.userCommands.length > 0);
    // With nothing recorded yet, keep the histories ending yesterday so "today" starts empty.
    activeId = saved && demoBusiness(saved.activeBusinessId) ? saved.activeBusinessId : DEFAULT_BUSINESS_ID;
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
    preview(cmd) {
      const s = this.getSnapshot();
      if (!s) return { ok: false, message: "Still loading" };
      try {
        return { ok: true, result: post(cmd, { items: s.book.items, levels: s.book.levels, closedThrough: s.book.closedThrough }) };
      } catch (e) {
        return { ok: false, message: message(e) };
      }
    },
    execute(cmd) {
      const s = this.getSnapshot();
      if (!s) return { ok: false, message: "Still loading" };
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
    reset() {
      clearSaved();
      activeId = DEFAULT_BUSINESS_ID;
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
  return { snapshot, preview: books.preview.bind(books), execute: books.execute.bind(books), reset: books.reset.bind(books) };
}

/** Every business in the demo programme, or null while loading. */
export function useAllBooks() {
  const all = useSyncExternalStore(books.subscribe, () => books.getAll(), serverSnapshot);
  return { all, setActiveBusiness: books.setActiveBusiness.bind(books) };
}
