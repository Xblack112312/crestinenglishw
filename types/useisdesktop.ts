"use client";

import { useSyncExternalStore } from "react";

const DESKTOP_MEDIA_QUERY = "(min-width: 768px)";

/**
 * Reports whether the viewport currently matches the desktop breakpoint.
 * Used to switch the withdrawal flow between a right-side Sheet (desktop)
 * and a full-height Drawer (mobile), matching the project's existing
 * Sheet/Drawer convention.
 */
export function useIsDesktop(): boolean {
    return useSyncExternalStore(
        (onStoreChange) => {
            const mediaQueryList = window.matchMedia(DESKTOP_MEDIA_QUERY);
            mediaQueryList.addEventListener("change", onStoreChange);
            return () => mediaQueryList.removeEventListener("change", onStoreChange);
        },
        () => window.matchMedia(DESKTOP_MEDIA_QUERY).matches,
        () => true,
    );
}
