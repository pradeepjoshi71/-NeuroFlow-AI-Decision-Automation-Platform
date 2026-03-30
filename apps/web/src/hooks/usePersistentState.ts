import { useEffect, useState } from "react";

export function usePersistentState<T>(
  storageKey: string,
  initialValue: T,
): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => {
    if (typeof window === "undefined") {
      return initialValue;
    }
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) {
        return initialValue;
      }
      return JSON.parse(raw) as T;
    } catch {
      return initialValue;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      // Intentionally ignore storage write errors (private mode, storage full).
    }
  }, [storageKey, value]);

  return [value, setValue];
}
