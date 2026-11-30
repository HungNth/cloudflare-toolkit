import { Menu } from "@base-ui/react/menu";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { isThemePreference, themeLabels } from "@/lib/preferences";
import { type Theme } from "@/lib/theme";

const themeIconPaths = {
  system: "M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm8 13v4m-4 0h8",
  dark: "M20.9 13.35A9 9 0 0 1 10.65 3.1 9 9 0 1 0 20.9 13.35Z",
  light: "M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
};

export function ThemeMenu({ theme }: { theme: Theme }) {
  const [error, setError] = useState(false);

  return (
    <div className="relative ml-auto">
      <Menu.Root>
        <Menu.Trigger render={<Button type="button" variant="ghost" size="icon-lg" aria-label="Theme" title="Theme" />}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d={themeIconPaths[theme.preference]} />
          </svg>
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="end" sideOffset={4} className="z-40 data-closed:pointer-events-none">
            <Menu.Popup aria-label="Theme" className="toolkit-overlay min-w-32 rounded-xl border border-border bg-card p-1 text-foreground shadow-lg">
              <Menu.RadioGroup value={theme.preference} onValueChange={(preference: unknown) => {
                if (!isThemePreference(preference)) return;
                setError(false);
                void theme.setPreference(preference).catch(() => setError(true));
              }}>
                {Object.entries(themeLabels).map(([value, label]) => (
                  <Menu.RadioItem key={value} value={value} closeOnClick
                    className="toolkit-hover flex min-h-9 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-sm outline-none data-highlighted:bg-accent data-highlighted:outline-2 data-highlighted:-outline-offset-2 data-highlighted:outline-ring">
                    {label}
                    <Menu.RadioItemIndicator aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
                        <path d="m5 12 4 4L19 6" />
                      </svg>
                    </Menu.RadioItemIndicator>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {error && <p role="alert" className="toolkit-notice-enter absolute right-0 z-10 mt-1 w-max rounded-lg border border-destructive/30 bg-destructive-muted px-3 py-2 text-sm text-destructive shadow-lg">Could not change the theme.</p>}
    </div>
  );
}
