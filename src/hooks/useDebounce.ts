import { useEffect, useState } from 'react';

/**
 * Debounces a rapidly changing value (e.g. search query) by `delayMs` (default 500ms)
 * to prevent redundant API requests and excessive re-filtering on every keystroke.
 */
export function useDebounce<T>(value: T, delayMs = 500): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedValue(value);
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [value, delayMs]);

  return debouncedValue;
}
