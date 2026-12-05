import { type RefObject, useEffect, useRef } from "react";

/**
 * Moves focus to `target` when `change` changes and the browser dropped focus
 * on the page body, because the control that had it left the page.
 * Focus the rider still holds somewhere is never taken away.
 */
export function useFocusWhenLost(
  target: RefObject<HTMLElement | null>,
  change: unknown,
) {
  const seen = useRef(change);
  useEffect(() => {
    if (Object.is(seen.current, change)) return;
    seen.current = change;
    const active = document.activeElement;
    if (active === null || active === document.body) target.current?.focus();
  }, [target, change]);
}
