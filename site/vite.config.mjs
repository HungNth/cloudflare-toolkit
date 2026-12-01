import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

import {
  LATEST_DOWNLOAD_URL,
  UNAVAILABLE_MESSAGE,
  validateReleaseMetadata,
} from "./release.mjs";

const siteDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(siteDir, "..");

const staticAssets = [
  { fileName: "logo.svg", sourcePath: resolve(repoRoot, "public/icon/logo.svg"), contentType: "image/svg+xml" },
  { fileName: "screenshots/dashboard.png", sourcePath: resolve(repoRoot, "docs/screenshots/dashboard.png"), contentType: "image/png" },
  { fileName: "screenshots/dns-records.png", sourcePath: resolve(repoRoot, "docs/screenshots/dns-records.png"), contentType: "image/png" },
  { fileName: "screenshots/connections.png", sourcePath: resolve(repoRoot, "docs/screenshots/connections.png"), contentType: "image/png" },
  { fileName: "screenshots/settings.png", sourcePath: resolve(repoRoot, "docs/screenshots/settings.png"), contentType: "image/png" },
];

function normalizeBasePath(value) {
  const trimmed = (value ?? "/cloudflare-toolkit/").trim() || "/";
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

function loadReleaseMetadata() {
  if (process.env.SITE_RELEASE_FILE) {
    const raw = readFileSync(resolve(process.env.SITE_RELEASE_FILE), "utf8");
    return validateReleaseMetadata(JSON.parse(raw));
  }
  if (process.env.SITE_RELEASE_JSON) {
    return validateReleaseMetadata(JSON.parse(process.env.SITE_RELEASE_JSON));
  }
  return { available: false };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderHeroReleaseControl(release) {
  if (release.available) {
    const href = escapeHtml(LATEST_DOWNLOAD_URL);
    const tag = escapeHtml(release.tagName);
    return [
      '<div class="hero-actions">',
      `  <a class="button-primary" href="${href}">Download for Chrome</a>`,
      `  <span class="release-tag" data-release-tag>${tag}</span>`,
      "</div>",
    ].join("\n");
  }
  return [
    '<div class="hero-actions">',
    `  <p class="release-unavailable" data-release-unavailable>${escapeHtml(UNAVAILABLE_MESSAGE)}</p>`,
    "</div>",
  ].join("\n");
}

function toolkitSitePlugin(basePath, release) {
  const assetByFileName = new Map(staticAssets.map((asset) => [asset.fileName, asset]));

  return {
    name: "toolkit-site",
    transformIndexHtml(html) {
      return html
        .replaceAll("<!-- %HERO_RELEASE_CONTROL% -->", renderHeroReleaseControl(release))
        .replaceAll("%SITE_BASE%", basePath);
    },
    generateBundle() {
      for (const asset of staticAssets) {
        this.emitFile({
          type: "asset",
          fileName: asset.fileName,
          source: readFileSync(asset.sourcePath),
        });
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? "").split("?")[0];
        if (!pathname.startsWith(basePath)) {
          next();
          return;
        }
        const asset = assetByFileName.get(pathname.slice(basePath.length));
        if (!asset) {
          next();
          return;
        }
        res.setHeader("Content-Type", asset.contentType);
        res.end(readFileSync(asset.sourcePath));
      });
    },
  };
}

const basePath = normalizeBasePath(process.env.SITE_BASE_PATH);
const releaseMetadata = loadReleaseMetadata();

export default defineConfig({
  root: siteDir,
  publicDir: false,
  base: basePath,
  plugins: [toolkitSitePlugin(basePath, releaseMetadata)],
  build: {
    outDir: resolve(repoRoot, "dist/site"),
    emptyOutDir: true,
  },
});
