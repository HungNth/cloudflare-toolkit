import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "Cloudflare Toolkit",
    description: "Open Cloudflare Dashboard from the Chrome toolbar.",
  },
  vite: () => ({ plugins: [tailwindcss()] }),
});
