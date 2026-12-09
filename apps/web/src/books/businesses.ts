import type { Item } from "@app/ledger";
import { BUSINESS, generateSampleBusiness, ITEMS } from "./seed";
import type { SampleBusiness } from "./seeds/kit";

/** Labels only for now: there are no type-specific screens yet. */
export type BusinessType = "retail" | "services" | "agriculture" | "manufacturing";

/** How often the owner catches up their books. Health is measured against this, not a daily habit. */
export type Rhythm = "daily" | "weekly" | "monthly";

/** What a business's "what it's for" tag means. */
export type TagKind = "job" | "channel" | "crop" | null;

/** 0 = Sunday … 6 = Saturday, as Date.getUTCDay(). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const MON_TO_SAT: readonly Weekday[] = [1, 2, 3, 4, 5, 6];
export const MON_TO_FRI: readonly Weekday[] = [1, 2, 3, 4, 5];
export const EVERY_DAY: readonly Weekday[] = [0, 1, 2, 3, 4, 5, 6];

export interface Programme {
  id: string;
  name: string;
}

/** Neutral demo programme: no funder names, logos or branding. */
export const PROGRAMME: Programme = { id: "growth-2027", name: "Growth Programme 2027 (demo)" };

export interface BusinessProfile {
  id: string;
  name: string;
  owner: string;
  area: string;
  type: BusinessType;
  rhythm: Rhythm;
  /** Days it trades. Closed days never count against it. */
  tradingDays: readonly Weekday[];
  programme: Programme;
  tagKind: TagKind;
}

export interface DemoBusiness {
  profile: BusinessProfile;
  items: readonly Item[];
  /** Builds the sample history up to the day before `today`. */
  generate: (today: string) => SampleBusiness;
}

export const MAMA_TEE: BusinessProfile = {
  id: "mama-tee",
  ...BUSINESS,
  type: "retail",
  rhythm: "daily",
  // The spaza trades on Sundays too (the sample history has Sunday sales).
  tradingDays: EVERY_DAY,
  programme: PROGRAMME,
  tagKind: null,
};

/** Every business in the demo programme. Thandeka's shop comes first and is the one the app opens on. */
export const DEMO_BUSINESSES: readonly DemoBusiness[] = [{ profile: MAMA_TEE, items: ITEMS, generate: generateSampleBusiness }];

export const DEFAULT_BUSINESS_ID = MAMA_TEE.id;

export function demoBusiness(id: string): DemoBusiness | undefined {
  return DEMO_BUSINESSES.find((b) => b.profile.id === id);
}
