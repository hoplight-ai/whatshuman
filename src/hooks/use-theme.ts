import { useEffect, useState, useCallback } from "react";
import { readStored, writeStored } from "@/lib/storage";

const KEY = "hoai_theme";
type Theme = "dark" | "light";

function applyTheme(t: Theme) {
  const root = document.documentElement;
  if (t === "dark") root.classList.add("dark");
  else root.classList.remove("dark");
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    const stored = readStored(KEY) as Theme | null;
    const initial: Theme = stored ?? "light";
    setTheme(initial);
    applyTheme(initial);
  }, []);

  const toggle = useCallback(() => {
    setTheme((prev) => {
      const next: Theme = prev === "dark" ? "light" : "dark";
      writeStored(KEY, next);
      applyTheme(next);
      return next;
    });
  }, []);

  return { theme, toggle };
}
