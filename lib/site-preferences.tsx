"use client";

import { Theme } from "@radix-ui/themes";
import {
  createContext,
  ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";

export type SiteLanguage = "fr" | "en";
export type SiteTheme = "light" | "dark";

type SitePreferences = {
  language: SiteLanguage;
  setLanguage: (language: SiteLanguage) => void;
  theme: SiteTheme;
  toggleTheme: () => void;
};

const PreferencesContext = createContext<SitePreferences | null>(null);

export function SitePreferencesProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<SiteLanguage>("fr");
  const [theme, setTheme] = useState<SiteTheme>("light");

  useEffect(() => {
    const savedLanguage = window.localStorage.getItem("nau-language");
    const savedTheme = window.localStorage.getItem("nau-theme");
    if (savedLanguage === "fr" || savedLanguage === "en") setLanguage(savedLanguage);
    if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem("nau-language", language);
    window.localStorage.setItem("nau-theme", theme);
  }, [language, theme]);

  return (
    <PreferencesContext.Provider
      value={{
        language,
        setLanguage,
        theme,
        toggleTheme: () => setTheme((current) => current === "light" ? "dark" : "light"),
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}

export function SiteTheme({ children }: { children: ReactNode }) {
  const { theme } = useSitePreferences();
  return (
    <Theme appearance={theme} accentColor="blue" grayColor="sand" radius="medium" scaling="100%">
      {children}
    </Theme>
  );
}

export function useSitePreferences() {
  const context = useContext(PreferencesContext);
  if (!context) throw new Error("Site preferences must be used inside SitePreferencesProvider.");
  return context;
}
