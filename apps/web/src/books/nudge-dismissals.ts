import { useSyncExternalStore } from "react";
import type { Dismissals } from "./nudges";

/**
 * "Not now" taps, per business, in this browser only. Every access is guarded: blocked storage
 * just means a dismissed nudge comes back on the next visit.
 */

const PREFIX = "fetola-nudges:";
const listeners = new Set<() => void>();
let version = 0;
/** Kept in memory too, so "Not now" works even when the browser won't store it. */
const memory = new Map<string, Dismissals>();

export function readDismissals(businessId: string): Dismissals {
  if (memory.has(businessId)) return memory.get(businessId)!;
  try {
    const raw = window.localStorage.getItem(PREFIX + businessId);
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    return parsed && typeof parsed === "object" ? (parsed as Dismissals) : {};
  } catch {
    return {};
  }
}

export function dismissNudge(businessId: string, nudgeId: string, today: string): void {
  const next = { ...readDismissals(businessId), [nudgeId]: today };
  memory.set(businessId, next);
  try {
    window.localStorage.setItem(PREFIX + businessId, JSON.stringify(next));
  } catch {
    // Not stored: it stays dismissed until the page is closed.
  }
  version++;
  listeners.forEach((l) => l());
}

/** Reset demo brings every nudge back. */
export function clearDismissals(): void {
  memory.clear();
  try {
    const keys = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i)).filter((k): k is string => !!k?.startsWith(PREFIX));
    keys.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Nothing stored.
  }
  version++;
  listeners.forEach((l) => l());
}

/** Changes whenever a nudge is dismissed, so screens re-read. */
export function useDismissalsVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => 0,
  );
}
