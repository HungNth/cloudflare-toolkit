import { createRoot } from "react-dom/client";
import { browser } from "wxt/browser";

import { Button } from "@/components/ui/button";
import "@/styles/theme.css";

const root = document.getElementById("root")!;

createRoot(root).render(
  <main className="w-80 max-w-full bg-muted text-foreground">
    <header className="border-b border-border bg-background px-4 py-3">
      <h1 className="text-base font-semibold">Cloudflare Toolkit</h1>
    </header>
    <div className="p-4">
      <Button
        className="w-full"
        type="button"
        onClick={() => void browser.tabs.create({ url: "https://dash.cloudflare.com/" })}
      >
        Open Cloudflare Dashboard
      </Button>
    </div>
  </main>,
);
