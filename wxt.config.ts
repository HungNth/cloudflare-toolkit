import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: {
    minimum_chrome_version: "140",
    permissions: ["storage"],
    host_permissions: ["https://api.cloudflare.com/*"],
    name: "Cloudflare Toolkit",
    description: "Manage DNS across Cloudflare accounts.",
  },
  vite: () => ({ plugins: [tailwindcss()] }),
});
