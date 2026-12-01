import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const REPOSITORY = "HungNth/cloudflare-toolkit";
export const REPOSITORY_URL = "https://github.com/HungNth/cloudflare-toolkit";
export const CHROME_ASSET_NAME = "cloudflare-toolkit-chrome.zip";
export const LATEST_DOWNLOAD_URL = `${REPOSITORY_URL}/releases/latest/download/${CHROME_ASSET_NAME}`;
export const UNAVAILABLE_MESSAGE = "First release coming soon";

export function evaluateLatestReleaseResponse(status, body) {
  if (status === 404) {
    if (body && typeof body === "object" && body.message === "Not Found") {
      return { available: false, reason: "no-release" };
    }
    throw new Error("Unexpected GitHub 404 response while looking up latest release");
  }

  if (status !== 200) {
    throw new Error(`Unexpected GitHub Releases response: HTTP ${status}`);
  }

  if (!body || typeof body !== "object") {
    throw new Error("Malformed GitHub Releases response payload");
  }
  if (typeof body.tag_name !== "string" || body.tag_name.trim().length === 0) {
    throw new Error("GitHub Release response is missing tag_name");
  }
  if (!Array.isArray(body.assets)) {
    throw new Error("GitHub Release response is missing assets");
  }

  if (body.draft === true || body.prerelease === true) {
    return { available: false, reason: "not-stable" };
  }

  const hasChromeZip = body.assets.some(
    (asset) => asset && asset.name === CHROME_ASSET_NAME && asset.state === "uploaded",
  );
  if (!hasChromeZip) {
    return { available: false, reason: "missing-asset" };
  }

  return {
    available: true,
    tagName: body.tag_name.trim(),
    downloadUrl: LATEST_DOWNLOAD_URL,
  };
}

export function validateReleaseMetadata(data) {
  if (!data || typeof data !== "object" || typeof data.available !== "boolean") {
    throw new Error("Invalid release metadata: expected boolean 'available'");
  }
  if (data.available) {
    if (typeof data.tagName !== "string" || data.tagName.trim().length === 0) {
      throw new Error("Invalid release metadata: available release requires non-empty 'tagName'");
    }
    if (data.downloadUrl !== LATEST_DOWNLOAD_URL) {
      throw new Error(`Invalid release metadata: 'downloadUrl' must be ${LATEST_DOWNLOAD_URL}`);
    }
    return {
      available: true,
      tagName: data.tagName.trim(),
      downloadUrl: LATEST_DOWNLOAD_URL,
    };
  }
  return typeof data.reason === "string"
    ? { available: false, reason: data.reason }
    : { available: false };
}

export async function fetchLatestRelease({
  repo = REPOSITORY,
  apiBase = "https://api.github.com",
  token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "",
  fetchImpl = fetch,
} = {}) {
  const endpoint = `${apiBase.replace(/\/+$/, "")}/repos/${repo}/releases/latest`;
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "cloudflare-toolkit-site-build",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetchImpl(endpoint, {
    headers,
    signal: AbortSignal.timeout(15000),
  });

  if (response.status !== 200 && response.status !== 404) {
    return evaluateLatestReleaseResponse(response.status, null);
  }

  let payload;
  try {
    payload = await response.json();
  } catch (error) {
    throw new Error(
      `Failed to parse GitHub Releases JSON (HTTP ${response.status}): ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  return validateReleaseMetadata(evaluateLatestReleaseResponse(response.status, payload));
}

function parseCliArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out" || arg === "--api-base" || arg === "--repo") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`Missing value for ${arg}`);
      }
      options[arg] = value;
      i += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

const isEntrypoint =
  Boolean(process.argv[1]) && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isEntrypoint) {
  try {
    const args = parseCliArgs(process.argv.slice(2));
    const metadata = await fetchLatestRelease({
      repo: args["--repo"] ?? REPOSITORY,
      apiBase: args["--api-base"] ?? "https://api.github.com",
    });
    const output = `${JSON.stringify(metadata, null, 2)}\n`;
    if (args["--out"]) {
      const outPath = resolve(args["--out"]);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, output, "utf8");
    } else {
      process.stdout.write(output);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
