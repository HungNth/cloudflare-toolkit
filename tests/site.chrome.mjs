import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, relative, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import { LATEST_DOWNLOAD_URL, REPOSITORY_URL, UNAVAILABLE_MESSAGE } from "../site/release.mjs";

const execFileAsync = promisify(execFile);
const BASE_PATH = "/cloudflare-toolkit/";
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".json": "application/json; charset=utf-8",
};

function startChrome(userDataDir) {
  const chromePath =
    process.env.TOOLKIT_CHROME_PATH ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const chrome = spawn(
    chromePath,
    [
      ...(process.env.TOOLKIT_HEADED ? [] : ["--headless"]),
      "--remote-debugging-pipe",
      `--user-data-dir=${userDataDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] },
  );

  const eventHandlers = [];
  let stderr = "";
  chrome.stderr.setEncoding("utf8").on("data", (chunk) => {
    stderr += chunk;
  });

  const pending = new Map();
  let buffer = "";
  let id = 0;

  chrome.stdio[4].setEncoding("utf8").on("data", (chunk) => {
    buffer += chunk;
    const messages = buffer.split("\0");
    buffer = messages.pop();
    for (const message of messages) {
      if (!message) continue;
      const response = JSON.parse(message);
      if (!("id" in response)) {
        for (const handler of eventHandlers) handler(response);
        continue;
      }
      const entry = pending.get(response.id);
      if (!entry) continue;
      pending.delete(response.id);
      clearTimeout(entry.timer);
      if (response.error) entry.reject(new Error(`${entry.method}: ${response.error.message}`));
      else entry.resolve(response.result);
    }
  });

  chrome.stdio[3].on("error", () => {});
  chrome.on("exit", (code) => {
    for (const { reject, timer, method } of pending.values()) {
      clearTimeout(timer);
      reject(new Error(`Chrome exited (${code}) during ${method}: ${stderr.slice(-1300)}`));
    }
    pending.clear();
  });

  function send(method, params = {}, sessionId) {
    return new Promise((resolvePromise, rejectPromise) => {
      const requestId = ++id;
      const timer = setTimeout(() => {
        pending.delete(requestId);
        rejectPromise(new Error(`Timed out: ${method}: ${stderr.slice(-1300)}`));
      }, 15000);
      pending.set(requestId, { method, resolve: resolvePromise, reject: rejectPromise, timer });
      chrome.stdio[3].write(`${JSON.stringify({ id: requestId, method, params, sessionId })}\0`);
    });
  }

  async function close() {
    const exited = new Promise((resolvePromise) => chrome.once("exit", resolvePromise));
    if (chrome.exitCode !== null || chrome.signalCode !== null) return;
    try {
      await send("Browser.close");
    } catch {
      chrome.kill();
    }
    await exited;
  }

  return { send, onEvent: (fn) => eventHandlers.push(fn), close };
}

function serveSubpath(rootDir) {
  return new Promise((resolvePromise) => {
    const resolvedRoot = resolve(rootDir);
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (!url.pathname.startsWith(BASE_PATH)) {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      const relUrlPath = url.pathname.slice(BASE_PATH.length) || "index.html";
      const filePath = resolve(resolvedRoot, relUrlPath);
      const rel = relative(resolvedRoot, filePath);
      if (rel.startsWith("..") || rel.includes(`..${sep}`)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      if (!existsSync(filePath)) {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      const mime = MIME_TYPES[extname(filePath)] ?? "application/octet-stream";
      res.writeHead(200, { "Content-Type": mime });
      res.end(readFileSync(filePath));
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolvePromise({
        url: `http://127.0.0.1:${port}${BASE_PATH}`,
        origin: `http://127.0.0.1:${port}`,
        close: () => new Promise((closeResolve) => server.close(closeResolve)),
      });
    });
  });
}

async function buildSite(releaseMetadata, outDir) {
  const viteBin = resolve("node_modules/vite/bin/vite.js");
  await execFileAsync(process.execPath, [viteBin, "build", "--config", "site/vite.config.mjs", "--outDir", outDir], {
    env: {
      ...process.env,
      SITE_BASE_PATH: BASE_PATH,
      SITE_RELEASE_JSON: JSON.stringify(releaseMetadata),
    },
  });
}

async function eventually(label, fn) {
  for (let i = 0; i < 60; i++) {
    const val = await fn();
    if (val) return val;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function evaluate(send, sessionId, expression) {
  const res = await send(
    "Runtime.evaluate",
    { expression, returnByValue: true, awaitPromise: true },
    sessionId,
  );
  assert(!res.exceptionDetails, res.exceptionDetails?.exception?.description ?? res.exceptionDetails?.text);
  return res.result.value;
}

async function pressKey(send, sessionId, key, windowsVirtualKeyCode) {
  const code = key === " " ? "Space" : key;
  await send(
    "Input.dispatchKeyEvent",
    {
      type: key === "Enter" ? "keyDown" : "rawKeyDown",
      key,
      code,
      windowsVirtualKeyCode,
      ...(key === "Enter" ? { text: "\r" } : {}),
    },
    sessionId,
  );
  await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode }, sessionId);
}

function contrastRatio(rgbA, rgbB) {
  const parse = (rgb) => rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
  const luminance = ([r, g, b]) => {
    const channel = [r, g, b].map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channel[0] + 0.7152 * channel[1] + 0.0722 * channel[2];
  };
  const [l1, l2] = [luminance(parse(rgbA)), luminance(parse(rgbB))].sort((a, b) => b - a);
  return (l1 + 0.05) / (l2 + 0.05);
}

async function openFreshTab(chrome, url) {
  const { targetId } = await chrome.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await chrome.send("Target.attachToTarget", { targetId, flatten: true });
  const consoleErrors = [];
  const exceptions = [];
  const failedHttp = [];

  chrome.onEvent((event) => {
    if (event.sessionId !== sessionId) return;
    if (event.method === "Runtime.consoleAPICalled" && event.params.type === "error") {
      consoleErrors.push(JSON.stringify(event.params.args));
    }
    if (event.method === "Runtime.exceptionThrown") {
      exceptions.push(event.params.exceptionDetails.text);
    }
    if (event.method === "Network.responseReceived" && event.params.response.status >= 400) {
      failedHttp.push(`${event.params.response.status} ${event.params.response.url}`);
    }
  });

  await chrome.send("Page.enable", {}, sessionId);
  await chrome.send("Runtime.enable", {}, sessionId);
  await chrome.send("Network.enable", {}, sessionId);
  await chrome.send(
    "Emulation.setDeviceMetricsOverride",
    { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false },
    sessionId,
  );
  await chrome.send(
    "Emulation.setEmulatedMedia",
    {
      media: "screen",
      features: [
        { name: "prefers-color-scheme", value: "light" },
        { name: "prefers-reduced-motion", value: "no-preference" },
      ],
    },
    sessionId,
  );

  await chrome.send("Page.navigate", { url }, sessionId);
  await eventually("landing page load", () =>
    evaluate(chrome.send, sessionId, "document.readyState === 'complete' && Boolean(document.querySelector('main'))"),
  );

  return {
    targetId,
    sessionId,
    assertClean() {
      assert.deepEqual(consoleErrors, [], `console errors: ${consoleErrors.join("; ")}`);
      assert.deepEqual(exceptions, [], `exceptions: ${exceptions.join("; ")}`);
      assert.deepEqual(failedHttp, [], `failed HTTP: ${failedHttp.join("; ")}`);
    },
  };
}

const workDir = mkdtempSync(join(tmpdir(), "toolkit-site-e2e-"));
const profileDir = join(workDir, "profile");
const distAvailable = join(workDir, "dist-available");
const distUnavailable = join(workDir, "dist-unavailable");

let serverAvailable;
let serverUnavailable;
let chrome;

try {
  await buildSite(
    { available: true, tagName: "v0.1.0", downloadUrl: LATEST_DOWNLOAD_URL },
    distAvailable,
  );
  await buildSite({ available: false, reason: "no-release" }, distUnavailable);

  serverAvailable = await serveSubpath(distAvailable);
  serverUnavailable = await serveSubpath(distUnavailable);
  chrome = startChrome(profileDir);

  // 1. Desktop checks with available release
  const page = await openFreshTab(chrome, serverAvailable.url);
  const desktop = await evaluate(
    chrome.send,
    page.sessionId,
    `(async () => {
      await document.fonts.ready;
      const imgs = [...document.querySelectorAll('main img')];
      for (const img of imgs) {
        img.scrollIntoView({ behavior: 'instant', block: 'center' });
        await img.decode().catch(() => {});
      }
      window.scrollTo({ top: 0, behavior: 'instant' });
      const header = document.querySelector('header');
      const brand = header.querySelector('[data-brand]');
      const controls = header.querySelector('[data-header-controls]');
      const themeBtn = document.querySelector('#theme-trigger');
      const githubLink = header.querySelector('a[href]');
      const cta = document.querySelector('a.button-primary');
      const tag = document.querySelector('[data-release-tag]');
      const unavailable = document.querySelector('[data-release-unavailable]');
      const sections = [...document.querySelectorAll('main section[data-section]')].map((s) => ({
        title: s.querySelector('h2')?.textContent?.trim(),
        href: s.querySelector('a.screenshot-link')?.getAttribute('href'),
        src: s.querySelector('img')?.getAttribute('src'),
        complete: s.querySelector('img')?.complete,
        naturalWidth: s.querySelector('img')?.naturalWidth,
        naturalHeight: s.querySelector('img')?.naturalHeight,
        rect: s.querySelector('img')?.getBoundingClientRect().toJSON(),
      }));
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        interLoaded: document.fonts.check('16px "Inter Variable"'),
        headerHeight: header.getBoundingClientRect().height,
        brandText: brand.textContent.replace(/\\s+/g, ' ').trim(),
        brandRect: brand.getBoundingClientRect().toJSON(),
        controlsRect: controls.getBoundingClientRect().toJSON(),
        themeLabel: themeBtn.getAttribute('aria-label'),
        githubLabel: githubLink.getAttribute('aria-label'),
        githubHref: githubLink.href,
        ctaText: cta?.textContent?.trim(),
        ctaHref: cta?.href,
        ctaColor: cta ? getComputedStyle(cta).color : '',
        ctaBg: cta ? getComputedStyle(cta).backgroundColor : '',
        tagText: tag?.textContent?.trim(),
        hasUnavailable: Boolean(unavailable),
        sections,
      };
    })()`,
  );

  assert.ok(desktop.scrollWidth <= desktop.innerWidth, "desktop must not overflow horizontally");
  assert.equal(desktop.interLoaded, true, "Inter Variable must load from bundled font");
  assert.equal(Math.round(desktop.headerHeight), 56);
  assert.match(desktop.brandText, /Cloudflare\s+Toolkit/i);
  assert.ok(desktop.brandRect.right <= desktop.controlsRect.left, "brand sits left of controls");
  assert.equal(desktop.themeLabel, "Theme");
  assert.match(desktop.githubLabel ?? "", /GitHub/i);
  assert.equal(desktop.githubHref, REPOSITORY_URL);
  assert.equal(desktop.ctaText, "Download for Chrome");
  assert.equal(desktop.ctaHref, LATEST_DOWNLOAD_URL);
  assert.equal(desktop.tagText, "v0.1.0");
  assert.equal(desktop.hasUnavailable, false);
  assert.ok(contrastRatio(desktop.ctaColor, desktop.ctaBg) >= 4.5, "CTA contrast must be >= 4.5:1");

  assert.deepEqual(
    desktop.sections.map((s) => s.title),
    ["Domains", "DNS Records", "Connections", "Vault & Backup"],
  );
  for (const section of desktop.sections) {
    assert.equal(section.complete, true);
    assert.equal(section.naturalWidth, 2880);
    assert.equal(section.naturalHeight, 2000);
    assert.equal(section.href, section.src);
    const ratio = section.rect.width / section.rect.height;
    assert.ok(Math.abs(ratio - 2880 / 2000) < 0.02, `aspect ratio distorted for ${section.title}: ${ratio}`);
    const fullUrl = new URL(section.href, serverAvailable.origin).toString();
    const res = await fetch(fullUrl);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/png");
  }

  // 2. Theme: System default, live OS toggle, keyboard & pointer selection, reload persistence, focus ring
  const lightBg = await evaluate(chrome.send, page.sessionId, "getComputedStyle(document.body).backgroundColor");
  assert.equal(lightBg, "rgb(252, 252, 252)");
  assert.equal(
    await evaluate(chrome.send, page.sessionId, `document.querySelector('[data-theme-option="system"]').getAttribute('aria-checked')`),
    "true",
  );

  await chrome.send(
    "Emulation.setEmulatedMedia",
    { media: "screen", features: [{ name: "prefers-color-scheme", value: "dark" }] },
    page.sessionId,
  );
  await eventually("live OS dark theme", async () =>
    (await evaluate(chrome.send, page.sessionId, "getComputedStyle(document.body).backgroundColor")) === "rgb(20, 20, 20)",
  );
  assert.equal(
    await evaluate(chrome.send, page.sessionId, `document.querySelector('[data-theme-option="system"]').getAttribute('aria-checked')`),
    "true",
  );

  await chrome.send(
    "Emulation.setEmulatedMedia",
    { media: "screen", features: [{ name: "prefers-color-scheme", value: "light" }] },
    page.sessionId,
  );
  await eventually("live OS light theme return", async () =>
    (await evaluate(chrome.send, page.sessionId, "getComputedStyle(document.body).backgroundColor")) === "rgb(252, 252, 252)",
  );

  // Keyboard focus & menu selection -> Dark
  await evaluate(chrome.send, page.sessionId, "document.querySelector('#theme-trigger').focus()");
  const focusInfo = await evaluate(
    chrome.send,
    page.sessionId,
    `(() => {
      const style = getComputedStyle(document.activeElement);
      return { id: document.activeElement.id, outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth };
    })()`,
  );
  assert.equal(focusInfo.id, "theme-trigger");
  assert.equal(focusInfo.outlineStyle, "solid");
  assert.equal(focusInfo.outlineWidth, "2px");

  await pressKey(chrome.send, page.sessionId, "Enter", 13);
  await eventually("theme menu open", () =>
    evaluate(chrome.send, page.sessionId, `!document.querySelector('#theme-menu').hidden`),
  );
  await pressKey(chrome.send, page.sessionId, "ArrowDown", 40);
  await pressKey(chrome.send, page.sessionId, "Enter", 13);

  await eventually("Dark mode applied via keyboard", async () =>
    (await evaluate(chrome.send, page.sessionId, "getComputedStyle(document.body).backgroundColor")) === "rgb(20, 20, 20)",
  );
  assert.equal(
    await evaluate(chrome.send, page.sessionId, `document.querySelector('[data-theme-option="dark"]').getAttribute('aria-checked')`),
    "true",
  );

  await chrome.send("Page.reload", {}, page.sessionId);
  await eventually("reload after Dark selection", () =>
    evaluate(chrome.send, page.sessionId, "document.readyState === 'complete' && Boolean(document.querySelector('#theme-trigger'))"),
  );
  assert.equal(await evaluate(chrome.send, page.sessionId, "getComputedStyle(document.body).backgroundColor"), "rgb(20, 20, 20)");
  assert.equal(
    await evaluate(chrome.send, page.sessionId, `document.querySelector('[data-theme-option="dark"]').getAttribute('aria-checked')`),
    "true",
  );

  // Pointer selection -> Light while OS is dark, persists across reload
  await chrome.send(
    "Emulation.setEmulatedMedia",
    { media: "screen", features: [{ name: "prefers-color-scheme", value: "dark" }] },
    page.sessionId,
  );
  const triggerBox = await evaluate(chrome.send, page.sessionId, "document.querySelector('#theme-trigger').getBoundingClientRect().toJSON()");
  await chrome.send("Input.dispatchMouseEvent", { type: "mousePressed", x: triggerBox.left + 8, y: triggerBox.top + 8, button: "left", clickCount: 1 }, page.sessionId);
  await chrome.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: triggerBox.left + 8, y: triggerBox.top + 8, button: "left", clickCount: 1 }, page.sessionId);
  await eventually("theme menu open by pointer", () =>
    evaluate(chrome.send, page.sessionId, `!document.querySelector('#theme-menu').hidden`),
  );
  const lightBox = await evaluate(chrome.send, page.sessionId, `document.querySelector('[data-theme-option="light"]').getBoundingClientRect().toJSON()`);
  await chrome.send("Input.dispatchMouseEvent", { type: "mousePressed", x: lightBox.left + 12, y: lightBox.top + 8, button: "left", clickCount: 1 }, page.sessionId);
  await chrome.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: lightBox.left + 12, y: lightBox.top + 8, button: "left", clickCount: 1 }, page.sessionId);

  assert.equal(await evaluate(chrome.send, page.sessionId, "getComputedStyle(document.body).backgroundColor"), "rgb(252, 252, 252)");
  await chrome.send("Page.reload", {}, page.sessionId);
  await eventually("reload after Light selection", () =>
    evaluate(chrome.send, page.sessionId, "document.readyState === 'complete' && Boolean(document.querySelector('#theme-trigger'))"),
  );
  assert.equal(await evaluate(chrome.send, page.sessionId, "getComputedStyle(document.body).backgroundColor"), "rgb(252, 252, 252)");
  assert.equal(
    await evaluate(chrome.send, page.sessionId, `document.querySelector('[data-theme-option="light"]').getAttribute('aria-checked')`),
    "true",
  );

  // Return to System and confirm OS dark appearance takes effect live again
  await chrome.send("Input.dispatchMouseEvent", { type: "mousePressed", x: triggerBox.left + 8, y: triggerBox.top + 8, button: "left", clickCount: 1 }, page.sessionId);
  await chrome.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: triggerBox.left + 8, y: triggerBox.top + 8, button: "left", clickCount: 1 }, page.sessionId);
  await eventually("theme menu reopen for System", () =>
    evaluate(chrome.send, page.sessionId, `!document.querySelector('#theme-menu').hidden`),
  );
  const systemBox = await evaluate(chrome.send, page.sessionId, `document.querySelector('[data-theme-option="system"]').getBoundingClientRect().toJSON()`);
  await chrome.send("Input.dispatchMouseEvent", { type: "mousePressed", x: systemBox.left + 12, y: systemBox.top + 8, button: "left", clickCount: 1 }, page.sessionId);
  await chrome.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: systemBox.left + 12, y: systemBox.top + 8, button: "left", clickCount: 1 }, page.sessionId);
  await eventually("System preference follows dark OS again", async () =>
    (await evaluate(chrome.send, page.sessionId, "getComputedStyle(document.body).backgroundColor")) === "rgb(20, 20, 20)",
  );

  // 3. Reduced motion
  await chrome.send(
    "Emulation.setEmulatedMedia",
    {
      media: "screen",
      features: [
        { name: "prefers-color-scheme", value: "light" },
        { name: "prefers-reduced-motion", value: "reduce" },
      ],
    },
    page.sessionId,
  );
  const reducedTransition = await evaluate(chrome.send, page.sessionId, "getComputedStyle(document.querySelector('a.button-primary')).transitionDuration");
  assert.equal(reducedTransition, "0s");

  // 4. Mobile viewport (375 x 812)
  await chrome.send(
    "Emulation.setDeviceMetricsOverride",
    { width: 375, height: 812, deviceScaleFactor: 2, mobile: true },
    page.sessionId,
  );
  const mobile = await evaluate(
    chrome.send,
    page.sessionId,
    `(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      headerRight: document.querySelector('header').getBoundingClientRect().right,
      images: [...document.querySelectorAll('main img')].map((img) => {
        const r = img.getBoundingClientRect();
        return { width: r.width, height: r.height, right: r.right };
      }),
    }))()`,
  );
  assert.ok(mobile.scrollWidth <= mobile.innerWidth, `mobile horizontal overflow: ${mobile.scrollWidth} > ${mobile.innerWidth}`);
  assert.ok(mobile.headerRight <= mobile.innerWidth + 0.5);
  for (const img of mobile.images) {
    assert.ok(img.right <= mobile.innerWidth + 0.5);
    assert.ok(Math.abs(img.width / img.height - 2880 / 2000) < 0.02);
  }
  page.assertClean();

  // 5. Unavailable release build
  const unavailablePage = await openFreshTab(chrome, serverUnavailable.url);
  const unavailableState = await evaluate(
    chrome.send,
    unavailablePage.sessionId,
    `(() => ({
      ctaCount: document.querySelectorAll('a.button-primary').length,
      tagCount: document.querySelectorAll('[data-release-tag]').length,
      unavailableText: document.querySelector('[data-release-unavailable]')?.textContent?.trim(),
    }))()`,
  );
  assert.equal(unavailableState.ctaCount, 0);
  assert.equal(unavailableState.tagCount, 0);
  assert.equal(unavailableState.unavailableText, UNAVAILABLE_MESSAGE);
  unavailablePage.assertClean();

  console.log("site Chrome E2E checks passed");
} finally {
  await chrome?.close().catch(() => {});
  await serverAvailable?.close().catch(() => {});
  await serverUnavailable?.close().catch(() => {});
  rmSync(workDir, { recursive: true, force: true });
}
