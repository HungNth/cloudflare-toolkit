import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import {
  CHROME_ASSET_NAME,
  LATEST_DOWNLOAD_URL,
  evaluateLatestReleaseResponse,
  fetchLatestRelease,
  validateReleaseMetadata,
} from "../site/release.mjs";

const execFileAsync = promisify(execFile);
const releaseScriptPath = resolve("site/release.mjs");

function startMockGitHub(handler) {
  return new Promise((resolvePromise) => {
    const server = createServer((req, res) => {
      handler(req, res);
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolvePromise({
        baseUrl: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((closeResolve) => server.close(closeResolve)),
      });
    });
  });
}

async function runCli(args, env = {}) {
  try {
    const result = await execFileAsync(process.execPath, [releaseScriptPath, ...args], {
      env: { ...process.env, ...env },
    });
    return { code: 0, stdout: result.stdout, stderr: result.stderr };
  } catch (error) {
    return {
      code: typeof error.code === "number" ? error.code : 1,
      stdout: error.stdout ?? "",
      stderr: error.stderr ?? error.message,
    };
  }
}

test("evaluateLatestReleaseResponse accepts a stable release with uploaded Chrome ZIP", () => {
  const result = evaluateLatestReleaseResponse(200, {
    tag_name: "v0.1.0",
    draft: false,
    prerelease: false,
    assets: [
      { name: "other.zip", state: "uploaded" },
      { name: CHROME_ASSET_NAME, state: "uploaded" },
    ],
  });

  assert.deepEqual(result, {
    available: true,
    tagName: "v0.1.0",
    downloadUrl: LATEST_DOWNLOAD_URL,
  });
  assert.deepEqual(validateReleaseMetadata(result), result);
});

test("evaluateLatestReleaseResponse treats missing ZIP, pending asset, draft, prerelease, and GitHub 404 as unavailable", () => {
  assert.deepEqual(
    evaluateLatestReleaseResponse(200, {
      tag_name: "v0.1.0",
      draft: false,
      prerelease: false,
      assets: [{ name: CHROME_ASSET_NAME, state: "starter" }],
    }),
    { available: false, reason: "missing-asset" },
  );

  assert.deepEqual(
    evaluateLatestReleaseResponse(200, {
      tag_name: "v0.1.0",
      draft: true,
      prerelease: false,
      assets: [{ name: CHROME_ASSET_NAME, state: "uploaded" }],
    }),
    { available: false, reason: "not-stable" },
  );

  assert.deepEqual(
    evaluateLatestReleaseResponse(200, {
      tag_name: "v0.2.0-rc.1",
      draft: false,
      prerelease: true,
      assets: [{ name: CHROME_ASSET_NAME, state: "uploaded" }],
    }),
    { available: false, reason: "not-stable" },
  );

  assert.deepEqual(
    evaluateLatestReleaseResponse(404, { message: "Not Found" }),
    { available: false, reason: "no-release" },
  );
});

test("evaluateLatestReleaseResponse rejects unexpected status codes and malformed payloads", () => {
  assert.throws(() => evaluateLatestReleaseResponse(500, { message: "Server Error" }), /500/);
  assert.throws(() => evaluateLatestReleaseResponse(403, { message: "API rate limit exceeded" }), /403/);
  assert.throws(() => evaluateLatestReleaseResponse(404, { error: "proxy-not-found" }), /404|Not Found/);
  assert.throws(() => evaluateLatestReleaseResponse(200, { assets: [] }), /tag_name/i);
  assert.throws(() => evaluateLatestReleaseResponse(200, { tag_name: "v0.1.0" }), /assets/i);
});

test("CLI writes resolved release JSON when latest release has uploaded Chrome ZIP", async () => {
  const dir = mkdtempSync(join(tmpdir(), "toolkit-release-test-"));
  const outFile = join(dir, "nested", "release.json");
  let requestedPath = "";
  let acceptHeader = "";

  const mock = await startMockGitHub((req, res) => {
    requestedPath = req.url ?? "";
    acceptHeader = req.headers.accept ?? "";
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        tag_name: "v0.1.0",
        draft: false,
        prerelease: false,
        assets: [{ name: CHROME_ASSET_NAME, state: "uploaded" }],
      }),
    );
  });

  try {
    const res = await runCli(["--api-base", mock.baseUrl, "--repo", "HungNth/cloudflare-toolkit", "--out", outFile]);
    assert.equal(res.code, 0, res.stderr);
    assert.equal(requestedPath, "/repos/HungNth/cloudflare-toolkit/releases/latest");
    assert.equal(acceptHeader, "application/vnd.github+json");
    const parsed = JSON.parse(readFileSync(outFile, "utf8"));
    assert.deepEqual(parsed, {
      available: true,
      tagName: "v0.1.0",
      downloadUrl: LATEST_DOWNLOAD_URL,
    });
  } finally {
    await mock.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI writes unavailable metadata on confirmed GitHub 404 or missing asset", async () => {
  const dir = mkdtempSync(join(tmpdir(), "toolkit-release-none-"));
  const out404 = join(dir, "404.json");
  const outNoZip = join(dir, "nozip.json");
  let mode = "404";

  const mock = await startMockGitHub((_req, res) => {
    if (mode === "404") {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: "Not Found", status: "404" }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ tag_name: "v0.1.0", draft: false, prerelease: false, assets: [] }));
  });

  try {
    const res404 = await runCli(["--api-base", mock.baseUrl, "--out", out404]);
    assert.equal(res404.code, 0, res404.stderr);
    assert.equal(JSON.parse(readFileSync(out404, "utf8")).available, false);

    mode = "nozip";
    const resNoZip = await runCli(["--api-base", mock.baseUrl, "--out", outNoZip]);
    assert.equal(resNoZip.code, 0, resNoZip.stderr);
    assert.equal(JSON.parse(readFileSync(outNoZip, "utf8")).available, false);
  } finally {
    await mock.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI exits non-zero without writing output file on HTTP 500, invalid JSON, non-JSON 404, or network failure", async () => {
  const dir = mkdtempSync(join(tmpdir(), "toolkit-release-fail-"));
  let responseMode = "500";

  const mock = await startMockGitHub((_req, res) => {
    if (responseMode === "500") {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: "Internal Server Error" }));
      return;
    }
    if (responseMode === "403") {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: "API rate limit exceeded" }));
      return;
    }
    if (responseMode === "html-404") {
      res.writeHead(404, { "Content-Type": "text/html" });
      res.end("<html>Not found</html>");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end("{not-json");
  });

  try {
    for (const mode of ["500", "403", "html-404", "bad-json"]) {
      responseMode = mode;
      const outPath = join(dir, `${mode}.json`);
      const res = await runCli(["--api-base", mock.baseUrl, "--out", outPath]);
      assert.notEqual(res.code, 0, `expected failure for mode ${mode}`);
      assert.equal(existsSync(outPath), false, `must not write ${outPath} on failure`);
    }

    const deadUrl = mock.baseUrl;
    await mock.close();
    const deadOut = join(dir, "network.json");
    const networkRes = await runCli(["--api-base", deadUrl, "--out", deadOut]);
    assert.notEqual(networkRes.code, 0);
    assert.equal(existsSync(deadOut), false);
    await assert.rejects(() => fetchLatestRelease({ apiBase: deadUrl }));
  } finally {
    await mock.close().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pages workflow supports manual dispatch with pinned actions, least privilege, and release contract", () => {
  const pagesPath = resolve(".github/workflows/pages.yml");
  assert.equal(existsSync(pagesPath), true, ".github/workflows/pages.yml must exist");

  const pagesYaml = readFileSync(pagesPath, "utf8");
  const releaseYaml = readFileSync(resolve(".github/workflows/release.yml"), "utf8");

  assert.match(releaseYaml, /^name:\s*Release Chrome extension\s*$/m);
  assert.match(releaseYaml, /cloudflare-toolkit-chrome\.zip/);

  assert.match(pagesYaml, /^\s*workflow_dispatch:\s*$/m);
  assert.match(pagesYaml, /^permissions:\s*\{\s*\}\s*$/m);
  assert.match(pagesYaml, /^concurrency:\s*\r?\n\s+group:\s*pages\s*\r?\n\s+cancel-in-progress:\s*false\s*$/m);

  const usesMatches = [...pagesYaml.matchAll(/uses:\s*([^\s#]+)/g)].map((m) => m[1]);
  assert.ok(usesMatches.length >= 4, "expected all workflow actions to be declared");
  for (const ref of usesMatches) {
    assert.match(ref, /^actions\/[a-z0-9-]+@[0-9a-f]{40}$/i, `action ref must be pinned to 40-char SHA: ${ref}`);
  }

  assert.match(pagesYaml, /^\s{2}build:\s*$/m);
  assert.match(pagesYaml, /^\s{4}permissions:\s*\r?\n\s{6}contents:\s*read\s*$/m);
  assert.match(pagesYaml, /GH_TOKEN:\s*\$\{\{\s*github\.token\s*\}\}/);
  assert.match(pagesYaml, /node site\/release\.mjs --out "\$RUNNER_TEMP\/release\.json"/);
  assert.match(pagesYaml, /SITE_RELEASE_FILE:\s*\$\{\{\s*runner\.temp\s*\}\}\/release\.json/);
  assert.match(pagesYaml, /SITE_BASE_PATH:\s*\/cloudflare-toolkit\//);
  assert.match(pagesYaml, /pnpm site:build/);
  assert.match(pagesYaml, /upload-pages-artifact@[0-9a-f]{40}[\s\S]*path:\s*dist\/site/);

  const resolveIdx = pagesYaml.indexOf("node site/release.mjs");
  const buildIdx = pagesYaml.indexOf("pnpm site:build");
  const uploadIdx = pagesYaml.indexOf("upload-pages-artifact");
  assert.ok(resolveIdx > 0 && buildIdx > resolveIdx && uploadIdx > buildIdx, "release resolution must run before build and upload");

  assert.match(pagesYaml, /^\s{2}deploy:\s*$/m);
  assert.match(pagesYaml, /^\s{4}needs:\s*build\s*$/m);
  assert.match(pagesYaml, /^\s{4}permissions:\s*\r?\n\s{6}pages:\s*write\s*\r?\n\s{6}id-token:\s*write\s*$/m);
  assert.match(pagesYaml, /environment:\s*\r?\n\s+name:\s*github-pages\s*\r?\n\s+url:\s*\$\{\{\s*steps\.deployment\.outputs\.page_url\s*\}\}/);
  assert.match(pagesYaml, /deploy-pages@[0-9a-f]{40}/);
});

