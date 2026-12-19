"use client";

import { useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

/**
 * Hydration-safe wrapper around motion/react's useReducedMotion().
 * Returns false during SSR and the initial client hydration render so markup
 * matches 100%, then reflects the user's OS preference after mount.
 */
export function useSafeReducedMotion(): boolean {
  const [mounted, setMounted] = useState(false);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    setMounted(true);
  }, []);

  return mounted && Boolean(prefersReduced);
}
