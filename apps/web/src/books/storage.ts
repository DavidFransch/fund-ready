import type { Command } from "@app/ledger";

/**
 * Persistence for the browser demo. Only the user's own commands are stored, per business; the
 * sample businesses are rebuilt from `anchorDate`. Every access is guarded: private windows,
 * blocked storage or quota errors must never break the app.
 */

const KEY = "fetola-demo";
export const STORAGE_VERSION = 2;

export interface SavedBusiness {
  userCommands: Command[];
  /** Clock time ("HH:MM") each of the user's commands was recorded. */
  times?: Record<string, string>;
  /** When each of the user's commands was recorded ("YYYY-MM-DDTHH:MM"). */
  recordedAt?: Record<string, string>;
  /** Trading days marked "No sales", with when they were marked. A day marker, not a journal entry. */
  noSales?: Record<string, string>;
}

export type ViewingMode = "owner" | "mentor";

export interface SavedDemo {
  version: number;
  anchorDate: string;
  activeBusinessId: string;
  /** Who is looking: the owner (can record) or a mentor (read-only). Missing means owner. */
  viewing?: ViewingMode;
  businesses: Record<string, SavedBusiness>;
}

/** Version 1 held one business (Thandeka's shop). */
interface SavedDemoV1 {
  version: 1;
  anchorDate: string;
  userCommands: Command[];
  times?: Record<string, string>;
}

const V1_BUSINESS_ID = "mama-tee";

function migrate(parsed: unknown): SavedDemo | null {
  const v = parsed as Partial<Omit<SavedDemo, "version"> & Omit<SavedDemoV1, "version">> & { version?: number } | null;
  if (typeof v?.anchorDate !== "string") return null;
  if (v.version === 1 && Array.isArray(v.userCommands)) {
    return {
      version: STORAGE_VERSION,
      anchorDate: v.anchorDate,
      activeBusinessId: V1_BUSINESS_ID,
      businesses: { [V1_BUSINESS_ID]: { userCommands: v.userCommands, ...(v.times ? { times: v.times } : {}) } },
    };
  }
  if (v.version !== STORAGE_VERSION || typeof v.activeBusinessId !== "string" || typeof v.businesses !== "object" || !v.businesses) return null;
  if (!Object.values(v.businesses).every((b) => Array.isArray(b?.userCommands))) return null;
  return v as SavedDemo;
}

export function readSaved(): SavedDemo | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    return migrate(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Returns false when the browser would not store it (the app carries on in memory). */
export function writeSaved(data: Omit<SavedDemo, "version">): boolean {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ version: STORAGE_VERSION, ...data }));
    return true;
  } catch {
    return false;
  }
}

export function clearSaved(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear if storage is unavailable.
  }
}
