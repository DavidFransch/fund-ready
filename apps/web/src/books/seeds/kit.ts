import { Book, type Command, type Item } from "@app/ledger";

/**
 * Shared pieces for the sample businesses: seeded randomness, stable ids and an `add()` that
 * runs each command through the ledger and notes when it was recorded. Browser-safe (no node:crypto).
 */

/** cyrb53 string hash: small, fast and good enough to seed a demo. */
export function hash(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** Small seeded random generator so the demo is identical every time. */
export function rng(seed: string) {
  let a = hash(seed) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    chance: (p: number) => next() < p,
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!,
  };
}

export type Rng = ReturnType<typeof rng>;

/** Deterministic UUID (v4 layout) from a string. */
export function seedUuid(name: string): string {
  const h = [0, 1, 2, 3].map((i) => hash(name, i).toString(16).padStart(14, "0").slice(-8)).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** A command without its id (distributes over the union so each kind keeps its fields). */
export type CommandInput = Command extends infer C ? (C extends Command ? Omit<C, "id"> : never) : never;

export const dayOfWeek = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday

export const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export interface SampleBusiness {
  book: Book;
  commands: Command[];
  start: string;
  end: string;
  /** Commands the ledger refused while generating; should always be zero. */
  rejected: number;
  /** Time of day each command was recorded ("HH:MM"), for display. Only for entries recorded on their own day. */
  times: Map<string, string>;
  /** When each command was recorded ("YYYY-MM-DDTHH:MM"): not always the day it happened. */
  recordedAt: Map<string, string>;
}

/**
 * Runs commands through a fresh book. `recordedOn` is the day the owner entered it (defaults to
 * the day it happened); entries recorded on the same day get increasing clock times.
 */
export function seeder(key: string, today: string, items: Item[]) {
  const book = new Book(items);
  const commands: Command[] = [];
  const times = new Map<string, string>();
  const recordedAt = new Map<string, string>();
  const clock = rng(`${key}-times:${today}`);
  const minutesByDay = new Map<string, number>();
  let n = 0;
  let rejected = 0;

  const add = (cmd: CommandInput, recordedOn: string = cmd.date): boolean => {
    const full = { ...cmd, id: seedUuid(`${key}:${today}:${n++}`) } as Command;
    try {
      book.execute(full);
      commands.push(full);
      const minutes = Math.min(20 * 60 + 30, (minutesByDay.get(recordedOn) ?? 7 * 60 + clock.int(0, 60)) + clock.int(2, 20));
      minutesByDay.set(recordedOn, minutes);
      recordedAt.set(full.id, `${recordedOn}T${hhmm(minutes)}`);
      if (recordedOn === full.date) times.set(full.id, hhmm(minutes));
      return true;
    } catch {
      rejected++;
      return false;
    }
  };

  const result = (start: string, end: string): SampleBusiness => ({ book, commands, start, end, rejected, times, recordedAt });
  return { book, commands, add, result };
}
