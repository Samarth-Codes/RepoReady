"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "./ui/button";

const ThemeContext = createContext({ light: true, toggle: () => {} });

export function Theme({ children }: { children: ReactNode }) {
  const [light, setLight] = useState(true);
  useEffect(() => {
    const preference = localStorage.getItem("repoready-theme") !== "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = preference;
    setLight(preference === "light");
  }, []);
  return <ThemeContext.Provider value={{ light, toggle: () => {
    const preference = light ? "dark" : "light";
    localStorage.setItem("repoready-theme", preference);
    document.documentElement.dataset.theme = preference;
    setLight(!light);
  } }}>{children}</ThemeContext.Provider>;
}

export function ThemeToggle() {
  const { light, toggle } = useContext(ThemeContext);
  const label = light ? "Switch to dark theme" : "Switch to light theme";
  return <Button variant="ghost" size="icon" title={label} aria-label={label} onClick={toggle}>{light ? <Moon /> : <Sun />}</Button>;
}
