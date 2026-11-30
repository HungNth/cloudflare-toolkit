import { useState } from "react";
import { createRoot } from "react-dom/client";
import { browser } from "wxt/browser";

import { CloudflareBrand } from "@/components/cloudflare-logo";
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
    <main className="w-80 max-w-full bg-background font-sans text-foreground in-[body:has([role=menu])]:min-h-52">
      <header className="flex items-center gap-2 border-b border-border bg-card px-4 py-2">
        <h1 className="flex items-center gap-2">
          <CloudflareBrand size="sm" />
        </h1>
        <ThemeMenu theme={theme} />
      </header>
      <div className="p-4">
        <Button
          size="lg"
          className="w-full"
          type="button"
          onClick={() => void browser.runtime.openOptionsPage().catch(() => setError(true))}
        >
          Open Cloudflare Toolkit
        </Button>
        {error && <p role="alert" className="toolkit-notice-enter mt-2 rounded-lg border border-destructive/30 bg-destructive-muted px-3 py-2 text-sm text-destructive">Could not open the Toolkit.</p>}
      </div>
    </main>
  );
}

createRoot(root).render(<Popup />);
