import { useState } from "react";
import { createRoot } from "react-dom/client";
import { browser } from "wxt/browser";

import { CloudflareLogo } from "@/components/cloudflare-logo";
import { ThemeMenu } from "@/components/theme-menu";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/lib/theme";
import "@/styles/theme.css";

const root = document.getElementById("root")!;

function Popup() {
  const theme = useTheme();
  const [error, setError] = useState(false);

  // Chrome sizes the toolbar popup from in-flow content, so reserve room for the open menu.
  return (
    <main className="w-80 max-w-full bg-muted text-foreground has-[button[aria-expanded=true]]:min-h-52">
      <header className="flex items-center gap-2 border-b border-border bg-background px-4 py-2">
        <h1 className="flex items-center gap-2 text-base font-semibold">
          <CloudflareLogo className="h-4 w-auto" />
          <span>Cloudflare Toolkit</span>
        </h1>
        <ThemeMenu theme={theme} />
      </header>
      <div className="p-4">
        <Button
          className="w-full"
          type="button"
          onClick={() => void browser.runtime.openOptionsPage().catch(() => setError(true))}
        >
          Open Cloudflare Toolkit
        </Button>
        {error && <p role="alert" className="mt-2 text-sm text-destructive">Could not open the Toolkit.</p>}
      </div>
    </main>
  );
}

createRoot(root).render(<Popup />);
