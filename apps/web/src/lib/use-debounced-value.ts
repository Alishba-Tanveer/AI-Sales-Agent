import { useEffect, useState } from "react";

/**
 * Returns `value` only after it has stopped changing for `delay` ms. Use it for search boxes so the app
 * searches once when the person pauses typing, not on every keystroke.
 */
export function useDebouncedValue<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}
