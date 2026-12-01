import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

export default defineConfig({
  webExt: {
    disabled: true,
  },
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "Cloudflare Toolkit",
    description: "Manage DNS across Cloudflare accounts.",
    minimum_chrome_version: "140",
    action: { default_title: "Cloudflare Toolkit" },
    permissions: ["storage"],
    host_permissions: ["https://api.cloudflare.com/*"],
  },
  vite: () => ({ plugins: [tailwindcss()] }),
});
