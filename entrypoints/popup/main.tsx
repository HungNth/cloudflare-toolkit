import { useState } from "react";
import { createRoot } from "react-dom/client";
import { browser } from "wxt/browser";

import { CloudflareLogo } from "@/components/cloudflare-logo";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/lib/theme";
import "@/styles/theme.css";

const root = document.getElementById("root")!;

function Popup() {
  useTheme();
  const [error, setError] = useState(false);

  return (
    <main className="w-80 max-w-full bg-muted text-foreground">
      <header className="border-b border-border bg-background px-4 py-3">
        <h1 className="flex items-center gap-2 text-base font-semibold">
          <CloudflareLogo className="h-4 w-auto" />
          <span>Cloudflare Toolkit</span>
        </h1>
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
