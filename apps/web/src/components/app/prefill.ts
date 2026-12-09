"use client";

import { useState } from "react";

/**
 * What a nudge filled in, read from the address once when the screen opens (e.g. /sell?date=…).
 * Plain `location.search` rather than useSearchParams, so static pages need no Suspense; screens
 * only render their forms once the books have loaded, so the first server render never uses it.
 */
export function usePrefill(): URLSearchParams {
  const [params] = useState(() => new URLSearchParams(typeof window === "undefined" ? "" : window.location.search));
  return params;
}
