import type { Item } from "@app/ledger";
import { BUSINESS, generateSampleBusiness, ITEMS } from "./seed";
import { generateFarm } from "./seeds/farm";
import type { SampleBusiness } from "./seeds/kit";
import { generateNaturals, NATURALS_ITEMS } from "./seeds/naturals";
import { generateSteelWorkshop } from "./seeds/steel";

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

// Names are invented for the demo. The profiles are based on real mentoring conversations.

export const STEEL_WORKSHOP: BusinessProfile = {
  id: "steel",
  name: "Sizwe Steel & Engineering",
  owner: "Sizwe",
  area: "Epping Industria",
  type: "manufacturing",
  rhythm: "weekly",
  tradingDays: MON_TO_FRI,
  programme: PROGRAMME,
  tagKind: "job",
};

export const NATURALS: BusinessProfile = {
  id: "naturals",
  name: "Ayana Naturals",
  owner: "Ayana",
  area: "Khayelitsha",
  type: "manufacturing",
  rhythm: "daily",
  tradingDays: MON_TO_SAT,
  programme: PROGRAMME,
  tagKind: "channel",
};

export const FARM: BusinessProfile = {
  id: "farm",
  name: "Lindiwe's Fresh Produce",
  owner: "Lindiwe",
  area: "Philippi",
  type: "agriculture",
  rhythm: "monthly",
  tradingDays: MON_TO_SAT,
  programme: PROGRAMME,
  tagKind: "crop",
};

/** Every business in the demo programme. Thandeka's shop comes first and is the one the app opens on. */
export const DEMO_BUSINESSES: readonly DemoBusiness[] = [
  { profile: MAMA_TEE, items: ITEMS, generate: generateSampleBusiness },
  { profile: STEEL_WORKSHOP, items: [], generate: generateSteelWorkshop },
  { profile: NATURALS, items: NATURALS_ITEMS, generate: generateNaturals },
  { profile: FARM, items: [], generate: generateFarm },
];

export const DEFAULT_BUSINESS_ID = MAMA_TEE.id;

export function demoBusiness(id: string): DemoBusiness | undefined {
  return DEMO_BUSINESSES.find((b) => b.profile.id === id);
}
