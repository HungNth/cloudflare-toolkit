import { useState } from "react";
import { createRoot } from "react-dom/client";
import { browser } from "wxt/browser";

import { Button } from "@/components/ui/button";
import "@/styles/theme.css";

const root = document.getElementById("root")!;

function Popup() {
  const [error, setError] = useState(false);

  return (
    <main className="w-80 max-w-full bg-muted text-foreground">
      <header className="border-b border-border bg-background px-4 py-3">
        <h1 className="text-base font-semibold">Cloudflare Toolkit</h1>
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
