"use client";

import { useSyncExternalStore } from "react";

/**
 * Check whether the project already has an equivalent hook (several
 * shadcn-based projects do) before adding this one — this is written to
 * have no collisions if it's new.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = (callback: () => void) => {
    const mediaQuery = window.matchMedia(query);
    mediaQuery.addEventListener("change", callback);
    return () => mediaQuery.removeEventListener("change", callback);
  };
  const getSnapshot = () => window.matchMedia(query).matches;

  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

/** Desktop breakpoint used throughout the messaging feature (Tailwind `lg`). */
export function useIsDesktop(): boolean {
  return useMediaQuery("(min-width: 1024px)");
}
