import { useEffect, useLayoutEffect, useState } from "react";
import { browser } from "wxt/browser";

export const themePreferenceKey = "toolkitTheme";
export const themeLabels = { system: "System", dark: "Dark", light: "Light" } as const;
export type ThemePreference = keyof typeof themeLabels;

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && Object.hasOwn(themeLabels, value);
}

export type Theme = {
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => Promise<void>;
};

function setPreference(preference: ThemePreference) {
  return browser.storage.local.set({ [themePreferenceKey]: preference });
}

export function useTheme(): Theme {
  const [preference, setStoredPreference] = useState<ThemePreference>("system");

  useEffect(() => {
    let readInitial = true;
    function apply(value: unknown) {
      setStoredPreference(isThemePreference(value) ? value : "system");
    }
    const onChanged: Parameters<typeof browser.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== "local" || !(themePreferenceKey in changes)) return;
      readInitial = false;
      apply(changes[themePreferenceKey].newValue);
    };
    browser.storage.onChanged.addListener(onChanged);
    void browser.storage.local.get(themePreferenceKey).then((saved) => {
      if (readInitial) apply(saved[themePreferenceKey]);
    }, () => {});
    return () => {
      readInitial = false;
      browser.storage.onChanged.removeListener(onChanged);
    };
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (preference === "system") delete root.dataset.theme;
    else root.dataset.theme = preference;
  }, [preference]);

  return { preference, setPreference };
}
