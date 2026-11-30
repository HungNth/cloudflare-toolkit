import { isThemePreference, themeLabels, type Theme } from "@/lib/theme";

import { ErrorMessage, SelectField, useAction } from "./controls";

export function Settings({ theme }: { theme: Theme }) {
  const { busy, error, run } = useAction();

  return (
    <div className="grid gap-5">
      <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
      <section aria-labelledby="appearance-heading" className="grid gap-4 rounded-lg border border-border bg-background p-4 sm:p-5">
        <h2 id="appearance-heading" className="text-lg font-semibold">Appearance</h2>
        <div className="max-w-xs">
          <SelectField label="Theme" name="theme" value={theme.preference} disabled={busy} onChange={(event) => {
            const preference = event.currentTarget.value;
            if (isThemePreference(preference)) void run(() => theme.setPreference(preference));
          }}>
            {Object.entries(themeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SelectField>
        </div>
        {error && <ErrorMessage message={error} />}
      </section>
    </div>
  );
}
