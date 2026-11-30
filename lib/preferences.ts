import { browser } from "wxt/browser";

export const themePreferenceKey = "toolkitTheme";
export const themeLabels = { system: "System", dark: "Dark", light: "Light" } as const;
export type ThemePreference = keyof typeof themeLabels;

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && Object.hasOwn(themeLabels, value);
}

export const domainSortKey = "toolkitDomainSort";
export type DomainSort = "name" | "account" | "email";

export function isDomainSort(value: unknown): value is DomainSort {
  return value === "name" || value === "account" || value === "email";
}

export async function readDomainSort(): Promise<DomainSort> {
  try {
    const stored = (await browser.storage.local.get(domainSortKey))[domainSortKey];
    return isDomainSort(stored) ? stored : "name";
  } catch {
    return "name";
  }
}

export async function writeDomainSort(sort: DomainSort): Promise<void> {
  try {
    await browser.storage.local.set({ [domainSortKey]: sort });
  } catch {
    // Ignore storage write errors so sorting in the open view continues working.
  }
}
