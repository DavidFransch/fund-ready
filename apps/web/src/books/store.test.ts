import type { Command } from "@app/ledger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BUSINESS_ID, DEMO_BUSINESSES } from "./businesses";
import { localToday } from "./dates";
import { createLocalBackend } from "./store";

let data: Map<string, string>;

beforeEach(() => {
  data = new Map();
  const win = { localStorage: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) } };
  vi.stubGlobal("window", win);
});

afterEach(() => vi.unstubAllGlobals());

const sale = (id: string): Command => ({ kind: "sale", id, date: localToday(), paidWith: "cash", lines: [{ description: "Test", qty: 1, unitPrice: 1000 }] });

describe("demo store", () => {
  it("holds every demo business and opens on Thandeka's shop", () => {
    const books = createLocalBackend();
    expect(books.getAll()!.map((s) => s.business.id)).toEqual(DEMO_BUSINESSES.map((b) => b.profile.id));
    expect(books.getSnapshot()!.business.id).toBe(DEFAULT_BUSINESS_ID);
  });

  it("records into the active business only, notes when, and keeps it after a reload", () => {
    const books = createLocalBackend();
    const before = books.getAll()!.map((s) => s.commands.length);
    expect(books.execute(sale("u1")).ok).toBe(true);
    const active = books.getSnapshot()!;
    expect(active.recordedAt.get("u1")).toMatch(new RegExp(`^${localToday()}T\\d\\d:\\d\\d$`));
    expect(books.getAll()!.map((s) => s.commands.length)).toEqual(before.map((n, i) => (i === 0 ? n + 1 : n)));

    const reloaded = createLocalBackend();
    expect(reloaded.getSnapshot()!.userCommandIds.has("u1")).toBe(true);
    expect(reloaded.getSnapshot()!.recordedAt.get("u1")).toBe(active.recordedAt.get("u1"));
  });

  it("gives every business a different version, so memo keys never collide when switching", () => {
    const versions = createLocalBackend().getAll()!.map((s) => s.version);
    expect(new Set(versions).size).toBe(versions.length);
  });

  it("reset restores every business to its sample history and reopens Thandeka's shop", () => {
    const books = createLocalBackend();
    const fresh = books.getAll()!.map((s) => s.commands.length);
    const last = DEMO_BUSINESSES.at(-1)!.profile.id;
    books.setActiveBusiness(last);
    expect(books.getSnapshot()!.business.id).toBe(last);
    books.execute(sale("u2"));
    books.reset();
    expect(books.getSnapshot()!.business.id).toBe(DEFAULT_BUSINESS_ID);
    expect(books.getAll()!.map((s) => s.commands.length)).toEqual(fresh);
    expect(books.getAll()!.every((s) => s.userCommandIds.size === 0)).toBe(true);
    expect(createLocalBackend().getAll()!.every((s) => s.userCommandIds.size === 0)).toBe(true);
  });
});
