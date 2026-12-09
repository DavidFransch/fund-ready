import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_BUSINESSES } from "./businesses";
import { clearSaved, readSaved, STORAGE_VERSION, writeSaved } from "./storage";

function fakeWindow(storage: Partial<Storage> | "blocked") {
  const win = {} as Window;
  Object.defineProperty(win, "localStorage", {
    get() {
      if (storage === "blocked") throw new DOMException("blocked", "SecurityError");
      return storage;
    },
  });
  vi.stubGlobal("window", win);
}

function memoryStorage() {
  const data = new Map<string, string>();
  fakeWindow({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) });
  return data;
}

const empty = { anchorDate: "2026-11-30", activeBusinessId: "mama-tee", businesses: {} };

afterEach(() => vi.unstubAllGlobals());

describe("demo storage", () => {
  it("never throws when storage is blocked", () => {
    fakeWindow("blocked");
    expect(readSaved()).toBeNull();
    expect(writeSaved(empty)).toBe(false);
    expect(() => clearSaved()).not.toThrow();
  });

  it("reports a failed write (quota full) instead of throwing", () => {
    fakeWindow({ setItem: () => { throw new DOMException("full", "QuotaExceededError"); }, getItem: () => null });
    expect(writeSaved(empty)).toBe(false);
  });

  it("round-trips and ignores corrupt or unknown data", () => {
    const data = memoryStorage();
    const saved = { ...empty, businesses: { "mama-tee": { userCommands: [], times: {}, recordedAt: {} } } };
    expect(writeSaved(saved)).toBe(true);
    expect(readSaved()).toEqual({ version: STORAGE_VERSION, ...saved });
    data.set("fetola-demo", "{not json");
    expect(readSaved()).toBeNull();
    data.set("fetola-demo", JSON.stringify({ version: 0, anchorDate: "x", userCommands: [] }));
    expect(readSaved()).toBeNull();
    data.set("fetola-demo", JSON.stringify({ version: STORAGE_VERSION, anchorDate: "x", activeBusinessId: "mama-tee", businesses: { a: {} } }));
    expect(readSaved()).toBeNull();
  });

  it("moves a version 1 save (one business) into Thandeka's shop, so a demo in progress is kept", () => {
    const data = memoryStorage();
    const sale = { kind: "sale", id: "u1", date: "2026-11-30", paidWith: "cash", lines: [{ description: "x", qty: 1, unitPrice: 100 }] };
    data.set("fetola-demo", JSON.stringify({ version: 1, anchorDate: "2026-11-30", userCommands: [sale], times: { u1: "09:15" } }));
    expect(readSaved()).toEqual({
      version: STORAGE_VERSION,
      anchorDate: "2026-11-30",
      activeBusinessId: "mama-tee",
      businesses: { "mama-tee": { userCommands: [sale], times: { u1: "09:15" } } },
    });
  });

  it("has Thandeka's shop as a known business, so the migration lands somewhere real", () => {
    expect(DEMO_BUSINESSES.map((b) => b.profile.id)).toContain("mama-tee");
  });
});
