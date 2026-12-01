import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, pbkdf2Sync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Use a disposable Chrome profile and intercept Cloudflare at the HTTP boundary.
const profile = mkdtempSync(join(tmpdir(), 'toolkit-dns-profile.'));
function startChrome(userDataDir = profile) {
  const chrome = spawn(process.env.TOOLKIT_CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    ...(process.env.TOOLKIT_HEADED ? [] : ['--headless']),
    '--host-resolver-rules=MAP api.cloudflare.com ~NOTFOUND',
    '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    `--user-data-dir=${userDataDir}`, '--no-first-run', '--no-default-browser-check', 'data:text/html,Toolkit%20test%20tab',
  ], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  const events = new Map();
  let stderr = '';
  chrome.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  const pending = new Map();
  let buffer = '';
  let id = 0;
  chrome.stdio[4].setEncoding('utf8').on('data', chunk => {
    buffer += chunk;
    const messages = buffer.split('\0');
    buffer = messages.pop();
    for (const message of messages) {
      const response = JSON.parse(message);
      if (response.method === 'Runtime.exceptionThrown') {
        console.error(response.params.exceptionDetails.exception?.description ?? response.params.exceptionDetails.text);
      }
      if (response.method === 'Fetch.requestPaused') {
        void events.get(response.sessionId)?.(response.params).catch((error) => {
          console.error(error);
          chrome.kill();
        });
      }
      if (!pending.has(response.id)) continue;
      const { resolve, reject, timer, method } = pending.get(response.id);
      pending.delete(response.id);
      clearTimeout(timer);
      if (response.error) reject(new Error(`${method}: ${response.error.message}`));
      else resolve(response.result);
    }
  });
  chrome.stdio[3].on('error', () => {});
  chrome.on('exit', code => {
    for (const { reject, timer, method } of pending.values()) {
      clearTimeout(timer);
      reject(new Error(`Chrome exited (${code}) during ${method}: ${stderr.slice(-1300)}`));
    }
    pending.clear();
  });

  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const requestId = ++id;
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error(`Timed out: ${method}: ${stderr.slice(-1300)}`));
      }, 10000);
      pending.set(requestId, { method, resolve, reject, timer });
      chrome.stdio[3].write(JSON.stringify({ id: requestId, method, params, sessionId }) + '\0');
    });
  }

  async function close() {
    const exited = new Promise(resolve => chrome.once('exit', resolve));
    if (chrome.exitCode !== null || chrome.signalCode !== null) return;
    try { await send('Browser.close'); } catch { chrome.kill(); }
    await exited;
  }
  return { send, events, close };
}

let chrome = startChrome();
const send = (...args) => chrome.send(...args);

async function eventually(label, check) {
  for (let step = 0; step < 60; step++) {
    const result = await check();
    if (result) return result;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function targets() {
  return (await send('Target.getTargets', { filter: [{}] })).targetInfos;
}

async function evaluate(session, expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, session);
  assert(!result.exceptionDetails, result.exceptionDetails?.text);
  return result.result.value;
}

async function pressKey(session, key, windowsVirtualKeyCode, modifiers = 0) {
  const code = key === ' ' ? 'Space' : key;
  await send('Input.dispatchKeyEvent', {
    type: key === 'Enter' ? 'keyDown' : 'rawKeyDown',
    key, code, windowsVirtualKeyCode, modifiers,
    ...(key === 'Enter' ? { text: '\r' } : {}),
  }, session);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode, modifiers }, session);
}

const zoneA = { id: "zone-a", name: "example.test", status: "active", account: { id: "a".repeat(32), name: "Acme" } };
const zoneB = { id: "zone-b", name: "example.test", status: "pending", account: { id: "b".repeat(32), name: "Bureau" } };
const zoneEmpty = { id: "zone-empty", name: "empty.test", account: zoneA.account, status: "initializing", type: "full", name_servers: [] };
const zoneDenied = {
  id: "zone-denied", name: "denied.test", account: zoneA.account, status: "pending", type: "partial",
  name_servers: ["not-for-delegation.test"],
};
const acmeCollisionAccount = { id: `${"c".repeat(28)}aaaa`, name: "Acme" };
const cedarAccount = { id: "d".repeat(32), name: "Cedar" };
const zoneAcmeCollision = { id: "zone-acme-2", name: "example.test", account: acmeCollisionAccount };
const zonePrefix = { id: "zone-prefix", name: "example.test.org", account: acmeCollisionAccount };
const zoneSubstring = { id: "zone-substring", name: "sub.example.test", account: cedarAccount };
const zoneAardvark = { id: "zone-aardvark", name: "aardvark.test", account: cedarAccount };
const discoveredZone = { id: "zone-discovered", name: "discovered.test", account: zoneA.account };
let discoverMore = false;
const firstToken = "toolkit-test-first-token";
const secondToken = "toolkit-test-second-token";
const catalogTokenZ = "toolkit-test-catalog-z";
const catalogEmailZ = "zeta@example.test";
const catalogTokenA = "toolkit-test-catalog-a";
const catalogEmailA = "alpha@example.test";
const bureauToken = "toolkit-test-bureau-account-token";
const bureauEmail = "bureau@example.test";
const emptyToken = "toolkit-test-empty-account-token";
const emptyEmail = "empty-account@example.test";
const emptyAccount = { id: "e".repeat(32), name: "Empty Cloudflare account" };
const unavailableToken = "toolkit-test-unavailable-account-token";
const unavailableEmail = "unavailable-account@example.test";
const nameservers = ["ada.ns.cloudflare.com", "bob.ns.cloudflare.com"];
const onboardedZones = [];
const replacementToken = "toolkit-test-replacement-token";
const firstEmail = "first@example.test";
const secondEmail = "second@example.test";
const password = "toolkit test vault password";
const denied = new Set();
let delayOverlap = false;
let navigationZoneResponse;
const zoneDiscovery = new Map();
let zoneDetailResponse;
let pauseResponse;
let recordReadHandler;
let recordWriteOverride;
let batchFailure = null;
let exportFailure = false;
const zoneFile = Buffer.from([
  "\uFEFF;; Cloudflare DNS export",
  "$ORIGIN example.test.",
  "@\t3600\tIN\tSOA\tada.ns.cloudflare.com. dns.cloudflare.com. 1 7200 3600 86400 3600",
  "@\t3600\tIN\tNS\tada.ns.cloudflare.com.",
  "www\t1\tIN\tA\t192.0.2.1 ; café cf_tags=environment:test,cf-proxied:true",
  "@\t300\tIN\tMX\t10 mail.example.test.",
  '@\t300\tIN\tTXT\t"example text; still TXT"',
  "",
].join("\r\n"));
const requests = [];
const importZoneFile = '$ORIGIN example.co.uk.\r\n' +
  '@ 300 IN TXT "v=example; mode=test"\r\n' +
  'imported 300 IN A 192.0.2.77 ; cf_tags=cf-proxied:false\r\n';
const importLimit = 256 * 1024;
const maxImportZoneFile = `${importZoneFile};`.padEnd(importLimit - 2, ' ') + '\r\n';
const importPath = '/client/v4/zones/zone-example.co.uk/dns_records/import';
let importFailure;
const caa = { id: "caa", type: "CAA", name: zoneA.name, data: { tag: "issue", value: "issuer.test" }, ttl: 60 };
const original = { id: "original", type: "A", name: "www.example.test", content: "192.0.2.1", ttl: 300, proxiable: true, proxied: false, comment: "keep me" };
const similar = { ...original, id: "similar", content: "192.0.2.2" };
const proxiedCname = { id: "cname-proxied", type: "CNAME", name: "app.example.test", content: "edge.example.test", ttl: 1, proxiable: true, proxied: true };
const unproxiableA = { id: "a-unproxiable", type: "A", name: "direct.example.test", content: "192.0.2.3", ttl: 300, proxiable: false, proxied: false };
const srv = { id: "srv", type: "SRV", name: "_sip._tcp.example.test", data: { priority: 10, weight: 5, port: 5060, target: "sip.example.test" }, ttl: 120 };
const zoneRecords = new Map([
  [zoneA.id, [original, similar, caa]],
  [zoneB.id, [{ ...original, id: "bureau-a", content: "198.51.100.1" }]],
  [zoneAcmeCollision.id, [{ ...original, id: "acme2-a", content: "198.51.100.11" }]],
  [zonePrefix.id, [{ ...original, id: "prefix-a", content: "198.51.100.12" }]],
  [zoneSubstring.id, [{ ...original, id: "sub-a", content: "198.51.100.13" }]],
  [zoneAardvark.id, [{ ...original, id: "aardvark-a", content: "198.51.100.14" }]],
  [zoneEmpty.id, []],
]);

async function cloudflare(request) {
  const { method, headers, url } = request;
  const token = Object.entries(headers).find(([name]) => name.toLowerCase() === "authorization")?.[1].replace(/^Bearer /, "");
  const { pathname, searchParams } = new URL(url);
  const page = Number(searchParams.get("page") ?? 1);
  if (pathname.endsWith("/dns_records/import")) {
    assert.equal(method, "POST");
    const importMatch = pathname.match(/^\/client\/v4\/zones\/([^/]+)\/dns_records\/import$/);
    const zoneId = importMatch?.[1];
    if (pathname === importPath) assert.equal(token, bureauToken);
    else assert(zoneId && token !== firstToken && [secondToken, replacementToken, bureauToken, emptyToken].includes(token), pathname);
    const contentType = Object.entries(headers).find(([name]) => name.toLowerCase() === "content-type")?.[1];
    assert.match(contentType, /^multipart\/form-data; boundary=/i);
    const payload = request.postDataEntries?.length
      ? Buffer.concat(request.postDataEntries.map(({ bytes }) => Buffer.from(bytes, "base64")))
      : request.postData;
    const form = await new Response(payload, { headers: { "Content-Type": contentType } }).formData();
    const file = form.get("file");
    assert(file instanceof File);
    assert.deepEqual([...form.keys()].sort(), ["file", "proxied"]);
    requests.push({ method, pathname, token, body: {
      name: file.name, bytes: Buffer.from(await file.arrayBuffer()), proxied: form.get("proxied"),
    }, page });
    const failure = importFailure;
    importFailure = undefined;
    if (failure) return failure;
    const records = zoneRecords.get(zoneId);
    if (form.get("proxied") === "true") {
      const name = pathname === importPath ? "imported.example.co.uk" : `imported.${zoneId}`;
      records.push({ ...original, id: pathname === importPath ? "imported" : `imported-${zoneId}`, name, content: "192.0.2.77" });
      return { result: { total_records_parsed: 2, recs_added: 1 } };
    }
    return {
      result: { total_records_parsed: 2, recs_added: 0 },
      errors: [{ code: 81053, message: "The imported record already exists." }],
      messages: [{ code: 1000, message: "Cloudflare kept the existing record." }],
    };
  }
  const body = request.postData ? JSON.parse(request.postData) : undefined;
  requests.push({ method, pathname, token, body, page });
  if (denied.has(token) || token === unavailableToken) return { status: 401 };
  if (pathname.endsWith("/tokens/verify")) {
    const account = token === bureauToken ? zoneB.account : token === emptyToken ? emptyAccount : null;
    return account && pathname === `/client/v4/accounts/${account.id}/tokens/verify`
      ? { result: { id: "account-token-id", status: "active" } }
      : { status: 403 };
  }
  const knownTokens = [firstToken, secondToken, replacementToken, bureauToken, emptyToken, catalogTokenZ, catalogTokenA];
  function tokenZonePages(tokenValue) {
    return tokenValue === firstToken ? [[zoneA], [zoneB, zoneEmpty, zoneDenied]]
      : tokenValue === bureauToken ? [[zoneB, ...onboardedZones.filter(({ account }) => account.id === zoneB.account.id)]]
      : tokenValue === emptyToken ? [onboardedZones.filter(({ account }) => account.id === emptyAccount.id)]
      : tokenValue === catalogTokenZ ? [[zoneAardvark, zonePrefix]]
      : tokenValue === catalogTokenA ? [[zoneAcmeCollision, zonePrefix, zoneSubstring]]
      : tokenValue === secondToken ? (discoverMore ? [[zoneA], [discoveredZone]] : [[zoneA]])
      : tokenValue === replacementToken ? [[zoneA]]
      : [];
  }
  if (pathname === "/client/v4/zones") {
    if (method === "POST") {
      const account = token === bureauToken ? zoneB.account : token === emptyToken ? emptyAccount : null;
      if (!account || body.account.id !== account.id) return { status: 403 };
      if (body.name === "refused.test") return { status: 403 };
      if (body.name === "duplicate.test") return { status: 200, code: 1061 };
      const zone = { account, id: `zone-${body.name}`, name: body.name, status: "pending", type: "full", name_servers: nameservers };
      onboardedZones.push(zone);
      zoneRecords.set(zone.id, []);
      if (body.name === "uncertain.test") return { networkError: true };
      if (body.name === "navigation.test") await navigationZoneResponse;
      return { result: zone };
    }
    const respond = zoneDiscovery.get(token);
    if (respond) return respond();
    const pages = tokenZonePages(token);
    return { result: pages[page - 1] ?? [], total: pages.length };
  }

  const zoneMatch = pathname.match(/^\/client\/v4\/zones\/([^/]+)$/);
  if (zoneMatch) {
    const [, zoneId] = zoneMatch;
    if (method === "PATCH") {
      const zone = tokenZonePages(token).flat().find(({ id }) => id === zoneId);
      assert(zone);
      assert.deepEqual(Object.keys(body), ["paused"]);
      assert.equal(typeof body.paused, "boolean");
      if (pauseResponse && !pauseResponse.apply) return pauseResponse;
      zone.paused = body.paused;
      return pauseResponse ?? { result: zone };
    }
    if (zoneDetailResponse) {
      const override = await zoneDetailResponse({ zoneId, token, method, pathname });
      if (override) return override;
    }
    assert.equal(method, "GET");
    if (!knownTokens.includes(token)) return { status: 403 };
    const found = tokenZonePages(token).flat().find(({ id }) => id === zoneId);
    if (!found) return { status: 404, code: 7003 };
    return { result: found };
  }

  function zoneForbidden(zoneId) {
    if (!knownTokens.includes(token)) return true;
    if (token === bureauToken && zoneId !== zoneB.id && !onboardedZones.some(({ id }) => id === zoneId)) return true;
    if (token === emptyToken && !onboardedZones.some(({ id, account }) => id === zoneId && account.id === emptyAccount.id)) return true;
    if (token === catalogTokenZ && ![zoneAardvark.id, zonePrefix.id].includes(zoneId)) return true;
    if (token === catalogTokenA && ![zoneAcmeCollision.id, zonePrefix.id, zoneSubstring.id].includes(zoneId)) return true;
    if ([secondToken, replacementToken].includes(token) && zoneId !== zoneA.id) return true;
    return zoneId === zoneDenied.id;
  }

  const batchMatch = pathname.match(/^\/client\/v4\/zones\/([^/]+)\/dns_records\/batch$/);
  if (batchMatch) {
    assert.equal(method, "POST");
    const [, zoneId] = batchMatch;
    assert(knownTokens.includes(token));
    if (zoneForbidden(zoneId) || token === firstToken) return { status: 403 };
    const records = zoneRecords.get(zoneId);
    assert(records, zoneId);
    const failure = batchFailure;
    batchFailure = null;
    if (failure && !failure.applyBeforeDrop) return failure;
    const deleted = [];
    for (const item of body?.deletes ?? []) {
      const index = records.findIndex(({ id }) => id === item.id);
      assert(index >= 0, item.id);
      records.splice(index, 1);
      deleted.push({ id: item.id });
    }
    const patched = [];
    for (const patch of body?.patches ?? []) {
      const index = records.findIndex(({ id }) => id === patch.id);
      assert(index >= 0, patch.id);
      const { id: _id, ...fields } = patch;
      records[index] = { ...records[index], ...fields };
      patched.push(records[index]);
    }
    if (failure?.networkError) return { networkError: true };
    return { result: { deletes: deleted, patches: patched } };
  }

  const match = pathname.match(/^\/client\/v4\/zones\/([^/]+)\/dns_records(?:\/([^/]+))?$/);
  assert(match, pathname);
  const [, zoneId, recordId] = match;
  assert(knownTokens.includes(token));
  if (zoneForbidden(zoneId)) return { status: 403 };
  if (recordId === "export") {
    assert.equal(method, "GET");
    assert.equal(searchParams.size, 0);
    assert.equal(Object.entries(headers).find(([name]) => name.toLowerCase() === "accept")?.[1], "text/plain");
    return exportFailure
      ? { status: 400, code: 81040, message: "This zone could not be exported." }
      : { file: zoneFile };
  }
  const records = zoneRecords.get(zoneId);
  assert(records, zoneId);
  if (method === "GET" && recordReadHandler) {
    const custom = await recordReadHandler({ zoneId, token, page, records });
    if (custom) return custom;
  }
  if (method === "GET") return { result: records.slice((page - 1) * 2, page * 2), total: Math.ceil(records.length / 2) };
  if (recordWriteOverride) {
    const override = await recordWriteOverride({ zoneId, recordId, method, token, body });
    if (override) return override;
  }
  if (token === firstToken || body?.name === "refused.example.test") return { status: 403 };
  if (method === "POST") {
    const record = { ...body, id: `created-${body.type}`, comment: "preserve via PATCH" };
    records.push(record);
    return { result: record };
  }
  const index = records.findIndex(({ id }) => id === recordId);
  assert(index >= 0, recordId);
  if (method === "DELETE") {
    records.splice(index, 1);
    return { result: { id: recordId } };
  }
  assert.equal(method, "PATCH");
  records[index] = { ...records[index], ...body };
  return { result: records[index] };
}

async function openDashboard(url) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const tab = await attachDashboard(targetId);
  await send("Page.navigate", { url }, tab.id);
  return tab;
}

async function attachDashboard(targetId) {
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  chrome.events.set(sessionId, async ({ requestId, request }) => {
    const { status = 200, result, total, code, networkError, file, message, errors, messages } = await cloudflare(request);
    if (networkError) {
      await send("Fetch.failRequest", { requestId, errorReason: "TimedOut" }, sessionId);
      return;
    }
    if (delayOverlap && request.url.endsWith("/zones?page=1") &&
        Object.values(request.headers).includes(`Bearer ${secondToken}`)) await delay(700);
    const envelope = status === 200 && code === undefined
      ? { success: true, result, errors, messages, ...(total != null && { result_info: { total_pages: total } }) }
      : { success: false, errors: [{ code: code ?? 10000, message: message ?? "This vendor message should stay hidden" }] };
    await send("Fetch.fulfillRequest", {
      requestId, responseCode: status,
      responseHeaders: [{ name: "Content-Type", value: file ? "text/plain; charset=utf-8" : "application/json" }],
      body: (file ?? Buffer.from(JSON.stringify(envelope))).toString("base64"),
    }, sessionId);
  });
  await send("Fetch.enable", { patterns: [{ urlPattern: "https://api.cloudflare.com/*" }] }, sessionId);
  return { targetId, id: sessionId };
}

function buttons(label, scope) {
  return `Array.from(document.querySelectorAll(${JSON.stringify(scope ? scope + " button" : "button, nav a[href]")})).filter(button =>
    !button.disabled && !button.closest('[role="dialog"][data-closed], [role="alertdialog"][data-closed], [role="menu"][data-closed]') && (button.getAttribute("aria-label") ?? button.textContent.trim()) === ${JSON.stringify(label)})`;
}

async function mouseClickPoint(tab, point) {
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, button: "left", clickCount: 1, ...point }, tab.id);
  }
}

async function click(tab, label, scope, index = 0) {
  const point = await eventually(label, () => evaluate(tab.id, `(() => {
    const node = ${buttons(label, scope)}[${index}];
    if (!node) return null;
    node.scrollIntoView({ block: "center", inline: "center" });
    const box = node.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  })()`));
  await mouseClickPoint(tab, point);
}

async function fill(tab, name, value) {
  const selector = JSON.stringify(`input[name="${name}"]`);
  await eventually(name, () => evaluate(tab.id, `(() => {
    const input = document.querySelector(${selector});
    if (!input) return false;
    input.focus();
    input.select();
    return true;
  })()`));
  await send("Input.insertText", { text: String(value) }, tab.id);
}

async function see(tab, contents, selector = "body") {
  await eventually(contents, () => evaluate(tab.id,
    `document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(contents)})`,
  ));
}

async function selectOption(tab, name, value) {
  const selector = JSON.stringify(`select[name="${name}"]`);
  await eventually(name, () => evaluate(tab.id, `(() => {
    const select = document.querySelector(${selector});
    if (!select) return false;
    const choice = [...select.options].find(option =>
      option.value === ${JSON.stringify(value)} || option.textContent.includes(${JSON.stringify(value)}));
    if (!choice) return false;
    select.value = choice.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`));
}

async function connect(tab, email, token, { replace = false, account = false } = {}) {
  if (!replace) {
    await click(tab, "Add connection");
    await fill(tab, "email", email);
    await selectOption(tab, "tokenType", account ? "account" : "user");
  } else if (account) {
    await selectOption(tab, "tokenType", "account");
  }
  await fill(tab, "token", token);
  await click(tab, replace ? "Replace token" : "Save connection", '[role="dialog"]');
  await eventually("connection form closed", () => evaluate(tab.id, '!document.querySelector("[role=dialog]")'));
}

async function removeConnectionRow(tab, email) {
  const row = await evaluate(tab.id, `[...document.querySelectorAll('li:has(p)')].findIndex(li => li.textContent.includes(${JSON.stringify(email)}))`);
  assert(row >= 0, `Connection row missing: ${email}`);
  await click(tab, "Remove", 'li:has(p)', row);
  await click(tab, "Remove connection", '[role="alertdialog"]');
  await eventually("connection removed", () => evaluate(tab.id, `!document.body.textContent.includes(${JSON.stringify(email)})`));
}

async function exerciseTokenDetection(tab) {
  const dialog = '[role="dialog"]';
  await click(tab, "Add connection");
  const initial = await evaluate(tab.id, `(() => {
    const select = document.querySelector('[role="dialog"] select[name="tokenType"]');
    return { value: select.value, options: [...select.options].map(option => option.value) };
  })()`);
  assert.deepEqual(initial, { value: "account", options: ["account", "user"] });

  const detectedUserEmail = "detected-user@example.test";
  await fill(tab, "email", detectedUserEmail);
  await fill(tab, "token", "cfut_test-user-token");
  await eventually("cfut_ selects User API Token", () => evaluate(tab.id, 'document.querySelector(\'[role="dialog"] select[name="tokenType"]\').value === "user"'));
  await click(tab, "Save connection", dialog);
  await eventually("connection form closed", () => evaluate(tab.id, '!document.querySelector("[role=dialog]")'));

  await click(tab, "Add connection");
  const detectedAccountEmail = "detected-account@example.test";
  await fill(tab, "email", detectedAccountEmail);
  await selectOption(tab, "tokenType", "user");
  await fill(tab, "token", "cfat_test-account-token");
  await eventually("cfat_ selects Account API Token", () => evaluate(tab.id, 'document.querySelector(\'[role="dialog"] select[name="tokenType"]\').value === "account"'));
  await selectOption(tab, "tokenType", "user");
  await click(tab, "Save connection", dialog);
  await eventually("connection form closed", () => evaluate(tab.id, '!document.querySelector("[role=dialog]")'));

  const manualUserEmail = "manual-user@example.test";
  await connect(tab, manualUserEmail, "unprefixed-user-token", { account: false });
  const manualAccountEmail = "manual-account@example.test";
  await click(tab, "Add connection");
  await fill(tab, "email", manualAccountEmail);
  await fill(tab, "token", "unprefixed-account-token");
  await click(tab, "Save connection", dialog);
  await eventually("connection form closed", () => evaluate(tab.id, '!document.querySelector("[role=dialog]")'));

  await click(tab, "Connections");
  const expectedTypes = [
    [detectedUserEmail, "User API Token"],
    [detectedAccountEmail, "Account API Token"],
    [manualUserEmail, "User API Token"],
    [manualAccountEmail, "Account API Token"],
  ];
  for (const [email, label] of expectedTypes) {
    await eventually(`${email} is ${label}`, () => evaluate(tab.id, `(() => {
      const row = [...document.querySelectorAll('li:has(p)')].find(li => li.textContent.includes(${JSON.stringify(email)}));
      return Boolean(row && row.textContent.includes(${JSON.stringify(label)}));
    })()`));
  }
  for (const [email] of expectedTypes) await removeConnectionRow(tab, email);
  await click(tab, "Domains");
  console.log("Token type defaults to Account API Token, detects cfat_/cfut_, and preserves manual choice for unprefixed tokens");
}

async function exerciseReplacementTokenDetection(tab) {
  const email = "replace-types@example.test";
  const dialog = '[role="dialog"]';
  const row = "main li:has(p)";
  const tokenType = `document.querySelector('${dialog} select[name="tokenType"]').value`;
  await connect(tab, email, "original-user-token");
  await click(tab, "Connections");

  const cases = [
    { initial: "user", token: "  cfat_replacement-account  ", input: "account", manual: "user", saved: "Account API Token" },
    { initial: "account", token: "  cfut_replacement-user  ", input: "user", manual: "account", saved: "User API Token" },
    { initial: "user", token: "unprefixed-replacement", input: "account", manual: "account", saved: "Account API Token" },
  ];
  for (const { initial, token, input, manual, saved } of cases) {
    await click(tab, "Replace token", row);
    await see(tab, email, dialog);
    assert.equal(await evaluate(tab.id, tokenType), initial);
    await selectOption(tab, "tokenType", manual);
    await fill(tab, "token", token);
    await eventually(`replacement input selects ${input}`, async () => await evaluate(tab.id, tokenType) === input);
    if (input !== manual) await selectOption(tab, "tokenType", manual);
    await click(tab, "Replace token", dialog);
    await eventually("replacement form closed", () => evaluate(tab.id, '!document.querySelector("[role=dialog]")'));
    await see(tab, saved, row);
    await see(tab, email, row);
    assert.equal(await evaluate(tab.id, `document.querySelectorAll(${JSON.stringify(row)}).length`), 1);
  }

  await click(tab, "Replace token", row);
  assert.equal(await evaluate(tab.id, tokenType), "account");
  await click(tab, "Cancel", dialog);
  await removeConnectionRow(tab, email);
  await click(tab, "Domains");
  console.log("Replace token detects prefixes in both directions and reopens with the saved token type for the same connection");
}

function writes() {
  return requests.filter(({ method }) => method !== "GET");
}

async function exerciseRecords(tab) {
  await click(tab, zoneDenied.name);
  await see(tab, "Pending", '[aria-label="Domain setup"]');
  const hasCopyButton = `[...document.querySelectorAll('[aria-label="Domain setup"] button')]
    .some(button => button.textContent.includes("Copy"))`;
  assert.equal(await evaluate(tab.id, hasCopyButton), false);
  await see(tab, "denied access", '[role="alert"]');
  const alertStyle = await evaluate(tab.id, `(() => {
    const el = document.querySelector('[role="alert"]');
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, color: s.color, radius: s.borderRadius };
  })()`);
  assert.equal(alertStyle.bg, "rgb(254, 240, 238)", JSON.stringify(alertStyle));
  assert.equal(alertStyle.radius, "8px", JSON.stringify(alertStyle));
  assert(contrast(alertStyle.color, alertStyle.bg) >= 4.5, JSON.stringify(alertStyle));
  await click(tab, "Retry");
  await see(tab, "denied access", '[role="alert"]');
  await click(tab, "Back to domains");
  await click(tab, zoneEmpty.name);
  await see(tab, "Initializing", '[aria-label="Domain setup"] button[aria-expanded="true"]');
  await see(tab, "No DNS records in this domain");
  assert.equal(await evaluate(tab.id, hasCopyButton), false);
  await click(tab, "Back to domains");
  await click(tab, zoneB.name, undefined, 1);
  await see(tab, "198.51.100.1");
  assert.deepEqual(requests.filter(({ pathname }) => pathname.endsWith("/zone-b/dns_records")).map(({ token }) => token), [firstToken]);
  assert.equal(await evaluate(tab.id, 'document.querySelector("table").textContent.includes("192.0.2.1")'), false);
  await click(tab, "Back to domains");
  await click(tab, zoneA.name);
  await click(tab, firstEmail, '[role="dialog"]');
  await see(tab, "CAA", "table");
  assert.deepEqual(requests.filter(({ pathname }) => pathname.endsWith("/zone-a/dns_records")).map(({ token, page }) => [token, page]), [[firstToken, 1], [firstToken, 2]]);
  assert.equal(await evaluate(tab.id, 'document.querySelector("table").querySelector("button[aria-label*=CAA]")'), null);
  await click(tab, "Edit A www.example.test");
  await fill(tab, "content", "192.0.2.10");
  await click(tab, "Save record");
  await see(tab, "denied access", '[role="alert"]');
  await click(tab, "Cancel", '[role="dialog"]');
  await see(tab, "192.0.2.1", "table");
  await click(tab, "Delete A www.example.test");
  await click(tab, "Delete record", '[role="alertdialog"]');
  await see(tab, "denied access", '[role="alert"]');
  await click(tab, "Cancel", '[role="alertdialog"]');
  await click(tab, "Back to domains");
  await click(tab, zoneA.name);
  await click(tab, secondEmail, '[role="dialog"]');
  await see(tab, secondEmail, "main");
  await see(tab, "CAA", "table");
  assert.equal(requests.at(-1).token, secondToken);

  const proxySwitch = '[role="dialog"] [role="switch"][aria-label="Proxy status"]';
  async function switchState(checked, expectedFill) {
    const label = checked ? "Proxied" : "DNS only";
    await see(tab, label, proxySwitch);
    const read = () => evaluate(tab.id, `(() => {
      const control = document.querySelector(${JSON.stringify(proxySwitch)});
      const cloud = control.querySelector("svg");
      return { checked: control.getAttribute("aria-checked"), fill: getComputedStyle(cloud.querySelector("path")).fill,
        shape: [...cloud.querySelectorAll("path")].map(path => path.getAttribute("d")) };
    })()`);
    const immediate = await read();
    if (expectedFill && immediate.fill !== expectedFill) {
      await eventually(`cloud fill ${expectedFill}`, async () => (await read()).fill === expectedFill);
      return read();
    }
    return immediate;
  }
  async function tableProxyStatus(content, label) {
    await see(tab, content, "table");
    const status = await evaluate(tab.id, `(() => {
      const table = document.querySelector("table");
      const headings = [...table.tHead.rows[0].cells].map(cell => cell.textContent.trim());
      const row = [...table.tBodies[0].rows].find(row => row.cells[headings.indexOf("Content")].textContent === ${JSON.stringify(content)});
      const cell = row.cells[headings.indexOf("Proxy status")];
      const cloud = cell.querySelector("svg");
      return { label: cell.textContent.trim(), interactive: Boolean(cell.querySelector('button, input, a, [role="switch"], [tabindex]')),
        ...(cloud && { fill: getComputedStyle(cloud.querySelector("path")).fill,
          shape: [...cloud.querySelectorAll("path")].map(path => path.getAttribute("d")) }) };
    })()`);
    assert.equal(status.label, label);
    assert.equal(status.interactive, false);
    return status;
  }

  const dnsOnly = await tableProxyStatus(original.content, "DNS only");
  assert.equal(dnsOnly.fill, "rgb(102, 102, 102)");
  assert(dnsOnly.shape.length > 0, "The read-only status has a cloud");

  const cases = [
    ["A", "192.0.2.55", "192.0.2.56"],
    ["AAAA", "2001:db8::1", "2001:db8::2"],
    ["CNAME", "old.example.test", "new.example.test"],
    ["MX", "mx1.example.test", "mx2.example.test"],
    ["TXT", "before", "after"],
  ];

  for (const [type, initial, edited] of cases) {
    const name = type === "A" ? "www.example.test" : `test-${type.toLowerCase()}.example.test`;
    const recordIndex = type === "A" ? 2 : 0;
    await click(tab, "Add record");
    await evaluate(tab.id, `(() => {
      const select = document.querySelector("select");
      select.value = ${JSON.stringify(type)};
      select.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await fill(tab, "name", name);
    await fill(tab, "content", initial);
    if (type === "MX") await fill(tab, "priority", 20);
    const eligible = type !== "MX" && type !== "TXT";
    const beforeSave = writes().length;
    if (eligible) {
      assert.deepEqual(await switchState(false), { checked: "false", fill: dnsOnly.fill, shape: dnsOnly.shape });
    } else assert.equal(await evaluate(tab.id, 'document.querySelector(\'[role="dialog"] [role="switch"]\')'), null);
    if (type === "A") {
      await pressKey(tab.id, "Tab", 9);
      const focus = await evaluate(tab.id, `(() => {
        const control = document.querySelector(${JSON.stringify(proxySwitch)});
        const style = getComputedStyle(control);
        return { visible: control === document.activeElement && control.matches(":focus-visible"),
          width: style.outlineWidth, gap: style.outlineOffset, color: style.outlineColor, style: style.outlineStyle };
      })()`);
      assert.deepEqual(focus, { visible: true, width: "2px", gap: "2px", color: "rgb(24, 24, 24)", style: "solid" });
      await pressKey(tab.id, " ", 32);
      assert.deepEqual(await switchState(true, "rgb(190, 60, 4)"), { checked: "true", fill: "rgb(190, 60, 4)", shape: dnsOnly.shape });
      await clickElement(tab, `${proxySwitch} svg`);
      assert.equal((await switchState(false)).checked, "false");
      await clickElement(tab, `${proxySwitch} svg + span`);
      assert.equal((await switchState(true)).checked, "true");
      await clickElement(tab, `${proxySwitch} > :first-child`);
      assert.equal((await switchState(false)).checked, "false");
      await pressKey(tab.id, " ", 32);
      await see(tab, "TTL is Auto");
      assert.equal(writes().length, beforeSave);
    }
    await click(tab, "Save record");
    await see(tab, initial, "table");
    const created = writes().at(-1);
    assert.equal(created.method, "POST");
    assert.equal(created.pathname, "/client/v4/zones/zone-a/dns_records");
    assert.equal(created.token, secondToken);
    assert.equal(created.body.content, type === "TXT" ? `"${initial}"` : initial);
    if (type === "MX") assert.equal(created.body.priority, 20);
    if (type === "A") {
      assert.equal(created.body.proxied, true);
      assert.equal(created.body.ttl, 1);
      const proxied = await tableProxyStatus(initial, "Proxied");
      assert.equal(proxied.fill, "rgb(190, 60, 4)");
      assert.deepEqual(proxied.shape, dnsOnly.shape);
    } else if (eligible) {
      assert.equal(created.body.proxied, false);
      assert.equal(created.body.ttl, 1);
      await tableProxyStatus(initial, "DNS only");
    } else {
      assert.equal("proxied" in created.body, false);
      await tableProxyStatus(created.body.content, "–");
    }

    await click(tab, `Edit ${type} ${name}`, undefined, recordIndex);
    if (eligible) await switchState(type === "A");
    else assert.equal(await evaluate(tab.id, 'document.querySelector(\'[role="dialog"] [role="switch"]\')'), null);
    await fill(tab, "content", edited);
    if (type === "AAAA") await pressKey(tab.id, "Enter", 13);
    else await click(tab, "Save record");
    await see(tab, edited, "table");
    const patch = writes().at(-1);
    assert.equal(patch.method, "PATCH");
    assert.deepEqual(patch.body, { content: type === "TXT" ? `"${edited}"` : edited });
    assert.equal(patch.token, secondToken);
    assert.equal(patch.pathname, `/client/v4/zones/zone-a/dns_records/created-${type}`);
    assert.equal(zoneRecords.get(zoneA.id).find(({ id }) => id === `created-${type}`).comment, "preserve via PATCH");

    if (type === "A") {
      const writesAfterEdit = writes().length;
      await click(tab, `Edit ${type} ${name}`, undefined, recordIndex);
      await clickElement(tab, `${proxySwitch} svg`);
      await switchState(false);
      await click(tab, "Cancel", '[role="dialog"]');
      assert.equal(writes().length, writesAfterEdit);
      await tableProxyStatus(edited, "Proxied");

      await click(tab, `Edit ${type} ${name}`, undefined, recordIndex);
      await clickElement(tab, `${proxySwitch} svg + span`);
      await switchState(false);
      await fill(tab, "ttl", 300);
      await click(tab, "Save record");
      await eventually("confirmed DNS only", () => evaluate(tab.id, 'document.querySelector("tbody tr:last-child").textContent.includes("DNS only")'));
      assert.deepEqual(writes().at(-1).body, { ttl: 300, proxied: false });

      await click(tab, `Edit ${type} ${name}`, undefined, recordIndex);
      await switchState(false);
      await clickElement(tab, `${proxySwitch} > :first-child`);
      await see(tab, "TTL is Auto");
      await click(tab, "Save record");
      await eventually("confirmed Proxied", () => evaluate(tab.id, 'document.querySelector("tbody tr:last-child").textContent.includes("Proxied")'));
      assert.deepEqual(writes().at(-1).body, { ttl: 1, proxied: true });
    }

    await click(tab, `Delete ${type} ${name}`, undefined, recordIndex);
    await see(tab, `${type} ${name} in ${zoneA.name} (Acme)`, '[role="alertdialog"]');
    await see(tab, edited, '[role="alertdialog"]');
    const beforeCancel = writes().length;
    if (type === "A") {
      await eventually("focus on Cancel", () => evaluate(tab.id, 'document.activeElement.textContent.trim() === "Cancel"'));
      await pressKey(tab.id, "Escape", 27);
    } else {
      await click(tab, "Cancel", '[role="alertdialog"]');
    }
    assert.equal(writes().length, beforeCancel);
    await see(tab, name, "table");
    await click(tab, `Delete ${type} ${name}`, undefined, recordIndex);
    if (type === "A") {
      await eventually("focus on Cancel", () => evaluate(tab.id, 'document.activeElement.textContent.trim() === "Cancel"'));
      await pressKey(tab.id, "Tab", 9);
      assert.equal(await evaluate(tab.id, 'document.activeElement.textContent.trim()'), "Delete record");
      await pressKey(tab.id, "Enter", 13);
    } else {
      await click(tab, "Delete record", '[role="alertdialog"]');
    }
    await eventually("removed record", () => evaluate(tab.id,
      `!document.querySelector("table").textContent.includes(${JSON.stringify(edited)})`,
    ));
    const deletion = writes().at(-1);
    assert.equal(deletion.method, "DELETE");
    assert.equal(deletion.token, secondToken);
    assert.equal(deletion.pathname, `/client/v4/zones/zone-a/dns_records/created-${type}`);
  }
  assert.deepEqual(zoneRecords.get(zoneA.id), [original, similar, caa]);
  await see(tab, "192.0.2.2", "table");
  console.log("DNS pagination, connection access, five CRUD types, proxy clouds, click and Space toggles, Cancel, and confirmed Auto TTL");
}

async function setRowSelected(tab, ariaLabel, checked, index = 0) {
  await eventually(ariaLabel, () => evaluate(tab.id, `(() => {
    const input = document.querySelectorAll(${JSON.stringify(`input[aria-label="${ariaLabel}"]`)})[${index}];
    if (!input || input.disabled) return false;
    if (input.checked !== ${checked}) input.click();
    return true;
  })()`));
}

async function headerCheckboxState(tab) {
  return evaluate(tab.id, `(() => {
    const input = document.querySelector('table thead input[type="checkbox"]');
    return input ? { checked: input.checked, indeterminate: input.indeterminate } : null;
  })()`);
}

async function exerciseZoneExport(tab) {
  async function exportZone() {
    await click(tab, "Import and Export");
    await click(tab, "Export", '[role="menu"]');
  }

  const beforeExport = requests.length;
  const filename = "example.test.txt";
  async function expectDownload(directory) {
    const path = resolve(directory, filename);
    await eventually(filename, () => existsSync(path));
    assert.deepEqual(readdirSync(directory), [filename]);
    assert.deepEqual(readFileSync(path), zoneFile);
  }

  await see(tab, "Active", '[aria-label="Domain setup"]');
  await setRowSelected(tab, `Select A ${original.name}`, true);
  const activeDownloads = resolve(profile, "active-downloads");
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: activeDownloads });
  exportFailure = true;
  await exportZone();
  await see(tab, "This zone could not be exported.", '[role="alert"]');
  assert(!existsSync(activeDownloads) || readdirSync(activeDownloads).length === 0);
  exportFailure = false;
  await exportZone();
  await expectDownload(activeDownloads);
  assert.deepEqual(await headerCheckboxState(tab), { checked: false, indeterminate: true });

  await click(tab, "Back to domains");
  await click(tab, zoneB.name, undefined, 1);
  await see(tab, "Pending", '[aria-label="Domain setup"]');
  const pendingDownloads = resolve(profile, "pending-downloads");
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: pendingDownloads });
  await exportZone();
  await expectDownload(pendingDownloads);

  assert.deepEqual(requests.slice(beforeExport).filter(({ pathname }) => pathname.endsWith("/dns_records/export")), [
    { method: "GET", pathname: "/client/v4/zones/zone-a/dns_records/export", token: secondToken, body: undefined, page: 1 },
    { method: "GET", pathname: "/client/v4/zones/zone-a/dns_records/export", token: secondToken, body: undefined, page: 1 },
    { method: "GET", pathname: "/client/v4/zones/zone-b/dns_records/export", token: firstToken, body: undefined, page: 1 },
  ]);
  console.log("Pending and Active DNS export uses the open zone and selected connection, preserves downloaded bytes, and shows API errors");
}

async function measureDashboardFrame(tab, page, width) {
  await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false }, tab.id);
  const frame = await eventually(`${page} frame settles at ${width}px`, () => evaluate(tab.id, `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
    const header = document.querySelector("header").getBoundingClientRect();
    const aside = document.querySelector("aside");
    const asideRect = aside.getBoundingClientRect();
    const asideStyle = getComputedStyle(aside);
    const main = document.querySelector("main");
    const mainRect = main.getBoundingClientRect();
    const workspace = (main.firstElementChild ?? main).getBoundingClientRect();
    const activeLink = aside.querySelector('a[aria-current="page"]');
    const activeStyle = activeLink ? getComputedStyle(activeLink) : null;
    if (activeStyle?.backgroundColor !== "rgb(244, 244, 244)") {
      resolve(null);
      return;
    }
    const lockWrap = aside.querySelector("button")?.parentElement;
    const groupLabel = Array.from(aside.querySelectorAll("p")).find((el) => el.textContent?.trim().toLowerCase() === "workspace");
    resolve({
      viewport: document.documentElement.clientWidth,
      header: { left: header.left, right: header.right, width: header.width, height: header.height, bottom: header.bottom },
      aside: {
        left: asideRect.left, right: asideRect.right, width: asideRect.width, top: asideRect.top,
        borderRightWidth: asideStyle.borderRightWidth,
      },
      activeBorderTop: activeStyle?.borderTopWidth ?? null,
      activeBg: activeStyle?.backgroundColor ?? null,
      lockBorderTop: lockWrap ? getComputedStyle(lockWrap).borderTopWidth : null,
      groupLabel: groupLabel ? { text: groupLabel.textContent?.trim(), transform: getComputedStyle(groupLabel).textTransform } : null,
      main: { left: mainRect.left, right: mainRect.right, width: mainRect.width },
      workspace: { left: workspace.left, right: workspace.right, width: workspace.width },
      pageOverflows: document.documentElement.scrollWidth > innerWidth,
    });
  })))`));
  assert.equal(frame.pageOverflows, false, `${page} overflows at ${width}px: ${JSON.stringify(frame)}`);
  assert(Math.abs(frame.header.left) <= 1 && Math.abs(frame.header.right - frame.viewport) <= 1, `${page} header must be full width at ${width}px: ${JSON.stringify(frame)}`);
  assert(Math.abs(frame.header.height - 56) <= 1, `${page} header height must be 56px at ${width}px: ${JSON.stringify(frame)}`);
  assert(frame.aside.top >= frame.header.bottom - 0.5, `${page} sidebar must not overlap 56px header: ${JSON.stringify(frame)}`);
  assert(Math.abs(frame.aside.left) <= 1, `${page} sidebar must pin to left edge at ${width}px: ${JSON.stringify(frame)}`);
  assert(Math.abs(frame.aside.width - 224) <= 1, `${page} sidebar width must be 224px at ${width}px: ${JSON.stringify(frame)}`);
  assert.equal(frame.aside.borderRightWidth, "1px", `${page} sidebar must have border-r: ${JSON.stringify(frame)}`);
  assert.equal(frame.groupLabel?.text?.toLowerCase(), "workspace", `${page} missing WORKSPACE sidebar label: ${JSON.stringify(frame)}`);
  assert.equal(frame.groupLabel?.transform, "uppercase", JSON.stringify(frame));
  assert.equal(frame.activeBorderTop, "0px", `${page} active nav link should be borderless: ${JSON.stringify(frame)}`);
  assert.equal(frame.activeBg, "rgb(244, 244, 244)", `${page} active nav link should use accent background: ${JSON.stringify(frame)}`);
  assert.equal(frame.lockBorderTop, "1px", `${page} Lock vault footer should have horizontal divider: ${JSON.stringify(frame)}`);
  assert(frame.workspace.width <= 1536.5, `${page} workspace exceeded 1536px at ${width}px: ${JSON.stringify(frame)}`);
  if (width >= 1920) {
    assert(Math.abs(frame.workspace.width - 1536) <= 1, `${page} workspace cap at ${width}px: ${JSON.stringify(frame)}`);
    const leftGap = frame.workspace.left - frame.main.left;
    const rightGap = frame.main.right - frame.workspace.right;
    assert(Math.abs(leftGap - rightGap) <= 1, `${page} workspace centering at ${width}px: ${JSON.stringify(frame)}`);
  }
  return frame;
}

async function exerciseCompactRecords(tab) {
  const txt = {
    id: "multiline", type: "TXT", ttl: 60,
    name: `_verification.${"a".repeat(60)}.${"b".repeat(60)}.example.test`,
    content: `"first line"\n"second line ${"x".repeat(80)}"`,
  };
  zoneRecords.set(zoneA.id, [original, txt, srv, { ...proxiedCname }]);
  await click(tab, "Back to domains");
  await see(tab, "Domains", "h1");
  const domains1440 = await measureDashboardFrame(tab, "Domains", 1440);
  const domains1920 = await measureDashboardFrame(tab, "Domains", 1920);
  await click(tab, "Connections");
  await see(tab, "Connections", "h1");
  const connections1440 = await measureDashboardFrame(tab, "Connections", 1440);
  const connections1920 = await measureDashboardFrame(tab, "Connections", 1920);
  await click(tab, "Domains");
  await see(tab, "Domains", "h1");
  await click(tab, zoneA.name);
  await click(tab, secondEmail, '[role="dialog"]');
  await click(tab, "Refresh domain", '[aria-label="Domain setup"]');
  await see(tab, "SRV", "table");
  const records1440 = await measureDashboardFrame(tab, "DNS Records", 1440);
  const records1920 = await measureDashboardFrame(tab, "DNS Records", 1920);
  console.log(
    `Dashboard Docs shell 1440px (header/sidebar/main): ${Math.round(domains1440.header.width)}/${Math.round(domains1440.aside.width)}/${Math.round(records1440.workspace.width)}px; ` +
    `1920px workspace cap: ${Math.round(domains1920.workspace.width)}/${Math.round(connections1920.workspace.width)}/${Math.round(records1920.workspace.width)}px`,
  );

  const origin = await evaluate(tab.id, "location.origin");
  await send("Browser.setPermission", { origin, permission: { name: "clipboard-read" }, setting: "granted" });
  await setRowSelected(tab, `Select TXT ${txt.name}`, true);
  for (const width of [1440, 390]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false }, tab.id);
    const layout = await evaluate(tab.id, `(() => {
      const region = document.querySelector('[aria-label="DNS Records table"]');
      const table = region.querySelector("table");
      const [, type, name, content] = table.tHead.rows[0].cells;
      const rows = [...table.tBodies[0].rows];
      const cnameRow = rows.find(row => row.cells[1].textContent.trim() === "CNAME");
      const cnameCell = cnameRow?.cells[1];
      let cname = null;
      if (cnameCell) {
        const textNode = document.createTreeWalker(cnameCell, NodeFilter.SHOW_TEXT).nextNode();
        const range = document.createRange();
        range.selectNodeContents(textNode);
        const textRect = range.getBoundingClientRect();
        const cellRect = cnameCell.getBoundingClientRect();
        cname = {
          text: cnameCell.textContent.trim(),
          lines: range.getClientRects().length,
          fitsCell: cnameCell.scrollWidth <= cnameCell.clientWidth &&
            textRect.left >= cellRect.left - 0.5 && textRect.right <= cellRect.right + 0.5,
          cellWidth: cnameCell.offsetWidth,
        };
      }
      return {
        headings: [...table.tHead.rows[0].cells].slice(1).map(cell => cell.textContent.trim()),
        tableWidth: table.offsetWidth, typeWidth: type.offsetWidth, nameWidth: name.offsetWidth, contentWidth: content.offsetWidth,
        cname,
        actionsOverflow: rows.some(row => row.cells[7].scrollWidth > row.cells[7].clientWidth + 1),
        heights: rows.map(row => row.getBoundingClientRect().height),
        fonts: rows.map(row => [...row.cells].slice(2, 5).map(cell => {
          const text = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT).nextNode();
          const { fontSize, fontFamily } = getComputedStyle(text.parentElement);
          return { fontSize, fontFamily };
        })),
        pageOverflows: document.documentElement.scrollWidth > innerWidth,
        tableScrolls: region.scrollWidth > region.clientWidth,
      };
    })()`);
    assert.deepEqual(layout.headings, ["Type", "Name", "Content", "TTL", "Priority", "Proxy status", "Actions"]);
    assert(Math.abs(layout.typeWidth - 112) <= 1, JSON.stringify(layout));
    assert(Math.abs(layout.nameWidth - 0.26 * layout.tableWidth) <= 1, JSON.stringify(layout));
    assert(Math.abs(layout.contentWidth - 0.18 * layout.tableWidth) <= 1, JSON.stringify(layout));
    assert.equal(layout.cname?.text, "CNAME", JSON.stringify(layout));
    assert.equal(layout.cname.lines, 1, JSON.stringify(layout));
    assert.equal(layout.cname.fitsCell, true, JSON.stringify(layout));
    assert(Math.abs(layout.cname.cellWidth - 112) <= 1, JSON.stringify(layout));
    assert(Math.max(...layout.heights) - Math.min(...layout.heights) <= 1, JSON.stringify(layout));
    assert.equal(layout.pageOverflows, false);
    assert.equal(layout.tableScrolls, width === 390);
    assert.equal(layout.actionsOverflow, false, JSON.stringify(layout));
    if (width === 1440) {
      assert(layout.tableWidth > 1006, JSON.stringify(layout));
      await verifyBundledFonts(tab.id, { checkMono: true });
      const tableStyle = await evaluate(tab.id, `(() => {
        const region = document.querySelector('[aria-label="DNS Records table"]');
        const table = region.querySelector("table");
        const thead = table.tHead;
        const rows = [...table.tBodies[0].rows];
        return {
          wrapperBg: getComputedStyle(region).backgroundColor,
          wrapperRadius: getComputedStyle(region).borderRadius,
          theadBg: getComputedStyle(thead).backgroundColor,
          thSize: getComputedStyle(thead.rows[0].cells[1]).fontSize,
          rowCount: rows.length,
          evenRowBg: rows[1] ? getComputedStyle(rows[1]).backgroundColor : null,
        };
      })()`);
      assert.equal(tableStyle.wrapperBg, "rgb(255, 255, 255)", JSON.stringify(tableStyle));
      assert.equal(tableStyle.wrapperRadius, "12px", JSON.stringify(tableStyle));
      assert.equal(tableStyle.theadBg, "rgb(250, 250, 250)", JSON.stringify(tableStyle));
      assert.equal(tableStyle.thSize, "13px", JSON.stringify(tableStyle));
      assert.equal(tableStyle.rowCount, 4);
      assert.equal(tableStyle.evenRowBg, "rgba(0, 0, 0, 0)", JSON.stringify(tableStyle));
    } else {
      const collapsed = await evaluate(tab.id, `(() => {
        const aside = document.querySelector("aside").getBoundingClientRect();
        const main = document.querySelector("main").getBoundingClientRect();
        return { asideBottom: aside.bottom, mainTop: main.top };
      })()`);
      assert(collapsed.asideBottom <= collapsed.mainTop + 1, `Sidebar should stack above main at 390px: ${JSON.stringify(collapsed)}`);
    }
    for (const [name, content, ttl] of layout.fonts) {
      for (const value of [name, content]) {
        assert.equal(value.fontSize, ttl.fontSize, `Name and Content should match TTL at ${width}px`);
        assert.match(value.fontFamily, /JetBrains Mono Variable/);
        assert.match(value.fontFamily, /\bmonospace\b/);
      }
    }
    console.log(`${width}px viewport, Type ${layout.typeWidth}px, Name ${layout.nameWidth}px, Content ${layout.contentWidth}px, table ${layout.tableWidth}px, row heights ${layout.heights.join("/")}px, text ${layout.fonts[0][2].fontSize}`);
    const tableRow = "table tbody tr";
    assert.equal(await evaluate(tab.id, `document.querySelectorAll("${tableRow}:first-child td:nth-child(4) button").length`), 0);
    for (const [row, field, fullText] of [
      [2, "name", txt.name],
      [2, "content", txt.content],
      [3, "content", '{"priority":10,"weight":5,"port":5060,"target":"sip.example.test"}'],
    ]) {
      const scope = `${tableRow}:nth-child(${row})`;
      const label = `Inspect full ${field}`;
      const trigger = `${buttons(label, scope)}[0]`;
      const byPointer = field === (width === 1440 ? "name" : "content");
      let point;
      if (byPointer) {
        point = await evaluate(tab.id, `(() => {
          const button = ${trigger};
          button.scrollIntoView({ block: "center", inline: "center" });
          const box = button.getBoundingClientRect();
          return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        })()`);
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point }, tab.id);
      } else {
        await evaluate(tab.id, `${trigger}.focus()`);
      }
      const preview = await evaluate(tab.id, `(() => {
        const button = ${trigger};
        const text = document.createTreeWalker(button, NodeFilter.SHOW_TEXT).nextNode();
        const span = text.parentElement;
        const { fontSize, fontFamily, textOverflow, webkitLineClamp, lineHeight } = getComputedStyle(span);
        const overflows = span.scrollHeight > span.clientHeight || span.scrollWidth > span.clientWidth;
        const ellipsis = textOverflow === "ellipsis" || webkitLineClamp === "1";
        return {
          active: ${byPointer} ? button.matches(":hover") : document.activeElement === button,
          font: { fontSize, fontFamily },
          singleLine: overflows && ellipsis && span.clientHeight <= parseFloat(lineHeight) + 1,
        };
      })()`);
      assert(preview.active, `${field} trigger must be ${byPointer ? "hovered" : "focused"}`);
      assert(preview.singleLine, `${field} preview must show one ellipsized line at ${width}px`);
      assert.deepEqual(preview.font, layout.fonts[row - 1][field === "name" ? 0 : 1]);
      if (point) await mouseClickPoint(tab, point);
      else await pressKey(tab.id, "Enter", 13);
      await see(tab, fullText, `[role="dialog"][aria-label="Full record ${field}"]`);
      const inspection = await evaluate(tab.id, `(() => {
        const popup = document.querySelector('[role="dialog"]');
        const value = popup.querySelector("pre");
        const anchor = ${trigger}.getBoundingClientRect();
        const box = popup.getBoundingClientRect();
        return {
          text: value?.textContent,
          selectable: value && getComputedStyle(value).userSelect !== "none",
          anchored: box.left < anchor.right && box.right > anchor.left &&
            Math.min(Math.abs(box.top - anchor.bottom), Math.abs(anchor.top - box.bottom)) <= 12,
          height: ${trigger}.closest("tr").getBoundingClientRect().height,
        };
      })()`);
      assert.equal(inspection.text, fullText, "The popover presents the full original value");
      assert(inspection.selectable && inspection.anchored, JSON.stringify(inspection));
      assert.equal(inspection.height, layout.heights[row - 1]);
      const popupScope = `[role="dialog"][aria-label="Full record ${field}"]`;
      if (byPointer) await click(tab, "Copy", popupScope);
      else {
        await eventually("Copy receives keyboard focus", () => evaluate(tab.id,
          `document.activeElement === ${buttons("Copy", popupScope)}[0] && document.activeElement.matches(":focus-visible")`));
        await pressKey(tab.id, "Enter", 13);
      }
      await see(tab, "Copied", `${popupScope} [role="status"]`);
      const copied = await evaluate(tab.id, "navigator.clipboard.readText()");
      assert.equal(copied.replaceAll("\r\n", "\n"), fullText);
      await pressKey(tab.id, "Escape", 27);
      await eventually("Escape restores focus to the cell", () => evaluate(tab.id,
        `!document.querySelector('[role="dialog"]') && document.activeElement === ${trigger}`));
      assert.equal(await evaluate(tab.id, `document.querySelector("${tableRow}:nth-child(2) input").checked`), true);
    }
  }
  await send("Browser.resetPermissions");
  await send("Emulation.clearDeviceMetricsOverride", {}, tab.id);
  console.log("Compact DNS rows, anchored full text, clipboard copies, keyboard focus and table-only scrolling at 1440 and 390 pixels");
}

async function exerciseBulkProxy(tab) {
  zoneRecords.set(zoneA.id, [
    { ...original },
    { ...similar },
    { ...proxiedCname },
    { ...unproxiableA },
    { ...caa },
    { ...srv },
  ]);
  await click(tab, "Back to domains");
  await click(tab, zoneA.name);
  await click(tab, secondEmail, '[role="dialog"]');
  await click(tab, "Refresh domain", '[aria-label="Domain setup"]');
  await see(tab, unproxiableA.name, "table");
  const striped = await evaluate(tab.id, `(() => {
    const rows = [...document.querySelectorAll("tbody tr")];
    const evenStatus = rows[1].querySelector("td:nth-last-child(2) span");
    return {
      count: rows.length,
      oddBg: getComputedStyle(rows[0]).backgroundColor,
      evenBg: getComputedStyle(rows[1]).backgroundColor,
      evenStatusText: evenStatus?.textContent?.trim() ?? null,
      evenStatusColor: evenStatus ? getComputedStyle(evenStatus).color : null,
    };
  })()`);
  assert.equal(striped.count, 6);
  assert.equal(striped.oddBg, "rgba(0, 0, 0, 0)", JSON.stringify(striped));
  assert.equal(striped.evenBg, "rgb(244, 244, 244)", JSON.stringify(striped));
  assert.equal(striped.evenStatusText, "DNS only", JSON.stringify(striped));
  assert(contrast(striped.evenStatusColor, striped.evenBg) >= 4.5, `DNS only on striped row must pass AA contrast: ${JSON.stringify(striped)}`);

  await setRowSelected(tab, `Select CAA ${zoneA.name}`, true);
  await see(tab, "Edit 0 records");
  await see(tab, "Delete 1 record");
  assert.equal(await evaluate(tab.id, `${buttons("Edit 0 records")}.length`), 0);
  assert.deepEqual(await headerCheckboxState(tab), { checked: false, indeterminate: true });

  await setRowSelected(tab, `Select A ${unproxiableA.name}`, true);
  await see(tab, "Edit 0 records");
  await see(tab, "Delete 2 records");
  assert.equal(await evaluate(tab.id, `${buttons("Edit 0 records")}.length`), 0);

  await click(tab, "Back to domains");
  await click(tab, zoneA.name);
  await click(tab, secondEmail, '[role="dialog"]');
  await see(tab, "SRV", "table");
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 0);
  assert.deepEqual(await headerCheckboxState(tab), { checked: false, indeterminate: false });

  await evaluate(tab.id, 'document.querySelector(\'input[aria-label="Select all DNS records"]\').click()');
  await see(tab, "Edit 3 records");
  await see(tab, "Delete 6 records");
  assert.deepEqual(await headerCheckboxState(tab), { checked: true, indeterminate: false });
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 6);

  await evaluate(tab.id, 'document.querySelector(\'input[aria-label="Select all DNS records"]\').click()');
  await eventually("selection cleared by header checkbox", () => evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length === 0'));
  assert.deepEqual(await headerCheckboxState(tab), { checked: false, indeterminate: false });

  await evaluate(tab.id, 'document.querySelector(\'input[aria-label="Select all DNS records"]\').click()');
  await click(tab, "Edit 3 records");
  const dialog = '[role="dialog"]';
  const proxySwitch = `${dialog} [role="switch"][aria-label="Proxy status"]`;
  const choices = `${dialog} input[type="radio"]`;
  const choiceClouds = `${dialog} label:has(input[type="radio"]) svg`;
  async function expectSwitch(checked) {
    await see(tab, checked ? "Proxied" : "DNS only", proxySwitch);
    assert.equal(await evaluate(tab.id,
      `document.querySelector(${JSON.stringify(proxySwitch)}).getAttribute("aria-checked")`), String(checked));
    assert.equal(await evaluate(tab.id, `document.querySelectorAll(${JSON.stringify(choices)}).length`), 0);
  }
  await see(tab, "Mixed", dialog);
  assert.deepEqual(await evaluate(tab.id, `[...document.querySelectorAll(${JSON.stringify(choices)})].map(choice => ({
    label: choice.labels[0].textContent.trim(), checked: choice.checked,
    cloud: Boolean(choice.labels[0].querySelector("svg")),
  }))`), [
    { label: "Proxied", checked: false, cloud: true },
    { label: "DNS only", checked: false, cloud: true },
  ]);
  assert.equal(await evaluate(tab.id, `document.querySelector(${JSON.stringify(proxySwitch)})`), null);
  assert.equal(await evaluate(tab.id, `${buttons("Save changes", dialog)}.length`), 0);
  const writesBeforeCancel = writes().length;
  await clickElement(tab, choiceClouds, 1);
  assert.equal(await evaluate(tab.id, `${buttons("Save changes", dialog)}.length`), 1);
  await click(tab, "Cancel", dialog);
  assert.equal(writes().length, writesBeforeCancel);
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 6);

  await click(tab, "Edit 3 records");
  await eventually("bulk proxy radio focused", () => evaluate(tab.id,
    `document.activeElement?.matches(${JSON.stringify(choices)})`));
  await pressKey(tab.id, "ArrowRight", 39);
  assert.deepEqual(await evaluate(tab.id, `(() => {
    const choice = document.activeElement;
    const label = choice.labels[0];
    const style = getComputedStyle(label);
    return { choice: label.textContent.trim(), checked: choice.checked, focused: choice.matches(":focus-visible"),
      width: style.outlineWidth, offset: style.outlineOffset, color: style.outlineColor, style: style.outlineStyle };
  })()`), { choice: "DNS only", checked: true, focused: true,
    width: "2px", offset: "2px", color: "rgb(24, 24, 24)", style: "solid" });
  await pressKey(tab.id, "ArrowLeft", 37);
  await see(tab, "Auto TTL", dialog);
  assert.equal(writes().length, writesBeforeCancel);
  const writesBeforeProxy = writes().length;
  await click(tab, "Save changes", dialog);
  await eventually("bulk edit dialog closed", () => evaluate(tab.id, '!document.querySelector("[role=dialog]")'));
  assert.equal(writes().length, writesBeforeProxy + 1);
  assert.deepEqual(writes().at(-1), {
    method: "POST",
    pathname: "/client/v4/zones/zone-a/dns_records/batch",
    token: secondToken,
    page: 1,
    body: {
      patches: [
        { id: "original", proxied: true, ttl: 1 },
        { id: "similar", proxied: true, ttl: 1 },
      ],
    },
  });
  await see(tab, "Updated 2 DNS records.");
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 0);
  assert.equal(zoneRecords.get(zoneA.id).find(({ id }) => id === "original").comment, "keep me");
  assert.equal(zoneRecords.get(zoneA.id).find(({ id }) => id === "original").ttl, 1);
  assert.equal(zoneRecords.get(zoneA.id).find(({ id }) => id === "original").proxied, true);

  await setRowSelected(tab, `Select A ${original.name}`, true, 0);
  await setRowSelected(tab, `Select A ${similar.name}`, true, 1);
  await setRowSelected(tab, `Select A ${unproxiableA.name}`, true);
  await click(tab, "Edit 2 records");
  await expectSwitch(true);
  const writesBeforeNoop = writes().length;
  await click(tab, "Save changes", dialog);
  await eventually("unchanged bulk edit closed", () => evaluate(tab.id, '!document.querySelector("[role=dialog]")'));
  assert.equal(writes().length, writesBeforeNoop);

  await setRowSelected(tab, `Select A ${original.name}`, true, 0);
  await setRowSelected(tab, `Select A ${similar.name}`, true, 1);
  await click(tab, "Edit 2 records");
  await clickElement(tab, `${proxySwitch} svg`);
  await expectSwitch(false);

  batchFailure = { status: 400, code: 9005 };
  await click(tab, "Save changes", dialog);
  await see(tab, "rejected", `${dialog} [role="alert"]`);
  assert.equal(await evaluate(tab.id, 'document.querySelector("[role=dialog] [role=alert]").textContent.includes("vendor message")'), false);
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 2);

  batchFailure = { status: 400, code: 81045 };
  await click(tab, "Save changes", dialog);
  await see(tab, "fewer records", `${dialog} [role="alert"]`);
  assert.equal(await evaluate(tab.id, 'document.querySelector("[role=dialog] [role=alert]").textContent.includes("vendor message")'), false);
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 2);

  batchFailure = { networkError: true, applyBeforeDrop: true };
  await click(tab, "Save changes", dialog);
  await see(tab, "Reload DNS records before retrying", `${dialog} [role="alert"]`);
  assert.equal(await evaluate(tab.id, `${buttons("Save changes", dialog)}.length`), 0);
  await click(tab, "Cancel", dialog);
  await see(tab, "Reload DNS records before retrying", '[role="alert"]');
  assert.equal(await evaluate(tab.id, `${buttons("Edit 2 records")}.length`), 0);

  const readsBeforeReload = requests.filter(({ method, pathname }) => method === "GET" && pathname.endsWith("/zone-a/dns_records")).length;
  await click(tab, "Reload DNS records");
  await eventually("reloaded DNS records after unconfirmed proxy batch", () =>
    requests.filter(({ method, pathname }) => method === "GET" && pathname.endsWith("/zone-a/dns_records")).length >= readsBeforeReload + 3,
  );
  await eventually("reload alert cleared", () => evaluate(tab.id, '!document.querySelector("[role=alert]")'));
  assert.equal(zoneRecords.get(zoneA.id).find(({ id }) => id === "original").proxied, false);
  assert.equal(await evaluate(tab.id, `${buttons("Edit 2 records")}.length`), 1);

  await setRowSelected(tab, `Select CNAME ${proxiedCname.name}`, true);
  await setRowSelected(tab, `Select A ${unproxiableA.name}`, true);
  await click(tab, "Edit 3 records");
  await see(tab, "Mixed", dialog);
  const writesBeforeDnsOnly = writes().length;
  await clickElement(tab, choiceClouds, 1);
  await click(tab, "Save changes", dialog);
  await see(tab, "Updated 1 DNS record.");
  assert.equal(writes().length, writesBeforeDnsOnly + 1);
  assert.deepEqual(writes().at(-1), {
    method: "POST",
    pathname: "/client/v4/zones/zone-a/dns_records/batch",
    token: secondToken,
    page: 1,
    body: { patches: [{ id: proxiedCname.id, proxied: false }] },
  });
  assert.equal(zoneRecords.get(zoneA.id).find(({ id }) => id === proxiedCname.id).ttl, proxiedCname.ttl);

  await setRowSelected(tab, `Select A ${original.name}`, true, 0);
  await click(tab, "Edit 1 record");
  await expectSwitch(false);
  await eventually("bulk proxy switch focused", () => evaluate(tab.id,
    `document.activeElement?.matches(${JSON.stringify(proxySwitch)})`));
  await pressKey(tab.id, " ", 32);
  await expectSwitch(true);
  await click(tab, "Save changes", dialog);
  await see(tab, "Updated 1 DNS record.");
  console.log("Bulk selection across pages, Mixed/uniform Proxy edit, Auto TTL, no-op skip, rejections, and reload recovery");
}

async function exerciseBulkDelete(tab) {
  const alertdialog = '[role="alertdialog"]';
  await setRowSelected(tab, `Select A ${similar.name}`, true, 1);
  await setRowSelected(tab, `Select CAA ${zoneA.name}`, true);
  await setRowSelected(tab, `Select SRV ${srv.name}`, true);
  await see(tab, "Delete 3 records");

  await click(tab, "Delete 3 records");
  await see(tab, zoneA.name, alertdialog);
  await see(tab, zoneA.account.name, alertdialog);
  await see(tab, "3 DNS records", alertdialog);
  await see(tab, 'Type "DELETE" to confirm', alertdialog);
  assert.equal(await evaluate(tab.id, `${buttons("Delete 3 records", alertdialog)}.length`), 0);

  await fill(tab, "confirmation", "delete");
  assert.equal(await evaluate(tab.id, `${buttons("Delete 3 records", alertdialog)}.length`), 0);
  await fill(tab, "confirmation", '"DELETE"');
  assert.equal(await evaluate(tab.id, `${buttons("Delete 3 records", alertdialog)}.length`), 0);
  const writesBeforeCancel = writes().length;
  await click(tab, "Cancel", alertdialog);
  assert.equal(writes().length, writesBeforeCancel);
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 3);

  await click(tab, "Delete 3 records");
  await fill(tab, "confirmation", "DELETE");

  batchFailure = { status: 403 };
  await click(tab, "Delete 3 records", alertdialog);
  await see(tab, "denied access", `${alertdialog} [role="alert"]`);
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 3);

  batchFailure = { status: 400, code: 81045 };
  await click(tab, "Delete 3 records", alertdialog);
  await see(tab, "fewer records", `${alertdialog} [role="alert"]`);
  assert.equal(await evaluate(tab.id, 'document.querySelector("[role=alertdialog] [role=alert]").textContent.includes("vendor message")'), false);
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 3);

  batchFailure = { networkError: true, applyBeforeDrop: false };
  await click(tab, "Delete 3 records", alertdialog);
  await see(tab, "Reload DNS records before retrying", `${alertdialog} [role="alert"]`);
  assert.equal(await evaluate(tab.id, `${buttons("Delete 3 records", alertdialog)}.length`), 0);
  await click(tab, "Cancel", alertdialog);
  await see(tab, "Reload DNS records before retrying", '[role="alert"]');
  assert.equal(await evaluate(tab.id, `${buttons("Delete 3 records")}.length`), 0);

  const readsBeforeReload = requests.filter(({ method, pathname }) => method === "GET" && pathname.endsWith("/zone-a/dns_records")).length;
  await click(tab, "Reload DNS records");
  await eventually("reloaded DNS records after unconfirmed delete batch", () =>
    requests.filter(({ method, pathname }) => method === "GET" && pathname.endsWith("/zone-a/dns_records")).length >= readsBeforeReload + 3,
  );
  await eventually("reload alert cleared after delete", () => evaluate(tab.id, '!document.querySelector("[role=alert]")'));
  assert.equal(await evaluate(tab.id, `${buttons("Delete 3 records")}.length`), 1);

  await click(tab, "Delete 3 records");
  await fill(tab, "confirmation", "DELETE");
  const writesBeforeDelete = writes().length;
  await click(tab, "Delete 3 records", alertdialog);
  await eventually("bulk delete dialog closed", () => evaluate(tab.id, '!document.querySelector("[role=alertdialog]")'));
  assert.equal(writes().length, writesBeforeDelete + 1);
  assert.deepEqual(writes().at(-1), {
    method: "POST",
    pathname: "/client/v4/zones/zone-a/dns_records/batch",
    token: secondToken,
    page: 1,
    body: {
      deletes: [{ id: "similar" }, { id: "caa" }, { id: "srv" }],
    },
  });
  await see(tab, "Deleted 3 DNS records.");
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 0);
  assert.equal(await evaluate(tab.id, 'Boolean(document.querySelector("[aria-label=\\"Bulk DNS actions\\"]"))'), false);
  for (const removedText of ["192.0.2.2", "CAA", "SRV"]) {
    assert.equal(await evaluate(tab.id, `document.querySelector("table").textContent.includes(${JSON.stringify(removedText)})`), false);
  }
  await see(tab, "192.0.2.1", "table");
  await see(tab, proxiedCname.name, "table");
  await see(tab, unproxiableA.name, "table");
  assert.deepEqual(zoneRecords.get(zoneA.id).map(({ id }) => id), ["original", "cname-proxied", "a-unproxiable"]);
  console.log("Bulk delete covers mixed types, typed DELETE confirmation, cancel, rejections, reload recovery, and exact batch deletes");
}

async function exerciseRecordSearch(tab) {
  const txt = {
    id: "search-txt", type: "TXT", name: "verify.group.example.test",
    content: `"${"x".repeat(160)} tail-marker"`, ttl: 60,
  };
  const a = { ...original, name: "shared.group.example.test" };
  const certificate = { ...caa, name: a.name };
  zoneRecords.set(zoneA.id, [a, proxiedCname, certificate, txt]);
  await click(tab, "Back to domains");
  await click(tab, zoneA.name);
  await click(tab, secondEmail, '[role="dialog"]');
  await click(tab, "Refresh domain", '[aria-label="Domain setup"]');
  await see(tab, txt.name, "table");
  const rowNames = () => evaluate(tab.id, '[...document.querySelectorAll("table tbody tr")].map(row => row.cells[2].textContent)');
  const allNames = [a.name, proxiedCname.name, certificate.name, txt.name];
  const input = 'input[name="recordSearch"]';

  assert.equal(await evaluate(tab.id, `document.querySelector('${input}')?.labels[0].textContent.trim()`), "Search DNS records");
  for (const [query, names] of [
    ["  cAa  ", [certificate.name]],
    ["SHARED.group", [a.name, certificate.name]],
    [" TAIL-marker ", [txt.name]],
    ["ISSUER.TEST", [certificate.name]],
    ["   ", allNames],
  ]) {
    await fill(tab, "recordSearch", query);
    assert.deepEqual(await rowNames(), names, query);
  }
  await fill(tab, "recordSearch", "missing record");
  await see(tab, "No matching DNS records");
  assert.deepEqual(await rowNames(), []);
  await click(tab, "Clear search");
  assert.deepEqual(await rowNames(), allNames);
  assert.equal(await evaluate(tab.id, `document.activeElement.matches('${input}')`), true);

  await fill(tab, "recordSearch", "group");
  const selectMatches = "Select all matching DNS records";
  await setRowSelected(tab, selectMatches, true);
  await see(tab, "Edit 1 record");
  await see(tab, "Delete 3 records");
  await setRowSelected(tab, selectMatches, false);
  assert.deepEqual(await headerCheckboxState(tab), { checked: false, indeterminate: false });
  await setRowSelected(tab, selectMatches, true);
  await fill(tab, "recordSearch", "shared.group");
  await see(tab, "Delete 2 records");
  assert.deepEqual(await headerCheckboxState(tab), { checked: true, indeterminate: false });
  await fill(tab, "recordSearch", "group");
  assert.deepEqual(await headerCheckboxState(tab), { checked: false, indeterminate: true });
  await click(tab, "Clear search");
  assert.deepEqual(await headerCheckboxState(tab), { checked: false, indeterminate: true });
  assert.deepEqual(await evaluate(tab.id, '[...document.querySelectorAll("tbody input:checked")].map(input => input.ariaLabel)'), [
    `Select A ${a.name}`, `Select CAA ${certificate.name}`,
  ]);
  await fill(tab, "recordSearch", "group");
  const confirmation = '[role="alertdialog"]';
  await click(tab, "Delete 2 records");
  assert.equal(await evaluate(tab.id, `${buttons("Delete 2 records", confirmation)}.length`), 0);
  await fill(tab, "confirmation", "DELETE");
  await click(tab, "Delete 2 records", confirmation);
  await see(tab, "Deleted 2 DNS records.");
  assert.deepEqual(writes().at(-1).body, { deletes: [{ id: a.id }, { id: certificate.id }] });
  assert.deepEqual(await rowNames(), [txt.name]);
  await click(tab, "Clear search");
  assert.deepEqual(await rowNames(), [proxiedCname.name, txt.name]);

  await fill(tab, "recordSearch", " Tail-Marker ");
  await setRowSelected(tab, `Select TXT ${txt.name}`, true);
  await evaluate(tab.id, `${buttons(`Edit TXT ${txt.name}`)}[0].focus()`);
  await pressKey(tab.id, "Enter", 13);
  await fill(tab, "content", "replacement text");
  await click(tab, "Save record", '[role="dialog"]');
  await see(tab, "No matching DNS records");
  assert.equal(await evaluate(tab.id, `document.querySelector('${input}').value`), " Tail-Marker ");
  await eventually("focus returns to DNS record search", () => evaluate(tab.id, `document.activeElement.matches('${input}')`));

  await fill(tab, "recordSearch", "verify.group");
  assert.deepEqual(await rowNames(), [txt.name]);
  assert.deepEqual(await headerCheckboxState(tab), { checked: false, indeterminate: false });
  await see(tab, "replacement text", "table");
  await click(tab, `Delete TXT ${txt.name}`);
  await click(tab, "Delete record", confirmation);
  await see(tab, "No matching DNS records");
  assert.equal(await evaluate(tab.id, `document.querySelector('${input}').value`), "verify.group");
  assert.equal(writes().at(-1).pathname, `/client/v4/zones/${zoneA.id}/dns_records/${txt.id}`);
  await click(tab, "Clear search");
  assert.deepEqual(await rowNames(), [proxiedCname.name]);

  await click(tab, "Back to domains");
  await click(tab, zoneEmpty.name);
  await see(tab, "No DNS records in this domain");
  await fill(tab, "recordSearch", "TXT");
  await see(tab, "No DNS records in this domain");
  assert.equal(await evaluate(tab.id, 'document.body.textContent.includes("No matching DNS records")'), false);
  console.log("DNS record search matches Type, Name and full Content across pages, scopes checked IDs, and stays active after edits and deletes");
}

async function domainRows(tab) {
  return evaluate(tab.id, `[...document.querySelectorAll("table tbody tr")].map(row => ({
    name: row.cells[0].textContent.trim(),
    account: row.cells[2].textContent.trim(),
    emails: [...row.cells[3].querySelectorAll("div")].map(node => node.textContent.trim()),
  }))`);
}

async function domainTableHeaders(tab) {
  return evaluate(tab.id, `[...document.querySelectorAll("table thead th")].map(cell => cell.textContent.trim())`);
}

async function domainStatusRows(tab) {
  return evaluate(tab.id, `[...document.querySelectorAll("table tbody tr")].map(row => ({
    name: row.cells[0].textContent.trim(),
    status: row.cells[1].textContent.trim(),
    account: row.cells[2].textContent.trim(),
  }))`);
}

async function exerciseDomainSort(tab, url) {
  await connect(tab, catalogEmailZ, catalogTokenZ);
  await see(tab, catalogEmailZ, "table");
  await connect(tab, catalogEmailA, catalogTokenA);
  await see(tab, catalogEmailA, "table");

  const initialSort = await evaluate(tab.id, `(() => {
    const select = document.querySelector('select[name="sort"]');
    return select ? { value: select.value, options: [...select.options].map(option => option.textContent.trim()) } : null;
  })()`);
  assert.deepEqual(initialSort, { value: "name", options: ["Domain A–Z", "Cloudflare account", "Management email"] });

  assert.deepEqual(await domainRows(tab), [
    { name: "aardvark.test", account: "Cedar", emails: [catalogEmailZ] },
    { name: "denied.test", account: "Acme · …aaaaa", emails: [firstEmail] },
    { name: "empty.test", account: "Acme · …aaaaa", emails: [firstEmail] },
    { name: "example.test", account: "Acme · …aaaaa", emails: [firstEmail, secondEmail] },
    { name: "example.test", account: "Acme · …caaaa", emails: [catalogEmailA] },
    { name: "example.test", account: "Bureau", emails: [firstEmail] },
    { name: "example.test.org", account: "Acme · …caaaa", emails: [catalogEmailZ, catalogEmailA] },
    { name: "sub.example.test", account: "Cedar", emails: [catalogEmailA] },
  ]);

  await selectOption(tab, "sort", "account");
  assert.deepEqual(await domainRows(tab), [
    { name: "denied.test", account: "Acme · …aaaaa", emails: [firstEmail] },
    { name: "empty.test", account: "Acme · …aaaaa", emails: [firstEmail] },
    { name: "example.test", account: "Acme · …aaaaa", emails: [firstEmail, secondEmail] },
    { name: "example.test", account: "Acme · …caaaa", emails: [catalogEmailA] },
    { name: "example.test.org", account: "Acme · …caaaa", emails: [catalogEmailZ, catalogEmailA] },
    { name: "example.test", account: "Bureau", emails: [firstEmail] },
    { name: "aardvark.test", account: "Cedar", emails: [catalogEmailZ] },
    { name: "sub.example.test", account: "Cedar", emails: [catalogEmailA] },
  ]);

  await selectOption(tab, "sort", "email");
  const emailOrder = [
    { name: "example.test", account: "Acme · …caaaa", emails: [catalogEmailA] },
    { name: "example.test.org", account: "Acme · …caaaa", emails: [catalogEmailZ, catalogEmailA] },
    { name: "sub.example.test", account: "Cedar", emails: [catalogEmailA] },
    { name: "denied.test", account: "Acme · …aaaaa", emails: [firstEmail] },
    { name: "empty.test", account: "Acme · …aaaaa", emails: [firstEmail] },
    { name: "example.test", account: "Acme · …aaaaa", emails: [firstEmail, secondEmail] },
    { name: "example.test", account: "Bureau", emails: [firstEmail] },
    { name: "aardvark.test", account: "Cedar", emails: [catalogEmailZ] },
  ];
  assert.deepEqual(await domainRows(tab), emailOrder);

  await send("Target.closeTarget", { targetId: tab.targetId });
  tab = await openDashboard(url);
  await see(tab, catalogEmailZ, "table");
  await see(tab, firstEmail, "table");
  await eventually("domains finished loading", () => evaluate(tab.id, '!document.body.textContent.includes("Loading domains")'));
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'select[name="sort"]\').value'), "email");
  assert.deepEqual(await domainRows(tab), emailOrder);
  console.log("Domains sort supports Domain A–Z, Cloudflare account, Management email, and persists across reopen");
  return tab;
}

async function exerciseDomainFilters(tab, url) {
  const initialFilters = await evaluate(tab.id, `(() => {
    const account = document.querySelector('select[name="accountFilter"]');
    const email = document.querySelector('select[name="emailFilter"]');
    return account && email ? {
      accountValue: account.value,
      accountOptions: [...account.options].map(option => ({ value: option.value, text: option.textContent.trim() })),
      emailValue: email.value,
      emailFirstOption: email.options[0]?.textContent.trim(),
    } : null;
  })()`);
  assert(initialFilters, "Expected accountFilter and emailFilter selects");
  assert.equal(initialFilters.accountValue, "");
  assert.equal(initialFilters.emailValue, "");
  assert.equal(initialFilters.accountOptions[0].text, "All accounts");
  assert.equal(initialFilters.emailFirstOption, "All emails");
  assert(initialFilters.accountOptions.some(option => option.value === zoneA.account.id && option.text === "Acme · …aaaaa"));
  assert(initialFilters.accountOptions.some(option => option.value === acmeCollisionAccount.id && option.text === "Acme · …caaaa"));

  await selectOption(tab, "accountFilter", acmeCollisionAccount.id);
  assert.deepEqual(await domainRows(tab), [
    { name: "example.test", account: "Acme · …caaaa", emails: [catalogEmailA] },
    { name: "example.test.org", account: "Acme · …caaaa", emails: [catalogEmailZ, catalogEmailA] },
  ]);

  await selectOption(tab, "emailFilter", catalogEmailZ);
  assert.deepEqual(await domainRows(tab), [
    { name: "example.test.org", account: "Acme · …caaaa", emails: [catalogEmailZ, catalogEmailA] },
  ]);

  const readsBeforeOpen = requests.length;
  await click(tab, "example.test.org");
  const chooserOptions = await evaluate(tab.id, '[...document.querySelectorAll(\'[role="dialog"] button\')].map(button => button.textContent.trim())');
  assert(chooserOptions.includes(catalogEmailZ) && chooserOptions.includes(catalogEmailA));
  await click(tab, catalogEmailA, '[role="dialog"]');
  await see(tab, "198.51.100.12", "table");
  await see(tab, "Acme · …caaaa", "main");
  assert(requests.slice(readsBeforeOpen).some(({ pathname, token }) =>
    pathname.endsWith(`/${zonePrefix.id}/dns_records`) && token === catalogTokenA));

  await click(tab, "Back to domains");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'select[name="accountFilter"]\').value'), acmeCollisionAccount.id);
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'select[name="emailFilter"]\').value'), catalogEmailZ);
  assert.deepEqual(await domainRows(tab), [
    { name: "example.test.org", account: "Acme · …caaaa", emails: [catalogEmailZ, catalogEmailA] },
  ]);

  await selectOption(tab, "accountFilter", "");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'select[name="emailFilter"]\').value'), catalogEmailZ);
  assert.deepEqual(await domainRows(tab), [
    { name: "example.test.org", account: "Acme · …caaaa", emails: [catalogEmailZ, catalogEmailA] },
    { name: "aardvark.test", account: "Cedar", emails: [catalogEmailZ] },
  ]);

  await selectOption(tab, "accountFilter", acmeCollisionAccount.id);
  assert.equal((await domainRows(tab)).length, 1);
  await click(tab, "Clear filters");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'select[name="accountFilter"]\').value'), "");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'select[name="emailFilter"]\').value'), "");
  assert.equal((await domainRows(tab)).length, 8);

  await selectOption(tab, "accountFilter", cedarAccount.id);
  await selectOption(tab, "emailFilter", catalogEmailA);
  assert.deepEqual(await domainRows(tab), [
    { name: "sub.example.test", account: "Cedar", emails: [catalogEmailA] },
  ]);

  await send("Target.closeTarget", { targetId: tab.targetId });
  tab = await openDashboard(url);
  await see(tab, catalogEmailZ, "table");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'select[name="accountFilter"]\').value'), "");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'select[name="emailFilter"]\').value'), "");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'select[name="sort"]\').value'), "email");
  assert.equal((await domainRows(tab)).length, 8);
  const storedKeys = Object.keys(await evaluate(tab.id, "chrome.storage.local.get(null)"));
  assert.deepEqual(storedKeys.sort(), ["toolkitDomainSort", "toolkitTheme", "toolkitVault"]);
  console.log("Domains filters narrow by account/email, preserve across DNS navigation, reset on reopen, and keep full connection choices");
  return tab;
}

async function searchOptions(tab) {
  return evaluate(tab.id, `[...document.querySelectorAll('[role="listbox"] [role="option"]')].map(node => ({
    text: node.textContent.trim(),
    highlighted: node.hasAttribute("data-highlighted") || node.getAttribute("aria-selected") === "true",
  }))`);
}

async function clickElement(tab, selector, index = 0) {
  const point = await eventually(selector, () => evaluate(tab.id, `(() => {
    const node = document.querySelectorAll(${JSON.stringify(selector)})[${index}];
    if (!node) return null;
    node.scrollIntoView({ block: "center", inline: "center" });
    const box = node.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  })()`));
  await mouseClickPoint(tab, point);
}

async function exerciseDomainSearch(tab) {
  await selectOption(tab, "accountFilter", cedarAccount.id);
  assert.equal((await domainRows(tab)).length, 2);

  await fill(tab, "domainSearch", "  EXAMPLE.TEST  ");
  await eventually("search results rendered", async () => (await searchOptions(tab)).length === 5);
  const ranked = await searchOptions(tab);
  assert(ranked[0].text.includes("example.test") && ranked[0].text.includes("Acme · …aaaaa") && ranked[0].text.includes(firstEmail) && ranked[0].text.includes(secondEmail));
  assert(ranked[1].text.includes("example.test") && ranked[1].text.includes("Acme · …caaaa") && ranked[1].text.includes(catalogEmailA));
  assert(ranked[2].text.includes("example.test") && ranked[2].text.includes("Bureau") && ranked[2].text.includes(firstEmail));
  assert(ranked[3].text.includes("example.test.org") && ranked[3].text.includes("Acme · …caaaa") && ranked[3].text.includes(catalogEmailZ) && ranked[3].text.includes(catalogEmailA));
  assert(ranked[4].text.includes("sub.example.test") && ranked[4].text.includes("Cedar") && ranked[4].text.includes(catalogEmailA));

  await pressKey(tab.id, "Escape", 27);
  await eventually("search list dismissed by Escape", () => evaluate(tab.id, '!document.querySelector(\'[role="listbox"]\')'));

  await evaluate(tab.id, `(() => {
    const input = document.querySelector('input[name="domainSearch"]');
    input.focus();
    input.select();
  })()`);
  await pressKey(tab.id, "Backspace", 8);
  await fill(tab, "domainSearch", "  EXAMPLE.TEST  ");
  await eventually("search results reopened", async () => (await searchOptions(tab)).length === 5);

  await pressKey(tab.id, "ArrowDown", 40);
  await eventually("second option highlighted", async () => (await searchOptions(tab))[1]?.highlighted);
  await pressKey(tab.id, "ArrowDown", 40);
  await eventually("third option highlighted", async () => (await searchOptions(tab))[2]?.highlighted);
  await pressKey(tab.id, "ArrowUp", 38);
  await eventually("second option re-highlighted", async () => (await searchOptions(tab))[1]?.highlighted);

  const readsBeforeKeyboardOpen = requests.length;
  await pressKey(tab.id, "Enter", 13);
  await see(tab, "198.51.100.11", "table");
  await see(tab, "Acme · …caaaa", "main");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'input[name="domainSearch"]\').value'), "");
  assert(requests.slice(readsBeforeKeyboardOpen).some(({ pathname, token }) =>
    pathname.endsWith(`/${zoneAcmeCollision.id}/dns_records`) && token === catalogTokenA));

  await fill(tab, "recordSearch", "198.51.100.11");
  await setRowSelected(tab, "Select A www.example.test", true);
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 1);

  await click(tab, "Add record");
  await see(tab, "Add DNS record", '[role="dialog"]');
  await eventually("focus in Add record dialog", () => evaluate(tab.id, 'document.querySelector(\'[role="dialog"]\')?.contains(document.activeElement)'));
  const searchBox = await evaluate(tab.id, `(() => {
    const box = document.querySelector('input[name="domainSearch"]').getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  })()`);
  for (let step = 0; step < 3; step++) {
    await pressKey(tab.id, "Tab", 9);
    assert.equal(await evaluate(tab.id, 'document.querySelector(\'[role="dialog"]\').contains(document.activeElement)'), true);
  }
  await mouseClickPoint(tab, searchBox);
  assert.equal(await evaluate(tab.id, 'Boolean(document.querySelector(\'[role="dialog"]\'))'), true);
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'[role="dialog"]\').contains(document.activeElement)'), true);
  await pressKey(tab.id, "Escape", 27);
  await eventually("Add record dialog closed", () => evaluate(tab.id, '!document.querySelector(\'[role="dialog"]\')'));

  await click(tab, "Delete A www.example.test");
  await see(tab, "Delete DNS record?", '[role="alertdialog"]');
  await eventually("focus in Delete record dialog", () => evaluate(tab.id, 'document.querySelector(\'[role="alertdialog"]\')?.contains(document.activeElement)'));
  await pressKey(tab.id, "Tab", 9);
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'[role="alertdialog"]\').contains(document.activeElement)'), true);
  await mouseClickPoint(tab, searchBox);
  assert.equal(await evaluate(tab.id, 'Boolean(document.querySelector(\'[role="alertdialog"]\'))'), true);
  await click(tab, "Cancel", '[role="alertdialog"]');
  await eventually("Delete record dialog closed", () => evaluate(tab.id, '!document.querySelector(\'[role="alertdialog"]\')'));

  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 1);

  const readsBeforeMouseSwitch = requests.length;
  await fill(tab, "domainSearch", "example.test.org");
  await eventually("prefix result visible", async () => (await searchOptions(tab)).length === 1);
  await clickElement(tab, '[role="listbox"] [role="option"]');
  await see(tab, "Choose a connection", '[role="dialog"]');
  const switchChoices = await evaluate(tab.id, '[...document.querySelectorAll(\'[role="dialog"] button\')].map(button => button.textContent.trim())');
  assert(switchChoices.includes(catalogEmailZ) && switchChoices.includes(catalogEmailA));
  await click(tab, catalogEmailZ, '[role="dialog"]');
  await see(tab, "198.51.100.12", "table");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'input[name="domainSearch"]\').value'), "");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'input[name="recordSearch"]\').value'), "");
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 0);
  assert(requests.slice(readsBeforeMouseSwitch).some(({ pathname, token }) =>
    pathname.endsWith(`/${zonePrefix.id}/dns_records`) && token === catalogTokenZ));

  const readsBeforeDirectSwitch = requests.length;
  await fill(tab, "domainSearch", "aardvark");
  await eventually("aardvark result visible", async () => (await searchOptions(tab)).length === 1);
  await clickElement(tab, '[role="listbox"] [role="option"]');
  await see(tab, "198.51.100.14", "table");
  assert.equal(await evaluate(tab.id, 'Boolean(document.querySelector(\'[role="dialog"]\'))'), false);
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'input[name="domainSearch"]\').value'), "");
  assert(requests.slice(readsBeforeDirectSwitch).some(({ pathname, token }) =>
    pathname.endsWith(`/${zoneAardvark.id}/dns_records`) && token === catalogTokenZ));

  await click(tab, "Back to domains");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'select[name="accountFilter"]\').value'), cedarAccount.id);
  await click(tab, "Clear filters");
  await selectOption(tab, "sort", "name");
  console.log("Search domains spans filtered catalog, ranks exact/prefix/substring, supports keyboard/mouse and clears query and record selection");
}

async function exerciseZoneFileImport(tab, pending) {
  const dialog = '[role="dialog"]';
  const imports = () => requests.filter(({ pathname }) => pathname === importPath);
  async function chooseFile(contents) {
    await evaluate(tab.id, `(() => {
      const input = document.querySelector('[role="dialog"] input[type="file"]');
      const selected = new DataTransfer();
      selected.items.add(new File([${JSON.stringify(contents)}], "test.zone", { type: "text/plain" }));
      input.files = selected.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
  }
  async function submit(contents) {
    await chooseFile(contents);
    await click(tab, "Import records", dialog);
  }
  async function openImport() {
    await click(tab, "Import and Export");
    await eventually("Import enabled after DNS records load", () => evaluate(tab.id, `(() => {
      const item = ${buttons("Import DNS records", '[role="menu"]')}[0];
      return item && item.getAttribute("aria-disabled") !== "true";
    })()`));
    await click(tab, "Import DNS records", '[role="menu"]');
    await see(tab, bureauEmail, dialog);
    await see(tab, 'example.co.uk', dialog);
    await see(tab, 'Bureau', dialog);
  }

  await openImport();
  assert.equal(await evaluate(tab.id, `document.querySelectorAll('${dialog} input[type="checkbox"]:not([aria-hidden="true"])').length`), 0);
  const proxySwitch = `${dialog} button[role="switch"]`;
  const switchMeta = await evaluate(tab.id, `(() => {
    const sw = document.querySelector(${JSON.stringify(proxySwitch)});
    if (!sw) return null;
    const labelledBy = sw.getAttribute("aria-labelledby");
    const describedBy = sw.getAttribute("aria-describedby");
    return {
      checked: sw.getAttribute("aria-checked"),
      text: sw.textContent.trim(),
      labelText: labelledBy ? document.getElementById(labelledBy)?.textContent.trim() : null,
      helpText: describedBy ? document.getElementById(describedBy)?.textContent.trim() : null,
    };
  })()`);
  assert.deepEqual(switchMeta, {
    checked: "true",
    text: "Proxied",
    labelText: "Proxy imported DNS records",
    helpText: "Cloudflare uses cf-proxied tags in the file when present.",
  });
  const before = imports().length;
  const fixture = pending ? maxImportZoneFile : importZoneFile;
  if (pending) {
    await submit(`${maxImportZoneFile} `);
    await see(tab, "256 KiB", `${dialog} [role="alert"]`);
    assert.equal(imports().length, before);
  } else {
    await evaluate(tab.id, `document.querySelector(${JSON.stringify(proxySwitch)}).focus()`);
    await pressKey(tab.id, " ", 32);
    await eventually("import switch toggled off by Space", () => evaluate(tab.id,
      `document.querySelector(${JSON.stringify(proxySwitch)})?.getAttribute("aria-checked") === "false" &&
       document.querySelector(${JSON.stringify(proxySwitch)})?.textContent.trim() === "DNS only"`));
    await clickElement(tab, proxySwitch);
    await eventually("import switch toggled on by click", () => evaluate(tab.id,
      `document.querySelector(${JSON.stringify(proxySwitch)})?.getAttribute("aria-checked") === "true" &&
       document.querySelector(${JSON.stringify(proxySwitch)})?.textContent.trim() === "Proxied"`));
    await clickElement(tab, proxySwitch);
    await eventually("import switch toggled back to DNS only", () => evaluate(tab.id,
      `document.querySelector(${JSON.stringify(proxySwitch)})?.getAttribute("aria-checked") === "false"`));
  }
  const reads = requests.length;
  await submit(fixture);
  await eventually("parsed record count", () => evaluate(tab.id,
    '[...document.querySelectorAll(\'[role="status"]\')].some(status => status.textContent.includes("Parsed 2"))',
  ));
  await see(tab, pending ? "added 1" : "added 0");
  if (!pending) {
    await see(tab, "The imported record already exists.");
    await see(tab, "Cloudflare kept the existing record.");
  }
  await see(tab, "imported.example.co.uk", "table");
  assert.equal(imports().length, before + 1);
  assert.deepEqual(imports().at(-1).body, {
    name: "test.zone", bytes: Buffer.from(fixture), proxied: String(pending),
  });
  assert(requests.slice(reads).some(({ method, pathname, token }) =>
    method === "GET" && pathname === importPath.replace(/\/import$/, "") && token === bureauToken));

  if (!pending) {
    await openImport();
    importFailure = { status: 400, code: 81040, message: "Invalid zone file on line 2" };
    await submit(importZoneFile);
    await see(tab, "Invalid zone file on line 2", `${dialog} [role="alert"]`);
    await click(tab, "Cancel", dialog);
    await openImport();
    importFailure = { networkError: true };
    await submit(importZoneFile);
    await see(tab, "Reload DNS records before retrying", `${dialog} [role="alert"]`);
    assert.equal(await evaluate(tab.id, `document.querySelector(${JSON.stringify(proxySwitch)})?.disabled`), true);
    await click(tab, "Reload DNS records", dialog);
    await see(tab, "imported.example.co.uk", "table");
    assert.equal(imports().length, before + 3);
  }
}

async function exerciseDomainCreation(tab, url) {
  await click(tab, "Back to domains");
  await connect(tab, bureauEmail, bureauToken, { account: true });
  await see(tab, bureauEmail, "table");
  const dialog = '[role="dialog"]';
  async function submit(name) {
    await click(tab, "Add domain");
    await selectOption(tab, "connection", bureauEmail);
    await see(tab, "Bureau", dialog);
    await fill(tab, "domain", name);
    await click(tab, "Create zone", dialog);
  }

  const writesBefore = writes().length;
  await submit("www.example.co.uk");
  await see(tab, "Enter an apex domain", '[role="alert"]');
  assert.equal(writes().length, writesBefore);
  await click(tab, "Cancel", dialog);
  await submit("refused.test");
  await see(tab, "denied access", '[role="alert"]');
  await click(tab, "Cancel", dialog);
  await submit("duplicate.test");
  await see(tab, "already exists", '[role="alert"]');
  await click(tab, "Cancel", dialog);
  await submit("uncertain.test");
  await see(tab, "Refresh domains before retrying", '[role="alert"]');
  await click(tab, "Refresh domains", dialog);
  await see(tab, "uncertain.test", "table");
  assert.equal(requests.filter(({ method, body }) => method === "POST" && body?.name === "uncertain.test").length, 1);

  await click(tab, "Connections");
  await see(tab, "Connections", "h1");
  await click(tab, "Domains");
  const pending = Promise.withResolvers();
  navigationZoneResponse = pending.promise;
  await submit("navigation.test");
  await eventually("navigation test zone submitted", () => writes().some(({ body }) => body?.name === "navigation.test"));
  await evaluate(tab.id, "history.back()");
  await see(tab, "Connections", "h1");
  pending.resolve();
  await see(tab, "3 domains", "main ul");
  await click(tab, "Domains");
  await see(tab, "navigation.test", "table");

  await submit("example.co.uk");
  await see(tab, "example.co.uk", "main");
  await eventually("focus on new domain heading", () => evaluate(tab.id, 'document.activeElement === document.querySelector("h1")'));
  await see(tab, "Pending", "main");
  await see(tab, nameservers[0], "main");
  assert.equal(await evaluate(tab.id, 'document.querySelector("main a[href*=dns]").href'), `https://dash.cloudflare.com/${zoneB.account.id}/example.co.uk/dns/records`);
  assert.deepEqual(writes().at(-1), {
    method: "POST", pathname: "/client/v4/zones", token: bureauToken, page: 1,
    body: { account: { id: zoneB.account.id }, name: "example.co.uk", type: "full" },
  });
  await send("Target.closeTarget", { targetId: tab.targetId });
  tab = await openDashboard(url);
  await click(tab, "example.co.uk");
  const setup = '[aria-label="Domain setup"]';
  await see(tab, "Pending", setup);
  const disclosure = `${setup} button[aria-expanded]`;
  async function expectSetup(expanded, status, hovered = false) {
    assert.equal(await evaluate(tab.id, `document.querySelector(${JSON.stringify(disclosure)})?.getAttribute("aria-expanded")`), String(expanded));
    await eventually(`setup panel visibility ${expanded}`, () =>
      evaluate(tab.id, `Boolean(document.querySelector('${setup} a')?.checkVisibility()) === ${String(expanded)}`));
    const label = await evaluate(tab.id, `(() => {
      const trigger = document.querySelector('${disclosure}');
      const label = trigger.querySelector('[role="status"] strong');
      return {
        text: label.textContent, visible: label.checkVisibility(), hovered: trigger.matches(":hover"),
        color: getComputedStyle(label).color, defaultColor: getComputedStyle(trigger).color,
      };
    })()`);
    assert.equal(label.text, status);
    assert(label.visible, `${status} should be visible with aria-expanded=${expanded}`);
    if (hovered) assert(label.hovered, `${status} trigger should be hovered`);
    if (status === "Pending" || status === "Active") {
      assert.notEqual(label.color, label.defaultColor, `${status} should use a status color`);
      await assertTextContrast(tab, `${disclosure} [role="status"] strong`, setup);
    } else {
      assert.equal(label.color, label.defaultColor, `${status} should use the default text color`);
    }
  }
  await expectSetup(true, "Pending");
  await see(tab, nameservers[1], setup);
  await see(tab, "Import and Export", setup);
  await see(tab, "before changing nameservers at your registrar", setup);
  await exerciseZoneFileImport(tab, true);
  const origin = await evaluate(tab.id, "location.origin");
  await send("Browser.setPermission", { origin, permission: { name: "clipboard-read" }, setting: "granted" });
  const copyButtons = `${setup} li button`;
  const readCopyButtons = () => evaluate(tab.id, `[...document.querySelectorAll('${copyButtons}')].map(button => ({
    label: button.textContent.trim(),
    name: button.getAttribute("aria-label"),
    width: button.getBoundingClientRect().width,
    height: button.getBoundingClientRect().height,
    fontSize: getComputedStyle(button).fontSize,
    cursor: getComputedStyle(button).cursor,
    color: getComputedStyle(button.firstElementChild ?? button).color
  }))`);
  const initialCopyButtons = await readCopyButtons();
  assert.deepEqual(initialCopyButtons.map(({ label, name, height, fontSize }) => ({ label, name, height, fontSize })),
    nameservers.map(hostname => ({ label: "Copy", name: `Copy ${hostname}`, height: 24, fontSize: "12px" })));

  async function expectCopied(index) {
    const hostname = nameservers[index];
    await see(tab, `Copied ${hostname}`, `${setup} [role="status"]:not(button *)`);
    const current = await readCopyButtons();
    assert.deepEqual(current.map(({ label, name, width }) => ({ label, name, width })),
      nameservers.map((name, i) => ({
        label: i === index ? "Copied" : "Copy",
        name: `${i === index ? "Copied" : "Copy"} ${name}`,
        width: initialCopyButtons[i].width,
      })));
    assert.notEqual(current[index].color, initialCopyButtons[index].color);
    await assertTextContrast(tab, `${copyButtons}[aria-label="Copied ${hostname}"] span`, setup);
    assert.equal(await evaluate(tab.id, "navigator.clipboard.readText()"), hostname);
  }

  await click(tab, `Copy ${nameservers[0]}`, setup);
  await expectCopied(0);
  await pressKey(tab.id, "Tab", 9);
  const keyboardCopyFocused = () => evaluate(tab.id, `(() => {
    const button = document.querySelectorAll('${copyButtons}')[1];
    return button === document.activeElement && button.matches(":focus-visible") &&
      getComputedStyle(button).outlineStyle === "solid";
  })()`);
  async function delayNameserverCopy() {
    await evaluate(tab.id, `(() => {
      const writeText = navigator.clipboard.writeText.bind(navigator.clipboard);
      const { promise, resolve } = Promise.withResolvers();
      window.finishNameserverCopy = () => {
        delete navigator.clipboard.writeText;
        delete window.finishNameserverCopy;
        resolve();
      };
      navigator.clipboard.writeText = hostname => promise.then(() => writeText(hostname));
    })()`);
  }
  const finishNameserverCopy = () => evaluate(tab.id, "window.finishNameserverCopy()");
  assert(await keyboardCopyFocused());
  await delayNameserverCopy();
  await pressKey(tab.id, "Enter", 13);
  assert(await keyboardCopyFocused());
  const pendingCopyButton = (await readCopyButtons())[1];
  assert.equal(pendingCopyButton.label, "Copy");
  assert.equal(pendingCopyButton.cursor, "not-allowed");
  await finishNameserverCopy();
  await expectCopied(1);
  assert(await keyboardCopyFocused());
  await eventually("nameserver button returns to Copy", async () =>
    (await readCopyButtons())[1].label === "Copy");

  assert.equal(await evaluate(tab.id, 'document.querySelector("main a[href*=dns]").href'), `https://dash.cloudflare.com/${zoneB.account.id}/example.co.uk/dns/records`);
  await delayNameserverCopy();
  await click(tab, `Copy ${nameservers[0]}`, setup);
  await click(tab, "Domain status Pending", setup);
  await expectSetup(false, "Pending");
  const { targetId: foregroundTab } = await send("Target.createTarget", { url: "about:blank" });
  await send("Target.activateTarget", { targetId: foregroundTab });
  await eventually("dashboard loses focus", () => evaluate(tab.id, "!document.hasFocus()"));
  await finishNameserverCopy();
  const copyErrorVisible = () => evaluate(tab.id, `(() => {
    const alert = [...document.querySelectorAll('${setup} [role="alert"]')]
      .find(node => node.textContent.includes("Could not copy nameserver"));
    return alert?.checkVisibility();
  })()`);
  await eventually("visible copy error while domain setup is closed", copyErrorVisible);
  await send("Target.closeTarget", { targetId: foregroundTab });
  await send("Target.activateTarget", { targetId: tab.targetId });
  assert.equal(await evaluate(tab.id, "navigator.clipboard.readText()"), nameservers[1]);
  await send("Browser.resetPermissions");
  console.log("Compact nameserver buttons keep their width and focus, copy exact values, reset, and show delayed clipboard rejection while setup is closed");
  await click(tab, "Refresh domain", setup);
  await see(tab, "Refresh domain", setup);
  await expectSetup(false, "Pending");
  zoneDetailResponse = () => ({ networkError: true });
  await click(tab, "Refresh domain", setup);
  await see(tab, "Could not reach Cloudflare", `${setup} [role="alert"]`);
  await expectSetup(false, "Pending");
  zoneDetailResponse = undefined;
  await click(tab, "Domain status Pending", setup);
  await expectSetup(true, "Pending", true);
  assert.deepEqual(await readCopyButtons(), initialCopyButtons);
  await click(tab, "Refresh domain", setup);
  await eventually("domain refresh error cleared", () => evaluate(tab.id,
    `!document.querySelector('${setup} button:disabled') && !document.querySelector('${setup} [role="alert"]')?.textContent.includes("Could not reach Cloudflare")`));
  await expectSetup(true, "Pending");
  onboardedZones.find(({ name }) => name === "example.co.uk").status = "active";
  await click(tab, "Refresh domain", setup);
  await see(tab, "Active", setup);
  await expectSetup(false, "Active");
  assert(await copyErrorVisible());
  const statusPoint = await evaluate(tab.id, `(() => {
    const box = document.querySelector('${disclosure}').getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  })()`);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...statusPoint }, tab.id);
  await expectSetup(false, "Active", true);
  await evaluate(tab.id, `document.querySelector('${disclosure}').focus()`);
  await pressKey(tab.id, "Enter", 13);
  await expectSetup(true, "Active");
  await click(tab, "Refresh domain", setup);
  await see(tab, "Refresh domain", setup);
  await expectSetup(true, "Active");
  await click(tab, "Back to domains");
  await click(tab, "example.co.uk");
  await see(tab, "Active", setup);
  await expectSetup(false, "Active");
  await exerciseZoneFileImport(tab, false);
  console.log("Pending and Active domains import intact BIND files, enforce the size limit, and handle Cloudflare outcomes");
  const activeIndex = onboardedZones.findIndex(({ name }) => name === "example.co.uk");
  onboardedZones.splice(activeIndex, 1);
  await click(tab, "Refresh domain", setup);
  await see(tab, "This domain is no longer available", '[role="alert"]');
  const readsBefore = requests.filter(({ pathname }) => pathname.endsWith("/zone-example.co.uk/dns_records")).length;
  await click(tab, "Refresh domains");
  await see(tab, "Domains", "h1");
  await see(tab, bureauEmail, "table");
  assert.equal(requests.filter(({ pathname }) => pathname.endsWith("/zone-example.co.uk/dns_records")).length, readsBefore);
  await click(tab, zoneEmpty.name);
  await see(tab, "Initializing", setup);
  await expectSetup(true, "Initializing");
  console.log("Setup displays persistent status colors, follows activation, preserves manual choices on refresh, and resets on reentry");
  await click(tab, "Connections");
  await click(tab, "Remove", 'li:has(p)', 2);
  await click(tab, "Remove connection", '[role="alertdialog"]');
  await eventually("Bureau connection removed", () => evaluate(tab.id, `!document.body.textContent.includes(${JSON.stringify(bureauEmail)})`));
  await click(tab, "Domains");
  await click(tab, zoneA.name);
  await click(tab, secondEmail, dialog);
  await see(tab, "CAA", "table");
  console.log("Full setup uses the selected account and token, shows nameservers, and handles denied, duplicate and unconfirmed outcomes");
  return tab;
}

async function exerciseFirstDomain(tab) {
  await click(tab, "Back to domains");
  await connect(tab, emptyEmail, emptyToken, { account: true });
  await connect(tab, unavailableEmail, unavailableToken, { account: true });
  await see(tab, unavailableEmail, '[role="alert"]');
  const dialog = '[role="dialog"]';
  await click(tab, "Add domain");
  await selectOption(tab, "connection", emptyEmail);
  await see(tab, "Account ID", dialog);
  assert.equal(await evaluate(tab.id, `document.querySelector('select[name="connection"]').textContent.includes(${JSON.stringify(unavailableEmail)})`), false);
  await fill(tab, "domain", "first-zone.test");
  const writesBefore = writes().length;
  await fill(tab, "accountId", "a".repeat(32));
  await click(tab, "Create zone", dialog);
  await see(tab, "Check the Account ID and token", '[role="dialog"] [role="alert"]');
  assert.equal(writes().length, writesBefore);
  await fill(tab, "accountId", emptyAccount.id);
  await click(tab, "Create zone", dialog);
  await see(tab, "first-zone.test", "main");
  await see(tab, nameservers[1], "main");
  assert.equal(writes().length, writesBefore + 1);
  const verifiedAt = requests.findIndex(({ method, pathname, token }) => method === "GET" &&
    pathname === `/client/v4/accounts/${emptyAccount.id}/tokens/verify` && token === emptyToken);
  assert(verifiedAt >= 0);
  assert(requests.slice(verifiedAt + 1).some(({ method, pathname, token, body }) => method === "POST" &&
    pathname === "/client/v4/zones" && token === emptyToken && body.account.id === emptyAccount.id));
  await click(tab, "Connections");
  for (const email of [emptyEmail, unavailableEmail]) {
    const row = await evaluate(tab.id, `[...document.querySelectorAll('li:has(p)')].findIndex(li => li.textContent.includes(${JSON.stringify(email)}))`);
    await click(tab, "Remove", 'li:has(p)', row);
    await click(tab, "Remove connection", '[role="alertdialog"]');
    await eventually("test connection removed", () => evaluate(tab.id, `!document.body.textContent.includes(${JSON.stringify(email)})`));
  }
  await click(tab, "Domains");
  await click(tab, zoneA.name);
  await click(tab, secondEmail, dialog);
  await see(tab, "CAA", "table");
  console.log("Empty account requires verified Account ID, and a failed list stays unavailable");
}

async function exerciseDashboardNavigation(url) {
  const connections = await openDashboard(url);
  const domains = await openDashboard(url);
  for (const tab of [connections, domains]) await see(tab, "Domains", "h1");
  await click(connections, "Connections");
  await see(connections, "Connections", "h1");
  const destination = await evaluate(connections.id, "location.href");
  assert.notEqual(destination, url, "Connections has its own URL");

  await click(connections, "Add connection");
  const draftEmail = "navigation-draft@example.test";
  const draftToken = "navigation-draft-token";
  await fill(connections, "email", draftEmail);
  await fill(connections, "token", draftToken);
  const draftUrl = await evaluate(connections.id, "decodeURIComponent(location.href)");
  for (const sensitive of [firstToken, firstEmail, password, draftEmail, draftToken]) {
    assert(!draftUrl.includes(sensitive));
  }

  for (const [tab, heading] of [[connections, "Connections"], [domains, "Domains"]]) {
    const loadedAt = await evaluate(tab.id, "performance.timeOrigin");
    await send("Page.reload", {}, tab.id);
    await eventually(`${heading} tab reloaded`, () => evaluate(tab.id, `performance.timeOrigin !== ${loadedAt}`));
    await see(tab, heading, "h1");
  }
  assert.equal(await evaluate(connections.id, 'document.querySelector("[role=dialog]")'), null);
  await evaluate(connections.id, "history.back()");
  await see(connections, "Domains", "h1");
  await evaluate(connections.id, "history.forward()");
  await see(connections, "Connections", "h1");
  assert.equal(await evaluate(domains.id, "location.href"), url);

  const fresh = await openDashboard(url);
  await see(fresh, "Bureau", "table");
  await send("Target.closeTarget", { targetId: fresh.targetId });
  await click(connections, "Domains");
  await click(connections, "Connections");
  await click(domains, "Lock vault");
  for (const tab of [connections, domains]) {
    await see(tab, "Unlock your vault", "h1");
    assert.equal(await evaluate(tab.id, "location.href"), url);
  }
  await fill(domains, "password", password);
  await click(domains, "Unlock vault");
  for (const tab of [connections, domains]) await see(tab, "Bureau", "table");
  await evaluate(connections.id, "history.go(-2)");
  await eventually("discarded Connections history", async () => {
    const history = await send("Page.getNavigationHistory", {}, connections.id);
    return history.currentIndex === history.entries.length - 3;
  });
  await see(connections, "Domains", "h1");
  assert.equal(await evaluate(connections.id, "location.href"), url);
  for (const tab of [connections, domains]) await send("Target.closeTarget", { targetId: tab.targetId });
  console.log("dashboard navigation: independent reload, Back and Forward, base URL and cross-tab lock");
}

async function exerciseSettingsNavigation(tab) {
  assert.deepEqual(await evaluate(tab.id,
    '[...document.querySelectorAll("nav a[href]")].map(link => link.textContent.trim())'),
    ["Domains", "Connections", "Settings"]);
  await click(tab, "Connections");
  await see(tab, "Connections", "h1");
  await click(tab, "Settings");
  await see(tab, "Settings", "h1");
  const loadedAt = await evaluate(tab.id, "performance.timeOrigin");
  await send("Page.reload", {}, tab.id);
  await eventually("Settings tab reloaded", () => evaluate(tab.id, `performance.timeOrigin !== ${loadedAt}`));
  await see(tab, "Settings", "h1");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'nav [aria-current="page"]\').textContent.trim()'), "Settings");
  await evaluate(tab.id, "history.back()");
  await see(tab, "Connections", "h1");
  await evaluate(tab.id, "history.forward()");
  await see(tab, "Settings", "h1");
  assert.deepEqual(await evaluate(tab.id, `Array.from(document.querySelectorAll('select[name="theme"] option'))
    .map(option => [option.textContent, option.selected])`), [["System", true], ["Dark", false], ["Light", false]]);
  await click(tab, "Domains");
  console.log("Settings navigation: ordered links, reload, Back and Forward");
}

async function downloadToolkitBackup(tab, directory, sourcePassword = password) {
  const path = resolve(directory, "cloudflare-toolkit-backup.json");
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: directory });
  await click(tab, "Export backup");
  await eventually("a fresh password prompt", () => evaluate(tab.id,
    'document.querySelector(\'[role="dialog"] input[type="password"]\')?.value === ""'));
  await fill(tab, "password", sourcePassword);
  await click(tab, "Download backup", '[role="dialog"]');
  await eventually("encrypted Toolkit backup download", () => existsSync(path));
  await eventually("backup dialog closed", () => evaluate(tab.id, '!document.querySelector("[role=dialog]")'));
  return path;
}

async function createToolkitBackupFixture(url) {
  const tab = await openDashboard(url);
  await see(tab, "Set up your vault", "h1");
  await fill(tab, "password", password);
  await fill(tab, "confirmation", password);
  await click(tab, "Create vault");
  await click(tab, "Connections");
  await connect(tab, firstEmail, firstToken);
  await connect(tab, secondEmail, secondToken, { account: true });
  await click(tab, "Domains");
  await selectOption(tab, "sort", "email");
  await click(tab, "Settings");
  await selectOption(tab, "theme", "dark");
  await expectAppearance(tab, "dark");
  return downloadToolkitBackup(tab, resolve(profile, "backup-fixture"));
}

async function chooseToolkitBackup(tab, path) {
  const { root } = await send("DOM.getDocument", {}, tab.id);
  const { nodeId } = await send("DOM.querySelector", {
    nodeId: root.nodeId, selector: '[role="dialog"] input[type="file"]',
  }, tab.id);
  assert(nodeId, "The backup file picker was missing");
  await send("DOM.setFileInputFiles", { nodeId, files: [path] }, tab.id);
}

async function restartWithExtension(output, url, userDataDir) {
  await chrome.close();
  chrome = startChrome(userDataDir);
  const { id } = await send("Extensions.loadUnpacked", { path: output });
  assert(url.startsWith(`chrome-extension://${id}/`));
  return id;
}

async function installFakeClock(tab) {
  await evaluate(tab.id, `(() => {
    if (!window.__origDateNow) {
      window.__origDateNow = Date.now;
      window.__clockOffsetMs = 0;
      Date.now = () => window.__origDateNow() + window.__clockOffsetMs;
    } else {
      window.__clockOffsetMs = 0;
    }
  })()`);
}

async function advanceClock(tab, ms) {
  await evaluate(tab.id, `window.__clockOffsetMs = (window.__clockOffsetMs ?? 0) + ${ms};`);
}

async function restoreClock(tab) {
  await evaluate(tab.id, `(() => {
    if (window.__origDateNow) {
      Date.now = window.__origDateNow;
      delete window.__origDateNow;
      delete window.__clockOffsetMs;
    }
  })()`).catch(() => {});
}

async function openZoneWithConnection(tab, zoneName, email) {
  await click(tab, zoneName);
  if (email && await evaluate(tab.id, 'Boolean(document.querySelector(\'[role="dialog"]\'))')) {
    await click(tab, email, '[role="dialog"]');
  }
}

function countZoneReads(since, zone, tokenFilter) {
  return requests.slice(since).filter(({ method, pathname, token }) =>
    method === "GET" && pathname === `/client/v4/zones/${zone.id}/dns_records` && (!tokenFilter || token === tokenFilter));
}

async function selectZoneFile(tab, contents, filename) {
  await evaluate(tab.id, `(() => {
    const input = document.querySelector('[role="dialog"] input[type="file"]');
    const selected = new DataTransfer();
    selected.items.add(new File([${JSON.stringify(contents)}], ${JSON.stringify(filename)}, { type: "text/plain" }));
    input.files = selected.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
}

async function exerciseRefreshDomain(tab, url) {
  const setup = '[aria-label="Domain setup"]';
  const disclosure = `${setup} button[aria-expanded]`;
  const stayOld = { id: "r-stay", type: "A", name: "stay-old.refresh-match.test", content: "198.51.100.1", ttl: 300, proxiable: true, proxied: false };
  const stayNew = { ...stayOld, name: "stay-new.refresh-match.test", content: "198.51.100.9" };
  const gone = { id: "r-gone", type: "A", name: "gone.refresh-match.test", content: "198.51.100.2", ttl: 300, proxiable: true, proxied: false };
  const unmatched = { id: "r-other", type: "A", name: "other.unrelated.test", content: "198.51.100.3", ttl: 300, proxiable: true, proxied: false };
  const added = { id: "r-added", type: "A", name: "added.refresh-match.test", content: "198.51.100.4", ttl: 300, proxiable: true, proxied: false };

  zoneB.status = "pending";
  zoneRecords.set(zoneB.id, [stayOld, gone, unmatched]);
  await click(tab, "Refresh domains");
  await see(tab, "example.test", "table");
  await click(tab, zoneB.name, undefined, 1);
  await see(tab, stayOld.name, "table");
  await see(tab, "Pending", setup);
  assert.equal(await evaluate(tab.id, `document.querySelector(${JSON.stringify(disclosure)}).getAttribute("aria-expanded")`), "true");

  await fill(tab, "recordSearch", "refresh-match");
  await setRowSelected(tab, `Select A ${stayOld.name}`, true);
  await setRowSelected(tab, `Select A ${gone.name}`, true);
  await see(tab, "Delete 2 records");

  zoneB.status = "active";
  zoneRecords.set(zoneB.id, [stayNew, unmatched]);
  const beforeExpandedRefresh = requests.length;
  await click(tab, "Refresh domain", setup);
  await see(tab, stayNew.name, "table");
  await see(tab, "Active", setup);
  assert.equal(await evaluate(tab.id, `document.querySelector(${JSON.stringify(disclosure)}).getAttribute("aria-expanded")`), "false");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'input[name="recordSearch"]\').value'), "refresh-match");
  assert.equal(await evaluate(tab.id, `document.querySelector('table').textContent.includes(${JSON.stringify(gone.name)})`), false);
  await see(tab, "Delete 1 record");
  assert.equal(await evaluate(tab.id, `document.querySelector('input[aria-label="Select A ${stayNew.name}"]')?.checked`), true);
  assert.deepEqual(
    requests.slice(beforeExpandedRefresh).map(({ method, pathname, token, page }) => [method, pathname, token, page]),
    [
      ["GET", `/client/v4/zones/${zoneB.id}`, firstToken, 1],
      ["GET", `/client/v4/zones/${zoneB.id}/dns_records`, firstToken, 1],
    ],
  );

  zoneRecords.set(zoneB.id, [stayNew, added, unmatched]);
  const beforeCollapsedRefresh = requests.length;
  await click(tab, "Refresh domain", setup);
  await see(tab, added.name, "table");
  assert.equal(await evaluate(tab.id, `document.querySelector(${JSON.stringify(disclosure)}).getAttribute("aria-expanded")`), "false");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'input[name="recordSearch"]\').value'), "refresh-match");
  assert.equal(await evaluate(tab.id, `document.querySelector('input[aria-label="Select A ${stayNew.name}"]')?.checked`), true);
  assert.deepEqual(
    requests.slice(beforeCollapsedRefresh).map(({ method, pathname, token, page }) => [method, pathname, token, page]),
    [
      ["GET", `/client/v4/zones/${zoneB.id}`, firstToken, 1],
      ["GET", `/client/v4/zones/${zoneB.id}/dns_records`, firstToken, 1],
      ["GET", `/client/v4/zones/${zoneB.id}/dns_records`, firstToken, 2],
    ],
  );

  await click(tab, "Back to domains");
  await click(tab, zoneB.name, undefined, 1);
  await see(tab, stayNew.name, "table");
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 0);
  await click(tab, "Back to domains");

  zoneRecords.set(zoneA.id, [original, similar, caa]);
  await openZoneWithConnection(tab, zoneA.name, secondEmail);
  await see(tab, "CAA", "table");
  await fill(tab, "recordSearch", "192.0.2");
  await setRowSelected(tab, `Select A ${original.name}`, true);

  zoneDetailResponse = () => ({ networkError: true });
  await click(tab, "Refresh domain", setup);
  await see(tab, "Could not reach Cloudflare", `${setup} [role="alert"]`);
  await see(tab, "192.0.2.1", "table");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'input[name="recordSearch"]\').value'), "192.0.2");
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 1);
  assert.equal(await evaluate(tab.id, `${buttons("Refresh domain", setup)}.length`), 1);

  zoneDetailResponse = undefined;
  recordReadHandler = ({ page }) => (page === 2 ? { status: 503, code: 10000 } : undefined);
  await click(tab, "Refresh domain", setup);
  await see(tab, "Cloudflare rejected the request (503, code 10000).", `${setup} [role="alert"]`);
  await see(tab, "192.0.2.1", "table");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'input[name="recordSearch"]\').value'), "192.0.2");
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 1);

  recordReadHandler = undefined;
  zoneRecords.set(zoneA.id, [original, similar, proxiedCname, caa]);
  await click(tab, "Refresh domain", setup);
  await eventually("transient refresh error cleared", () => evaluate(tab.id,
    `!document.querySelector('${setup} button:disabled') && !document.querySelector('${setup} [role="alert"]')`));
  await see(tab, "192.0.2.1", "table");
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'input[name="recordSearch"]\').value'), "192.0.2");
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 1);

  zoneDetailResponse = () => ({ status: 404, code: 7003 });
  await click(tab, "Refresh domain", setup);
  await see(tab, "Domains", "h1");
  zoneDetailResponse = undefined;
  await see(tab, "This domain is no longer available", '[role="alert"]');
  await eventually("loss of access resets URL", () => evaluate(tab.id, "location.href").then((href) => href === url));

  await openZoneWithConnection(tab, zoneA.name, firstEmail);
  await see(tab, proxiedCname.name, "table");
  await click(tab, "Back to domains");

  await click(tab, zoneB.name, undefined, 1);
  await see(tab, stayNew.name, "table");
  denied.add(firstToken);
  await click(tab, "Refresh domain", setup);
  await see(tab, "Domains", "h1");
  denied.delete(firstToken);
  await see(tab, "This domain is no longer available", '[role="alert"]');
  await click(tab, "Refresh domains");
  await see(tab, secondEmail, "table");
  await see(tab, firstEmail, "table");
  zoneB.status = "pending";
  console.log("Refresh domain fetches target zone status and pages, preserves query and matching selection, retries transient errors, and handles loss of access");
}

async function exerciseDnsRecordCache(tab, url) {
  const setup = '[aria-label="Domain setup"]';
  const dialog = '[role="dialog"]';
  const alertdialog = '[role="alertdialog"]';
  const countZoneAReads = (since, tokenFilter = secondToken) => countZoneReads(since, zoneA, tokenFilter);

  await installFakeClock(tab);
  try {
    const r5 = { id: "page3-rec", type: "TXT", name: "page3.example.test", content: '"page-three"', ttl: 60 };
    zoneRecords.set(zoneA.id, [{ ...original }, { ...similar }, { ...proxiedCname }, { ...unproxiableA }, r5]);
    zoneRecords.set(zoneB.id, [{ ...original, id: "bureau-a", content: "198.51.100.1" }]);

    // First visit loads all 3 pages.
    let since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, "page-three", "table");
    assert.deepEqual(countZoneAReads(since).map(({ page }) => page), [1, 2, 3]);

    // A -> B -> A inside 60s sends 0 DNS list requests.
    await click(tab, "Back to domains");
    await click(tab, zoneB.name, undefined, 1);
    await see(tab, "198.51.100.1", "table");
    await click(tab, "Back to domains");

    await advanceClock(tab, 30_000);
    zoneRecords.get(zoneA.id)[4].content = '"external-change"';
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, "page-three", "table");
    assert.equal(countZoneAReads(since).length, 0);

    // A second hit at +55s still hits cache and must not extend the 60s window.
    await click(tab, "Back to domains");
    await advanceClock(tab, 25_000);
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, "page-three", "table");
    assert.equal(countZoneAReads(since).length, 0);

    // Crossing 60s from original read misses and fetches all 3 pages.
    await click(tab, "Back to domains");
    await advanceClock(tab, 6_000);
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, "external-change", "table");
    assert.deepEqual(countZoneAReads(since).map(({ page }) => page), [1, 2, 3]);

    // Manual Refresh domain bypasses reuse within 60s.
    zoneRecords.get(zoneA.id)[4].content = '"manual-refresh"';
    since = requests.length;
    await click(tab, "Refresh domain", setup);
    await see(tab, "manual-refresh", "table");
    assert.deepEqual(countZoneAReads(since).map(({ page }) => page), [1, 2, 3]);

    // Failed partial Refresh domain must not overwrite or renew 60s window.
    await advanceClock(tab, 30_000);
    recordReadHandler = ({ page }) => (page === 2 ? { status: 500, code: 10000 } : undefined);
    await click(tab, "Refresh domain", setup);
    await see(tab, "Cloudflare rejected", `${setup} [role="alert"]`);
    recordReadHandler = undefined;
    await click(tab, "Back to domains");
    await advanceClock(tab, 31_000);
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, "manual-refresh", "table");
    assert.deepEqual(countZoneAReads(since).map(({ page }) => page), [1, 2, 3]);
    await click(tab, "Back to domains");

    // Failed page-2 cold read must never publish page 1.
    await advanceClock(tab, 61_000);
    recordReadHandler = ({ page }) => (page === 2 ? { status: 502, code: 10000 } : undefined);
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, "502", '[role="alert"]');
    recordReadHandler = undefined;
    await click(tab, "Back to domains");
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, "manual-refresh", "table");
    assert.deepEqual(countZoneAReads(since).map(({ page }) => page), [1, 2, 3]);

    // Confirmed single-record add/edit/delete, rejection, and bulk actions update cache without extending TTL.
    await advanceClock(tab, 20_000);
    await click(tab, "Add record");
    await fill(tab, "name", "cache-add.example.test");
    await fill(tab, "content", "192.0.2.66");
    await click(tab, "Save record", dialog);
    await see(tab, "192.0.2.66", "table");

    await click(tab, "Edit A cache-add.example.test");
    await fill(tab, "content", "refused.example.test");
    await fill(tab, "name", "refused.example.test");
    await click(tab, "Save record", dialog);
    await see(tab, "denied access", `${dialog} [role="alert"]`);
    await click(tab, "Cancel", dialog);
    await see(tab, "192.0.2.66", "table");

    await click(tab, "Edit A cache-add.example.test");
    await fill(tab, "content", "192.0.2.77");
    await click(tab, "Save record", dialog);
    await see(tab, "192.0.2.77", "table");

    await setRowSelected(tab, `Select A ${original.name}`, true, 0);
    await click(tab, "Edit 1 record");
    await click(tab, "Proxy status", dialog);
    await click(tab, "Save changes", dialog);
    await see(tab, "Updated 1 DNS record.");

    await setRowSelected(tab, "Select A cache-add.example.test", true);
    await click(tab, "Delete 1 record");
    await fill(tab, "confirmation", "DELETE");
    await click(tab, "Delete 1 record", alertdialog);
    await see(tab, "Deleted 1 DNS record.");

    await click(tab, `Delete TXT ${r5.name}`);
    await click(tab, "Delete record", alertdialog);
    await eventually("r5 deleted", () => evaluate(tab.id, '!document.querySelector("table").textContent.includes("manual-refresh")'));

    // Return within remaining 60s shows confirmed changes with 0 requests.
    await click(tab, "Back to domains");
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, proxiedCname.name, "table");
    assert.equal(countZoneAReads(since).length, 0);
    assert.equal(await evaluate(tab.id, 'document.querySelector("table").textContent.includes("manual-refresh")'), false);
    assert.equal(await evaluate(tab.id, 'document.querySelector("tbody tr:first-child").textContent.includes("Proxied")'), true);

    // Advance past 60s from original read (only 41s since writes): cache MUST expire.
    await click(tab, "Back to domains");
    await advanceClock(tab, 41_000);
    zoneRecords.get(zoneA.id).push({ ...r5, content: '"after-write-expiry"' });
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, "after-write-expiry", "table");
    assert(countZoneAReads(since).length >= 2);

    // Confirmed Zone file import populates cache from full reread.
    await click(tab, "Import and Export");
    await click(tab, "Import DNS records", '[role="menu"]');
    await selectZoneFile(tab, importZoneFile, "cache.zone");
    await click(tab, "Import records", dialog);
    await see(tab, "imported.zone-a", "table");
    await click(tab, "Back to domains");
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, "imported.zone-a", "table");
    assert.equal(countZoneAReads(since).length, 0);

    // Unconfirmed single write, batch, and import force fresh read on return.
    await click(tab, "Edit A www.example.test", undefined, 0);
    await fill(tab, "content", "192.0.2.155");
    recordWriteOverride = () => {
      recordWriteOverride = undefined;
      return { networkError: true };
    };
    await click(tab, "Save record", dialog);
    await see(tab, "Could not reach Cloudflare", `${dialog} [role="alert"]`);
    await click(tab, "Cancel", dialog);
    await click(tab, "Back to domains");
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, proxiedCname.name, "table");
    assert(countZoneAReads(since).length >= 2);

    batchFailure = { networkError: true, applyBeforeDrop: true };
    await setRowSelected(tab, `Select A ${original.name}`, true, 0);
    await click(tab, "Edit 1 record");
    await click(tab, "Proxy status", dialog);
    await click(tab, "Save changes", dialog);
    await see(tab, "Reload DNS records before retrying", `${dialog} [role="alert"]`);
    await click(tab, "Cancel", dialog);
    await click(tab, "Back to domains");
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, proxiedCname.name, "table");
    assert(countZoneAReads(since).length >= 2);

    // Unconfirmed import discards cache entry.
    await click(tab, "Import and Export");
    await click(tab, "Import DNS records", '[role="menu"]');
    await selectZoneFile(tab, importZoneFile, "unconfirmed.zone");
    importFailure = { networkError: true };
    await click(tab, "Import records", dialog);
    await see(tab, "Reload DNS records before retrying", `${dialog} [role="alert"]`);
    await click(tab, "Cancel", dialog);
    await click(tab, "Back to domains");
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, proxiedCname.name, "table");
    assert(countZoneAReads(since).length >= 2);

    // Older in-flight Refresh domain (returning stale snapshot) must not undo newer confirmed write.
    const heldRefresh = Promise.withResolvers();
    let holdTriggered = false;
    recordReadHandler = async ({ page, records }) => {
      if (page === 1 && !holdTriggered) {
        holdTriggered = true;
        const snapshot = records.map((record) => ({ ...record }));
        await heldRefresh.promise;
        return { result: snapshot.slice(0, 2), total: Math.ceil(snapshot.length / 2) };
      }
    };
    await click(tab, "Refresh domain", setup);
    await eventually("in-flight refresh started", () => holdTriggered);
    await click(tab, "Edit A www.example.test", undefined, 0);
    await fill(tab, "content", "192.0.2.199");
    await click(tab, "Save record", dialog);
    await see(tab, "192.0.2.199", "table");
    recordReadHandler = undefined;
    heldRefresh.resolve();
    await eventually("refresh finished", () => evaluate(tab.id, `!document.querySelector('${setup} button:disabled')`));
    await see(tab, "192.0.2.199", "table");
    await click(tab, "Back to domains");
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, "192.0.2.199", "table");
    assert.equal(countZoneAReads(since).length, 0);

    // Separate Connections keep distinct entries with distinct Connection records.
    await click(tab, "Back to domains");
    recordReadHandler = ({ token, page, records }) => {
      if (token === firstToken) {
        const distinct = records.map((r, i) => i === 0 ? { ...r, content: "192.0.2.211" } : r);
        return { result: distinct.slice((page - 1) * 2, page * 2), total: Math.ceil(distinct.length / 2) };
      }
    };
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, firstEmail);
    await see(tab, "192.0.2.211", "table");
    assert(countZoneAReads(since, firstToken).length >= 2);
    recordReadHandler = undefined;
    await click(tab, "Back to domains");
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, firstEmail);
    await see(tab, "192.0.2.211", "table");
    assert.equal(countZoneAReads(since, firstToken).length, 0);

    // New tab starts cold while tab1 stays warm.
    const tab2 = await openDashboard(url);
    await see(tab2, "Domains", "h1");
    since = requests.length;
    await openZoneWithConnection(tab2, zoneA.name, secondEmail);
    await see(tab2, "192.0.2.199", "table");
    assert(countZoneAReads(since).length >= 2);
    await send("Target.closeTarget", { targetId: tab2.targetId });

    // Reloaded tab starts cold.
    since = requests.length;
    const beforeReload = await evaluate(tab.id, "performance.timeOrigin");
    await send("Page.reload", {}, tab.id);
    await eventually("tab reloaded", () => evaluate(tab.id, `performance.timeOrigin !== ${beforeReload}`));
    await see(tab, "192.0.2.199", "table");
    assert(countZoneAReads(since, firstToken).length >= 2);

    // Lock / unlock starts cold.
    await click(tab, "Lock vault");
    await see(tab, "Unlock your vault", "h1");
    await fill(tab, "password", password);
    await click(tab, "Unlock vault");
    await see(tab, "Domains", "h1");
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, "192.0.2.199", "table");
    assert(countZoneAReads(since).length >= 2);

    // Replacing a Connection's token discards its cached entries and fetches fresh with the new token.
    await click(tab, "Connections");
    const replaceIdx = await evaluate(tab.id, `[...document.querySelectorAll('li:has(p)')].findIndex(li => li.textContent.includes(${JSON.stringify(secondEmail)}))`);
    await click(tab, "Replace token", "li:has(p)", replaceIdx);
    await connect(tab, secondEmail, replacementToken, { replace: true, account: true });
    await see(tab, "1 domain", "main ul");
    await click(tab, "Domains");
    since = requests.length;
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, "192.0.2.199", "table");
    assert(countZoneAReads(since, replacementToken).length >= 2);

    // Restore secondToken so subsequent tests continue using it.
    await click(tab, "Connections");
    const restoreIdx = await evaluate(tab.id, `[...document.querySelectorAll('li:has(p)')].findIndex(li => li.textContent.includes(${JSON.stringify(secondEmail)}))`);
    await click(tab, "Replace token", "li:has(p)", restoreIdx);
    await connect(tab, secondEmail, secondToken, { replace: true, account: true });
    await see(tab, "1 domain", "main ul");
    await click(tab, "Domains");
  } finally {
    recordReadHandler = undefined;
    zoneDetailResponse = undefined;
    await restoreClock(tab);
  }
  console.log("DNS record cache reuses multipage lists for 60s, tracks confirmed mutations without extending TTL, blocks stale reads, and isolates Connections/tabs/reloads/Vault");
}

async function exerciseCrossViewInvalidation(tab1, url) {
  const setup = '[aria-label="Domain setup"]';
  const dialog = '[role="dialog"]';
  const countReads = countZoneReads;

  zoneRecords.set(zoneA.id, [{ ...original }, { ...similar }, { ...proxiedCname }, { ...caa }]);
  zoneRecords.set(zoneB.id, [{ ...original, id: "bureau-a", content: "198.51.100.1" }]);
  const tab2 = await openDashboard(url);
  await see(tab2, "Domains", "h1");

  try {
    // Warm caches across both tabs, both Connections to zoneA, and unrelated zoneB.
    await openZoneWithConnection(tab1, zoneA.name, firstEmail);
    await see(tab1, "CAA", "table");
    await click(tab1, "Back to domains");
    await click(tab1, zoneB.name, undefined, 1);
    await see(tab1, "198.51.100.1", "table");
    await click(tab1, "Back to domains");
    await openZoneWithConnection(tab1, zoneA.name, secondEmail);
    await see(tab1, "CAA", "table");

    await click(tab2, zoneB.name, undefined, 1);
    await see(tab2, "198.51.100.1", "table");
    await click(tab2, "Back to domains");
    await openZoneWithConnection(tab2, zoneA.name, secondEmail);
    await see(tab2, "CAA", "table");

    // Set up search, selection, and open edit draft in tab2.
    await fill(tab2, "recordSearch", "192.0.2");
    await setRowSelected(tab2, `Select A ${original.name}`, true, 0);
    await click(tab2, "Edit A www.example.test", undefined, 0);
    await fill(tab2, "content", "192.0.2.250");

    // 1. Single-record confirmed write in tab1 invalidates other views without background fetch or losing tab2 draft.
    const beforeSingle = requests.length;
    await click(tab1, "Edit A www.example.test", undefined, 1);
    await fill(tab1, "content", "192.0.2.88");
    await click(tab1, "Save record", dialog);
    await see(tab1, "192.0.2.88", "table");
    await delay(50);
    assert.equal(countReads(beforeSingle, zoneA).length, 0, "Cross-tab invalidation must trigger no background DNS fetch");
    assert.equal(await evaluate(tab2.id, 'document.querySelector(\'[role="dialog"] input[name="content"]\')?.value'), "192.0.2.250");
    assert.equal(await evaluate(tab2.id, 'document.querySelector(\'input[name="recordSearch"]\')?.value'), "192.0.2");
    assert.equal(await evaluate(tab2.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 1);
    await see(tab2, "192.0.2.2", "table");

    // Originating view in tab1 stays cached on return; other Connection firstEmail in tab1 misses; zoneB stays cached.
    await click(tab1, "Back to domains");
    let since = requests.length;
    await openZoneWithConnection(tab1, zoneA.name, secondEmail);
    await see(tab1, "192.0.2.88", "table");
    assert.equal(countReads(since, zoneA, secondToken).length, 0);
    await click(tab1, "Back to domains");

    since = requests.length;
    await click(tab1, zoneB.name, undefined, 1);
    await see(tab1, "198.51.100.1", "table");
    assert.equal(countReads(since, zoneB, firstToken).length, 0);
    await click(tab1, "Back to domains");

    since = requests.length;
    await openZoneWithConnection(tab1, zoneA.name, firstEmail);
    await see(tab1, "192.0.2.88", "table");
    assert.deepEqual(countReads(since, zoneA, firstToken).map(({ page }) => page), [1, 2]);
    await click(tab1, "Back to domains");

    // In tab2, cancel draft, verify zoneB cache hit, then reopen zoneA -> misses and reads fresh via secondToken.
    await click(tab2, "Cancel", dialog);
    await click(tab2, "Back to domains");
    since = requests.length;
    await click(tab2, zoneB.name, undefined, 1);
    await see(tab2, "198.51.100.1", "table");
    assert.equal(countReads(since, zoneB, firstToken).length, 0);
    await click(tab2, "Back to domains");

    since = requests.length;
    await openZoneWithConnection(tab2, zoneA.name, secondEmail);
    await see(tab2, "192.0.2.88", "table");
    assert.deepEqual(countReads(since, zoneA, secondToken).map(({ page }) => page), [1, 2]);

    // 2. Bulk DNS action in tab1 -> Refresh domain in tab2 preserves query/selection and fetches updated state.
    await openZoneWithConnection(tab1, zoneA.name, secondEmail);
    await see(tab1, "192.0.2.88", "table");
    await fill(tab2, "recordSearch", "192.0.2.1");
    await setRowSelected(tab2, `Select A ${original.name}`, true);

    await setRowSelected(tab1, `Select A ${original.name}`, true, 0);
    await click(tab1, "Edit 1 record");
    await click(tab1, "Proxy status", dialog);
    const beforeBulk = requests.length;
    await click(tab1, "Save changes", dialog);
    await see(tab1, "Updated 1 DNS record.");
    await delay(50);
    assert.equal(countReads(beforeBulk, zoneA).length, 0);
    assert.equal(await evaluate(tab2.id, 'document.querySelector(\'input[name="recordSearch"]\')?.value'), "192.0.2.1");
    assert.equal(await evaluate(tab2.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 1);

    since = requests.length;
    await click(tab2, "Refresh domain", setup);
    await see(tab2, "Proxied", "table");
    assert.deepEqual(countReads(since, zoneA, secondToken).map(({ page }) => page), [1, 2]);

    // 3. Zone file import in tab1 invalidates tab2 and firstEmail without background fetch.
    await send("Target.activateTarget", { targetId: tab1.targetId });
    await click(tab1, "Back to domains");
    await openZoneWithConnection(tab1, zoneA.name, firstEmail);
    await see(tab1, "CAA", "table");
    await click(tab1, "Back to domains");
    await openZoneWithConnection(tab1, zoneA.name, secondEmail);
    await see(tab1, "CAA", "table");

    await click(tab1, "Import and Export");
    await click(tab1, "Import DNS records", '[role="menu"]');
    await selectZoneFile(tab1, importZoneFile, "cross.zone");
    await click(tab1, "Import records", dialog);
    await see(tab1, "imported.zone-a", "table");
    await delay(50);
    assert.equal(await evaluate(tab2.id, 'document.querySelector("table").textContent.includes("imported.zone-a")'), false);

    await click(tab1, "Back to domains");
    since = requests.length;
    await openZoneWithConnection(tab1, zoneA.name, firstEmail);
    await see(tab1, "imported.zone-a", "table");
    assert(countReads(since, zoneA, firstToken).length >= 2);
    await click(tab1, "Back to domains");
    await openZoneWithConnection(tab1, zoneA.name, secondEmail);
    await see(tab1, "imported.zone-a", "table");

    await send("Target.activateTarget", { targetId: tab2.targetId });
    await click(tab2, "Back to domains");
    since = requests.length;
    await openZoneWithConnection(tab2, zoneA.name, secondEmail);
    await see(tab2, "imported.zone-a", "table");
    assert(countReads(since, zoneA, secondToken).length >= 2);

    // 4. Delayed in-flight read begun in tab2 BEFORE tab1 write must not cache stale records.
    const heldRead = Promise.withResolvers();
    let heldStarted = false;
    recordReadHandler = async ({ token, page, records }) => {
      if (token === secondToken && page === 1 && !heldStarted) {
        heldStarted = true;
        const snapshot = records.map((record) => ({ ...record }));
        await heldRead.promise;
        return { result: snapshot.slice(0, 2), total: Math.ceil(snapshot.length / 2) };
      }
    };
    await click(tab2, "Refresh domain", setup);
    await eventually("tab2 in-flight read reached API", () => heldStarted);

    await send("Target.activateTarget", { targetId: tab1.targetId });
    await click(tab1, "Edit A www.example.test", undefined, 0);
    await fill(tab1, "content", "192.0.2.123");
    await click(tab1, "Save record", dialog);
    await see(tab1, "192.0.2.123", "table");
    await delay(50);

    recordReadHandler = undefined;
    heldRead.resolve();
    await send("Target.activateTarget", { targetId: tab2.targetId });
    await eventually("tab2 delayed refresh finished", () => evaluate(tab2.id, `!document.querySelector('${setup} button:disabled')`));
    await click(tab2, "Back to domains");
    since = requests.length;
    await openZoneWithConnection(tab2, zoneA.name, secondEmail);
    await see(tab2, "192.0.2.123", "table");
    assert(countReads(since, zoneA, secondToken).length >= 2);
  } finally {
    recordReadHandler = undefined;
    await send("Target.closeTarget", { targetId: tab2.targetId }).catch(() => {});
  }
  console.log("Cross-view invalidation notifies other tabs and Connections without background reads, preserves drafts, and rejects pre-write delayed responses");
}

async function emulateMedia(tab, { appearance = "light", reducedMotion = false } = {}) {
  const motion = reducedMotion ? "reduce" : "no-preference";
  await send("Emulation.setEmulatedMedia", {
    features: [
      { name: "prefers-color-scheme", value: appearance },
      { name: "prefers-reduced-motion", value: motion },
    ],
  }, tab.id);
  await eventually(`media ${appearance} / ${motion}`, () => evaluate(tab.id,
    `matchMedia(${JSON.stringify(`(prefers-color-scheme: ${appearance})`)}).matches &&
     matchMedia(${JSON.stringify(`(prefers-reduced-motion: ${motion})`)}).matches`));
}

async function sampleMotion(tab, readExpression, action, durationMs = 260) {
  await evaluate(tab.id, `(() => {
    const read = () => (${readExpression});
    const frames = [{ t: 0, value: read() }];
    let stopped = false;
    window.__stopMotionSample = () => {
      stopped = true;
      frames.push({ t: performance.now() - start, value: read() });
      return frames;
    };
    const start = performance.now();
    function tick() {
      if (stopped) return;
      const elapsed = performance.now() - start;
      frames.push({ t: elapsed, value: read() });
      if (elapsed < ${durationMs}) requestAnimationFrame(tick);
      else window.__motionSampleDone = true;
    }
    window.__motionSampleDone = false;
    requestAnimationFrame(tick);
  })()`);
  await action();
  await delay(durationMs + 40);
  return evaluate(tab.id, "window.__stopMotionSample()");
}

async function exerciseAccessibleMotion(output, url) {
  const userDataDir = resolve(profile, "accessible-motion-profile");
  await restartWithExtension(output, url, userDataDir);
  const tab = await openDashboard(url);

  async function expectFocusImmediate(targetTab) {
    const style = await evaluate(targetTab.id, `(() => {
      const el = document.activeElement;
      if (!el) return null;
      const s = getComputedStyle(el);
      return {
        visible: el.matches(":focus-visible"),
        style: s.outlineStyle,
        width: s.outlineWidth,
        color: s.outlineColor,
        transition: s.transitionProperty,
      };
    })()`);
    assert(style?.visible, `Expected activeElement :focus-visible: ${JSON.stringify(style)}`);
    assert.equal(style.style, "solid");
    assert.equal(style.width, "2px");
    assert(!style.transition.includes("outline"), `Outline must not transition: ${style.transition}`);
    return style;
  }

  async function hoverAndSample(targetTab, point, readExpression, reducedMotion, baseValue) {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 }, targetTab.id);
    if (baseValue !== undefined) {
      await eventually("hover state settled at rest", () =>
        evaluate(targetTab.id, `(${readExpression}) === ${JSON.stringify(baseValue)}`));
    }
    return sampleMotion(
      targetTab,
      readExpression,
      () => send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point }, targetTab.id),
      reducedMotion ? 80 : 220,
    );
  }

  function distinctSerialized(samples) {
    const seen = [];
    for (const { value } of samples) {
      const key = JSON.stringify(value);
      if (!seen.includes(key)) seen.push(key);
    }
    return seen;
  }

  async function activateTab(targetTab) {
    await send("Target.activateTarget", { targetId: targetTab.targetId });
    await eventually("tab active", () => evaluate(targetTab.id, "document.hasFocus() && !document.hidden"));
    await evaluate(targetTab.id, "document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))");
  }

  try {
    // 1. Vault hover colors + immediate keyboard focus (#86) across Light/Dark & reduced motion
    for (const reducedMotion of [false, true]) {
      for (const appearance of ["light", "dark"]) {
        await emulateMedia(tab, { appearance, reducedMotion });
        await expectAppearance(tab, appearance);
        await activateTab(tab);
        await evaluate(tab.id, `document.querySelector('input[name="confirmation"]').focus()`);
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 }, tab.id);
        const vaultBtnPoint = await evaluate(tab.id, `(() => {
          const b = document.querySelector('main button[type="submit"]');
          b.scrollIntoView({ block: "center" });
          const r = b.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        })()`);
        const vaultHover = await hoverAndSample(tab, vaultBtnPoint,
          `getComputedStyle(document.querySelector('main button[type="submit"]')).backgroundColor`, reducedMotion, "rgb(255, 94, 30)");
        if (reducedMotion) {
          assert.equal(vaultHover.at(-1).value, "rgb(255, 112, 55)");
          assert(distinctSerialized(vaultHover).length <= 2);
        } else {
          assert(distinctSerialized(vaultHover).length >= 3, `Expected Vault CTA hover frames: ${JSON.stringify(vaultHover)}`);
        }
        await pressKey(tab.id, "Tab", 9);
        await expectFocusImmediate(tab);
      }
    }

    await emulateMedia(tab, { appearance: "light", reducedMotion: false });
    await send("Target.activateTarget", { targetId: tab.targetId });
    await see(tab, "Set up your vault", "h1");
    await fill(tab, "password", password);
    await fill(tab, "confirmation", password);
    await click(tab, "Create vault");
    await connect(tab, bureauEmail, bureauToken, { account: true });
    await connect(tab, secondEmail, secondToken, { account: true });
    await see(tab, bureauEmail, "table");

    // Create a Full setup Pending zone so Cloudflare nameserver Copy buttons are present (#87, #89)
    await click(tab, "Add domain");
    await selectOption(tab, "connection", bureauEmail);
    await fill(tab, "domain", "motion.test");
    await click(tab, "Create zone", '[role="dialog"]');
    const motionZoneId = "zone-motion.test";
    await see(tab, "motion.test", "main");
    await see(tab, "Pending", '[aria-label="Domain setup"]');
    zoneRecords.set(zoneA.id, [{ ...original }, { ...similar }, { ...proxiedCname }, { ...unproxiableA }]);
    zoneRecords.set(motionZoneId, [{ ...original, id: "motion-a" }]);
    await click(tab, "Refresh domain", '[aria-label="Domain setup"]');
    await see(tab, "192.0.2.1", "table");
    await click(tab, "Back to domains");
    await see(tab, "motion.test", "table");

    // 2. Dashboard hover, navigation fade (#88), dialogs/menus/notices/AXTree (#89), Proxy switch & Domain setup (#87)
    for (const reducedMotion of [false, true]) {
      for (const appearance of ["light", "dark"]) {
        await emulateMedia(tab, { appearance, reducedMotion });
        await expectAppearance(tab, appearance);
        await send("Target.activateTarget", { targetId: tab.targetId });

        // Sidebar hover + immediate focus (#86)
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 }, tab.id);
        const navPoint = await evaluate(tab.id, `(() => {
          const link = document.querySelector('nav a[href*="connections"]');
          const r = link.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        })()`);
        const navHover = await hoverAndSample(tab, navPoint,
          `getComputedStyle(document.querySelector('nav a[href*="connections"]')).backgroundColor`, reducedMotion, "rgba(0, 0, 0, 0)");
        const expectedAccent = appearance === "dark" ? "rgb(38, 38, 38)" : "rgb(244, 244, 244)";
        assert.equal(navHover.at(-1).value, expectedAccent);
        if (!reducedMotion) {
          assert(distinctSerialized(navHover).length >= 3, `Sidebar nav hover should ease: ${JSON.stringify(navHover)}`);
        } else {
          assert(distinctSerialized(navHover).length <= 2);
        }
        await evaluate(tab.id, `document.querySelector('nav a').focus()`);
        await pressKey(tab.id, "Tab", 9);
        const navFocus = await expectFocusImmediate(tab);
        assert.equal(navFocus.color, appearance === "dark" ? "rgb(240, 227, 222)" : "rgb(24, 24, 24)");

        // Theme menu fade in/out, Escape focus return & rapid close/reopen (#89)
        const themeBtn = 'header button[aria-label="Theme"]';
        await evaluate(tab.id, `document.querySelector(${JSON.stringify(themeBtn)}).focus()`);
        const menuIn = await sampleMotion(
          tab,
          `(() => { const p = document.querySelector('[role="menu"]'); return p ? parseFloat(getComputedStyle(p).opacity) : null; })()`,
          () => pressKey(tab.id, "Enter", 13),
          reducedMotion ? 80 : 200,
        );
        await expectThemeMenu(tab, "System");
        assert.equal(menuIn.at(-1).value, 1);
        if (!reducedMotion) {
          assert(menuIn.some(({ value }) => value !== null && value < 1), `Menu should fade in: ${JSON.stringify(menuIn)}`);
        }
        // Theme menu item hover (#86)
        const itemPoint = await evaluate(tab.id, `(() => {
          const item = document.querySelectorAll('[role="menu"] [role="menuitemradio"]')[1];
          const r = item.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        })()`);
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...itemPoint }, tab.id);
        await eventually("menu item highlighted", () => evaluate(tab.id,
          `getComputedStyle(document.querySelectorAll('[role="menu"] [role="menuitemradio"]')[1]).backgroundColor === ${JSON.stringify(expectedAccent)}`));

        const menuOut = await sampleMotion(
          tab,
          `(() => { const p = document.querySelector('[role="menu"]'); return p ? parseFloat(getComputedStyle(p).opacity) : null; })()`,
          () => pressKey(tab.id, "Escape", 27),
          reducedMotion ? 80 : 200,
        );
        await expectThemeMenuClosed(tab);
        assert.equal(menuOut.at(-1).value, null);
        assert(await evaluate(tab.id, `document.activeElement === document.querySelector(${JSON.stringify(themeBtn)})`));
        if (!reducedMotion) {
          assert(menuOut.some(({ value }) => value !== null && value > 0 && value < 1), `Menu should fade out: ${JSON.stringify(menuOut)}`);
        }
        // Quick open/close/reopen settles on open
        await pressKey(tab.id, "Enter", 13);
        await eventually("Keyboard focus entered the Theme menu", () =>
          evaluate(tab.id, `Boolean(document.activeElement.closest('[role="menu"]'))`));
        await pressKey(tab.id, "Escape", 27);
        await eventually("Keyboard focus returned to the Theme trigger", () =>
          evaluate(tab.id, `document.activeElement.matches(${JSON.stringify(themeBtn)})`));
        await pressKey(tab.id, "Enter", 13);
        await expectThemeMenu(tab, "System");
        await pressKey(tab.id, "Escape", 27);
        await expectThemeMenuClosed(tab);

        // Destination navigation fade (#88): keep header/aside steady
        await evaluate(tab.id, `(() => {
          window.__steadyHeader = document.querySelector('header');
          window.__steadySidebar = document.querySelector('aside');
        })()`);
        const navEnter = await sampleMotion(
          tab,
          `(() => { const p = document.querySelector('.toolkit-page-enter'); return p ? parseFloat(getComputedStyle(p).opacity) : null; })()`,
          () => click(tab, "Settings"),
          reducedMotion ? 80 : 220,
        );
        await see(tab, "Settings", "h1");
        assert.equal(navEnter.at(-1).value, 1);
        assert(await evaluate(tab.id, `window.__steadyHeader === document.querySelector('header') && window.__steadySidebar === document.querySelector('aside')`));
        if (!reducedMotion) {
          assert(navEnter.some(({ value }) => value !== null && value < 1), `Settings destination should fade in: ${JSON.stringify(navEnter)}`);
        } else {
          assert(navEnter.every(({ value }) => value === null || value === 1));
        }
        // Rapid navigation settles on Domains
        await click(tab, "Connections");
        await delay(20);
        await click(tab, "Domains");
        await see(tab, "Domains", "h1");

        // Open Pending domain -> DNS Records fade-in (#88)
        const recordsEnter = await sampleMotion(
          tab,
          `(() => { const p = document.querySelector('.toolkit-page-enter'); return p ? parseFloat(getComputedStyle(p).opacity) : null; })()`,
          () => click(tab, "motion.test"),
          reducedMotion ? 80 : 220,
        );
        await see(tab, "192.0.2.1", "table");
        if (!reducedMotion) {
          assert(recordsEnter.some(({ value }) => value !== null && value < 1), `DNS Records should fade in: ${JSON.stringify(recordsEnter)}`);
        }

        // Domain setup card height + synced chevron rotation (#87)
        const setup = '[aria-label="Domain setup"]';
        const disclosure = `${setup} button[aria-expanded]`;
        const chevron = `${disclosure} > span:first-child`;
        const panelSel = `${setup} a`;
        await see(tab, "Pending", setup);
        const panelId = await evaluate(tab.id, `document.querySelector(${JSON.stringify(disclosure)}).getAttribute('aria-controls')`);
        const collapseSamples = await sampleMotion(
          tab,
          `(() => {
            const p = document.getElementById(${JSON.stringify(panelId)});
            const c = document.querySelector(${JSON.stringify(chevron)});
            return { h: p ? Math.round(p.getBoundingClientRect().height * 10) / 10 : 0, tf: c ? getComputedStyle(c).rotate : null };
          })()`,
          () => click(tab, "Domain status Pending", setup),
          reducedMotion ? 80 : 260,
        );
        await eventually("panel collapsed", () => evaluate(tab.id, `Boolean(document.querySelector('${panelSel}')?.checkVisibility()) === false`));
        if (!reducedMotion) {
          const heights = distinctSerialized(collapseSamples.map((s) => ({ ...s, value: s.value.h })));
          const tfs = distinctSerialized(collapseSamples.map((s) => ({ ...s, value: s.value.tf })));
          assert(heights.length >= 3, `Panel height should animate on collapse: ${JSON.stringify(heights)}`);
          assert(tfs.length >= 3, `Chevron rotation should animate in sync: ${JSON.stringify(tfs)}`);
        } else {
          assert(distinctSerialized(collapseSamples.map((s) => ({ ...s, value: s.value.h }))).length <= 2);
        }
        // Quick repeated toggle settles on open
        await click(tab, "Domain status Pending", setup);
        await delay(30);
        await click(tab, "Domain status Pending", setup);
        await delay(30);
        await click(tab, "Domain status Pending", setup);
        await eventually("quick setup toggle settles expanded", () => evaluate(tab.id,
          `document.querySelector(${JSON.stringify(disclosure)}).getAttribute("aria-expanded") === "true" && Boolean(document.querySelector('${panelSel}')?.checkVisibility())`));

        // Search, checkbox selection, and Refresh domain update in place without replaying page transition (#88)
        await evaluate(tab.id, `(() => {
          window.__pageNode = document.querySelector('.toolkit-page-enter');
          window.__pageAnimCount = 0;
          window.__pageNode.addEventListener('animationstart', () => { window.__pageAnimCount++; });
        })()`);
        await fill(tab, "recordSearch", "192.0.2");
        await setRowSelected(tab, `Select A ${original.name}`, true);
        await click(tab, "Refresh domain", setup);
        await see(tab, "192.0.2.1", "table");
        assert(await evaluate(tab.id, `window.__pageNode === document.querySelector('.toolkit-page-enter') && window.__pageAnimCount === 0`),
          "Search, selection, and refresh must not replay page entrance");
        await click(tab, "Clear search");

        // Dialog fade in/out, focus containment, focus return & rapid toggle (#89) + ProxySwitch (#87)
        const addBtnExpr = `${buttons("Add record")}[0]`;
        await evaluate(tab.id, `${addBtnExpr}.focus()`);
        const dlgIn = await sampleMotion(
          tab,
          `(() => { const d = document.querySelector('[role="dialog"]'); return d ? parseFloat(getComputedStyle(d).opacity) : null; })()`,
          () => pressKey(tab.id, "Enter", 13),
          reducedMotion ? 80 : 200,
        );
        await see(tab, "Add DNS record", '[role="dialog"]');
        if (!reducedMotion) {
          assert(dlgIn.some(({ value }) => value !== null && value < 1), `Dialog should fade in: ${JSON.stringify(dlgIn)}`);
        }
        assert.equal(dlgIn.at(-1).value, 1);

        // Focus containment check (#89)
        for (let i = 0; i < 6; i++) {
          await pressKey(tab.id, "Tab", 9);
          assert(await evaluate(tab.id, `document.querySelector('[role="dialog"]').contains(document.activeElement)`));
        }

        // ProxySwitch slide + cloud color + immediate label/aria-checked (#87)
        const proxySwitch = '[role="dialog"] [role="switch"][aria-label="Proxy status"]';
        const expectedOffCloud = appearance === "dark" ? "rgb(161, 161, 161)" : "rgb(102, 102, 102)";
        const expectedOnCloud = appearance === "dark" ? "rgb(255, 112, 55)" : "rgb(190, 60, 4)";
        await evaluate(tab.id, `document.querySelector(${JSON.stringify(proxySwitch)}).focus()`);
        const switchSamples = await sampleMotion(
          tab,
          `(() => {
            const s = document.querySelector(${JSON.stringify(proxySwitch)});
            const t = s.querySelector('span > span');
            const c = s.querySelector('svg');
            return { x: Math.round(t.getBoundingClientRect().x * 10) / 10, fill: getComputedStyle(c.querySelector('path')).fill };
          })()`,
          async () => {
            await pressKey(tab.id, " ", 32);
            const imm = await evaluate(tab.id, `(() => {
              const s = document.querySelector(${JSON.stringify(proxySwitch)});
              return { checked: s.getAttribute('aria-checked'), text: s.textContent.trim() };
            })()`);
            assert.equal(imm.checked, "true");
            assert.equal(imm.text, "Proxied");
          },
          reducedMotion ? 80 : 220,
        );
        assert.equal(switchSamples.at(-1).value.fill, expectedOnCloud);
        assert(switchSamples.at(-1).value.x > switchSamples[0].value.x + 12, `Thumb must slide right: ${JSON.stringify(switchSamples)}`);
        if (!reducedMotion) {
          assert(distinctSerialized(switchSamples.map((s) => ({ ...s, value: s.value.x }))).length >= 3, `Thumb should slide over frames: ${JSON.stringify(switchSamples)}`);
          assert(distinctSerialized(switchSamples.map((s) => ({ ...s, value: s.value.fill }))).length >= 3, `Cloud should ease color: ${JSON.stringify(switchSamples)}`);
        } else {
          assert(distinctSerialized(switchSamples.map((s) => ({ ...s, value: s.value.x }))).length <= 2);
          assert(distinctSerialized(switchSamples.map((s) => ({ ...s, value: s.value.fill }))).length <= 2);
        }
        // Rapid switch toggles settle on last requested state (false)
        await click(tab, "Proxy status", '[role="dialog"]');
        await delay(25);
        await click(tab, "Proxy status", '[role="dialog"]');
        await delay(25);
        await click(tab, "Proxy status", '[role="dialog"]');
        await eventually("rapid switch settles off", () => evaluate(tab.id, `(() => {
          const s = document.querySelector(${JSON.stringify(proxySwitch)});
          return s.getAttribute('aria-checked') === 'false' && getComputedStyle(s.querySelector('svg path')).fill === ${JSON.stringify(expectedOffCloud)};
        })()`));

        // Inline error fades in & exposed immediately in AX tree (#89)
        await send("Accessibility.enable", {}, tab.id);
        await fill(tab, "name", "refused.example.test");
        await fill(tab, "content", "192.0.2.50");
        await click(tab, "Save record", '[role="dialog"]');
        await see(tab, "denied access", '[role="dialog"] [role="alert"]');
        const axTree = await send("Accessibility.getFullAXTree", {}, tab.id);
        const axById = new Map(axTree.nodes.map((node) => [node.nodeId, node]));
        const alertNodes = axTree.nodes.filter((node) => !node.ignored && node.role?.value === "alert");
        assert(alertNodes.some((alertNode) => (alertNode.childIds ?? []).some((id) =>
          axById.get(id)?.name?.value?.includes("denied access") || alertNode.name?.value?.includes("denied access"))),
          "Error alert must be immediately exposed in Accessibility tree");

        // Escape dismisses dialog with fade-out & returns focus to Add record (#89)
        const dlgOut = await sampleMotion(
          tab,
          `(() => { const d = document.querySelector('[role="dialog"]'); return d ? parseFloat(getComputedStyle(d).opacity) : null; })()`,
          () => pressKey(tab.id, "Escape", 27),
          reducedMotion ? 80 : 200,
        );
        assert.equal(dlgOut.at(-1).value, null);
        assert(await evaluate(tab.id, `document.activeElement === ${addBtnExpr}`));
        if (!reducedMotion) {
          assert(dlgOut.some(({ value }) => value !== null && value > 0 && value < 1), `Dialog should fade out: ${JSON.stringify(dlgOut)}`);
        }

        // Import DNS records ProxySwitch slide, cloud color, and focus indicator (#107)
        await click(tab, "Import and Export");
        await see(tab, "Import DNS records", '[role="menu"]');
        await click(tab, "Import DNS records", '[role="menu"]');
        await see(tab, "Import DNS records", '[role="dialog"]');
        const importSwitch = '[role="dialog"] button[role="switch"]';
        await eventually("import switch rendered", () => evaluate(tab.id,
          `document.querySelector(${JSON.stringify(importSwitch)})?.getAttribute("aria-checked") === "true"`));
        await evaluate(tab.id, `document.querySelector(${JSON.stringify(importSwitch)}).focus()`);
        await pressKey(tab.id, "Tab", 9);
        await pressKey(tab.id, "Tab", 9, 8);
        await expectFocusImmediate(tab);
        const importSamples = await sampleMotion(
          tab,
          `(() => {
            const s = document.querySelector(${JSON.stringify(importSwitch)});
            const t = s.querySelector('span > span');
            const c = s.querySelector('svg');
            return { x: Math.round(t.getBoundingClientRect().x * 10) / 10, fill: getComputedStyle(c.querySelector('path')).fill };
          })()`,
          async () => {
            await pressKey(tab.id, " ", 32);
            const imm = await evaluate(tab.id, `(() => {
              const s = document.querySelector(${JSON.stringify(importSwitch)});
              return { checked: s.getAttribute('aria-checked'), text: s.textContent.trim() };
            })()`);
            assert.equal(imm.checked, "false");
            assert.equal(imm.text, "DNS only");
          },
          reducedMotion ? 80 : 220,
        );
        assert.equal(importSamples.at(-1).value.fill, expectedOffCloud);
        assert(importSamples.at(-1).value.x < importSamples[0].value.x - 12, `Thumb must slide left: ${JSON.stringify(importSamples)}`);
        if (!reducedMotion) {
          assert(distinctSerialized(importSamples.map((s) => ({ ...s, value: s.value.x }))).length >= 3);
          assert(distinctSerialized(importSamples.map((s) => ({ ...s, value: s.value.fill }))).length >= 3);
        } else {
          assert(distinctSerialized(importSamples.map((s) => ({ ...s, value: s.value.x }))).length <= 2);
          assert(distinctSerialized(importSamples.map((s) => ({ ...s, value: s.value.fill }))).length <= 2);
        }
        await pressKey(tab.id, "Escape", 27);
        await eventually("import dialog closed", () => evaluate(tab.id, '!document.querySelector("[role=dialog]")'));

        // Back to Domains for next cycle
        await click(tab, "Back to domains");
        await see(tab, "Domains", "h1");
      }
    }

    // 3. Bulk shared switch vs Mixed, Inline success notice & Nameserver Copy 2s timing (#87, #89)
    await emulateMedia(tab, { appearance: "light", reducedMotion: false });
    await send("Target.activateTarget", { targetId: tab.targetId });
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, proxiedCname.name, "table");

    // Uniform bulk proxy switch & Edit record switch (#87)
    await click(tab, `Edit A ${original.name}`, undefined, 0);
    await see(tab, "Edit DNS record", '[role="dialog"]');
    const editSwitch = await sampleMotion(
      tab,
      `(() => {
        const s = document.querySelector('[role="dialog"] [role="switch"][aria-label="Proxy status"]');
        return { x: Math.round(s.querySelector('span > span').getBoundingClientRect().x * 10) / 10, fill: getComputedStyle(s.querySelector('svg path')).fill };
      })()`,
      () => click(tab, "Proxy status", '[role="dialog"]'),
      220,
    );
    assert(distinctSerialized(editSwitch.map((s) => ({ ...s, value: s.value.x }))).length >= 3);
    assert(distinctSerialized(editSwitch.map((s) => ({ ...s, value: s.value.fill }))).length >= 3);
    await click(tab, "Cancel", '[role="dialog"]');
    await eventually("edit dialog closed", () => evaluate(tab.id, '!document.querySelector("[role=dialog]")'));

    await setRowSelected(tab, `Select A ${original.name}`, true, 0);
    await setRowSelected(tab, `Select A ${similar.name}`, true, 1);
    await click(tab, "Edit 2 records");
    const bulkSwitch = '[role="dialog"] [role="switch"][aria-label="Proxy status"]';
    await see(tab, "DNS only", bulkSwitch);
    const bulkSamples = await sampleMotion(
      tab,
      `(() => {
        const s = document.querySelector(${JSON.stringify(bulkSwitch)});
        return { x: Math.round(s.querySelector('span > span').getBoundingClientRect().x * 10) / 10, fill: getComputedStyle(s.querySelector('svg path')).fill };
      })()`,
      () => click(tab, "Proxy status", '[role="dialog"]'),
      220,
    );
    await see(tab, "Proxied", bulkSwitch);
    assert(distinctSerialized(bulkSamples.map((s) => ({ ...s, value: s.value.x }))).length >= 3);
    assert(distinctSerialized(bulkSamples.map((s) => ({ ...s, value: s.value.fill }))).length >= 3);
    await click(tab, "Cancel", '[role="dialog"]');
    await eventually("bulk edit closed", () => evaluate(tab.id, '!document.querySelector("[role=dialog]")'));

    // Mixed bulk proxy selection preserves explicit choice requirement
    await setRowSelected(tab, `Select CNAME ${proxiedCname.name}`, true);
    await click(tab, "Edit 3 records");
    await see(tab, "Mixed", '[role="dialog"]');
    assert.equal(await evaluate(tab.id, 'document.querySelector("[role=dialog] button[type=submit]").disabled'), true);
    await clickElement(tab, '[role="dialog"] input[type="radio"]', 0);
    await click(tab, "Save changes", '[role="dialog"]');
    await see(tab, "Updated 2 DNS records.");
    assert(await evaluate(tab.id, `document.querySelector('.toolkit-notice-enter[role="status"]')?.textContent.includes("Updated 2 DNS records.")`));

    // Nameserver Copy button shows Copied on same button for ~2s (#89)
    await click(tab, "Back to domains");
    await click(tab, "motion.test");
    await see(tab, nameservers[0], setupSelector());
    const origin = await evaluate(tab.id, "location.origin");
    await send("Browser.setPermission", { origin, permission: { name: "clipboard-read" }, setting: "granted" });
    await click(tab, `Copy ${nameservers[0]}`, '[aria-label="Domain setup"]');
    await see(tab, `Copied ${nameservers[0]}`, '[aria-label="Domain setup"] [role="status"]:not(button *)');
    await delay(1400);
    assert.equal(await evaluate(tab.id, `document.querySelector('[aria-label="Domain setup"] li button').textContent.trim()`), "Copied");
    await eventually("Copied returns to Copy after 2s", () =>
      evaluate(tab.id, `document.querySelector('[aria-label="Domain setup"] li button').textContent.trim() === "Copy"`));
    await send("Browser.resetPermissions");

    // Locking Vault removes protected content immediately (#88)
    await click(tab, "Lock vault");
    await see(tab, "Unlock your vault", "h1");
    assert.equal(await evaluate(tab.id, 'document.body.textContent.includes("motion.test") || Boolean(document.querySelector(".toolkit-page-enter"))'), false);

    console.log("Accessible motion verified across Vault and Dashboard in Light/Dark and reduced motion for hover/focus, ProxySwitch, DomainSetup, navigation/lock, and dialogs/menus/notices/copy");
  } finally {
    zoneRecords.set(zoneA.id, [original, similar, caa]);
    const idx = onboardedZones.findIndex(({ id }) => id === "zone-motion.test");
    if (idx >= 0) onboardedZones.splice(idx, 1);
    zoneRecords.delete("zone-motion.test");
    await send("Target.closeTarget", { targetId: tab.targetId }).catch(() => {});
  }

  function setupSelector() {
    return '[aria-label="Domain setup"]';
  }
}

async function exerciseDomainPause(output, url) {
  const previousRecords = zoneRecords.get(zoneA.id);
  zoneRecords.set(zoneA.id, [original, proxiedCname]);
  await restartWithExtension(output, url, resolve(profile, "domain-pause-profile"));
  const tab = await openDashboard(url);
  await fill(tab, "password", password);
  await fill(tab, "confirmation", password);
  await click(tab, "Create vault");
  await connect(tab, firstEmail, firstToken);
  await connect(tab, secondEmail, secondToken, { account: true });
  assert.deepEqual(await domainTableHeaders(tab), ["Domain", "Status", "Cloudflare account", "Management email"]);
  await openZoneWithConnection(tab, zoneA.name, secondEmail);
  const setup = '[aria-label="Domain setup"]';
  const dialog = '[role="alertdialog"]';
  const start = requests.length;
  await see(tab, "Active", setup);
  assert.equal(await evaluate(tab.id, `document.querySelector('${setup} button[aria-expanded]').ariaExpanded`), "false");
  await eventually("Domain actions trigger", () => evaluate(tab.id, `(() => {
    document.querySelector('button[aria-label="Domain actions"]')?.focus();
    return document.activeElement.ariaLabel === "Domain actions";
  })()`));
  await pressKey(tab.id, "ArrowDown", 40);
  await see(tab, "Pause Cloudflare", '[role="menu"]');
  await eventually("Pause Cloudflare menu item focused", () => evaluate(tab.id,
    'document.activeElement?.getAttribute("role") === "menuitem" && document.activeElement.textContent.includes("Pause Cloudflare")'));
  await pressKey(tab.id, "Enter", 13);
  await see(tab, zoneA.name, dialog);
  await see(tab, "origin directly", dialog);
  await see(tab, "proxy and WAF", dialog);
  await click(tab, "Cancel", dialog);
  await eventually("pause confirmation closed", () => evaluate(tab.id, '!document.querySelector("[role=alertdialog]")'));
  assert.deepEqual(requests.slice(start).filter(({ method }) => method !== "GET"), []);
  await click(tab, "Domain actions");
  await see(tab, "Pause Cloudflare", '[role="menu"]:not([data-starting-style])');
  await click(tab, "Pause Cloudflare", '[role="menu"]');
  await click(tab, "Pause Cloudflare", dialog);
  await see(tab, "Paused", setup);
  await see(tab, "Active", setup);
  await see(tab, "DNS only", "table");
  await see(tab, "Proxied", "table");
  await click(tab, "Back to domains");
  await see(tab, "Domains", "h1");
  assert.equal((await domainStatusRows(tab)).find((row) => row.name === zoneA.name && row.account === "Acme")?.status, "Active Paused");
  await openZoneWithConnection(tab, zoneA.name, firstEmail);
  await see(tab, "Paused", setup);
  await see(tab, "Proxied", "table");
  await click(tab, "Domain actions");
  await see(tab, "Resume Cloudflare", '[role="menu"]:not([data-starting-style])');
  await click(tab, "Resume Cloudflare", '[role="menu"]');
  await eventually("resumed zone", () => evaluate(tab.id, `!document.querySelector('${setup}').textContent.includes("Paused")`));
  assert.deepEqual(requests.slice(start).filter(({ method }) => method !== "GET").map(({ method, pathname, token, body }) =>
    [method, pathname, token, body]), [
    ["PATCH", "/client/v4/zones/zone-a", secondToken, { paused: true }],
    ["PATCH", "/client/v4/zones/zone-a", firstToken, { paused: false }],
  ]);
  console.log("Collapsed Domain actions confirm Pause and resume in one click through the selected connection");
  const choosePause = async () => {
    await click(tab, "Domain actions");
    await click(tab, "Pause Cloudflare", '[role="menu"]');
    await click(tab, "Pause Cloudflare", dialog);
  };
  pauseResponse = { status: 401 };
  await choosePause();
  await see(tab, "Check the token and its permissions.", setup);
  assert.equal(await evaluate(tab.id, `document.querySelector('${setup}').textContent.includes("Zone Write")`), false);
  pauseResponse = { status: 403 };
  await choosePause();
  await see(tab, "Zone Write", setup);
  await click(tab, "Back to domains");
  await openZoneWithConnection(tab, zoneA.name, secondEmail);
  assert.equal(await evaluate(tab.id, `document.querySelector('${setup}').textContent.includes("Zone Write")`), false);
  await click(tab, "Back to domains");
  await openZoneWithConnection(tab, zoneA.name, firstEmail);
  await see(tab, "Zone Write", setup);
  await click(tab, "Choose a different connection", setup);
  await click(tab, secondEmail, '[role="dialog"]');
  await see(tab, secondEmail, "main dl");
  assert.equal(requests.slice(start).filter(({ method }) => method === "PATCH").length, 4);
  pauseResponse = { networkError: true, apply: true };
  await choosePause();
  await see(tab, "did not confirm", setup);
  const writesBeforeRefresh = writes().length;
  zoneDetailResponse = () => ({ networkError: true });
  await click(tab, "Refresh domain", setup);
  await see(tab, "Could not reach Cloudflare", setup);
  zoneDetailResponse = () => ({ status: 403 });
  await click(tab, "Refresh domain", setup);
  await see(tab, "denied access", setup);
  await see(tab, "did not confirm", setup);
  assert.equal(await evaluate(tab.id, 'document.querySelector(\'button[aria-label="Domain actions"]\').disabled'), true);
  zoneDetailResponse = undefined;
  await click(tab, "Refresh domain", setup);
  await see(tab, "Paused", setup);
  assert.equal(writes().length, writesBeforeRefresh);
  pauseResponse = { networkError: true };
  await click(tab, "Domain actions");
  await click(tab, "Resume Cloudflare", '[role="menu"]');
  await see(tab, "did not confirm", setup);
  await click(tab, "Back to domains");
  await openZoneWithConnection(tab, zoneA.name, firstEmail);
  await see(tab, "did not confirm", setup);
  await click(tab, "Refresh domain", setup);
  await eventually("reconciled paused domain", () => evaluate(tab.id,
    `!document.querySelector('${setup}').textContent.includes("did not confirm")`));
  await see(tab, "Paused", setup);
  await see(tab, "Proxied", "table");
  assert.equal(writes().length, writesBeforeRefresh + 1);
  pauseResponse = undefined;
  await click(tab, "Domain actions");
  await click(tab, "Resume Cloudflare", '[role="menu"]');
  await eventually("confirmed resume", () => evaluate(tab.id, `!document.querySelector('${setup}').textContent.includes("Paused")`));
  assert.deepEqual(requests.slice(start).filter(({ method }) => method === "PATCH").map(({ token }) => token),
    [secondToken, firstToken, firstToken, firstToken, secondToken, secondToken, firstToken]);
  assert.equal(writes().length, writesBeforeRefresh + 2);
  console.log("Zone Write denial allows manual connection choice; lost writes reconcile through Refresh domain without replay");

  try {
    await click(tab, "Back to domains");
    await see(tab, "Domains", "h1");
    assert.equal((await domainStatusRows(tab)).find((row) => row.name === zoneA.name && row.account === "Acme")?.status, "Active");

    // Multi-connection Refresh domain propagates status (and omitted status) even when sibling discovery lands mid-refresh
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await see(tab, "Proxied", "table");
    zoneA.status = "pending";
    const siblingDiscovery = Promise.withResolvers();
    const pendingRefresh = Promise.withResolvers();
    zoneDiscovery.set(firstToken, () => siblingDiscovery.promise);
    await send("Page.reload", {}, tab.id);
    await see(tab, "Pending", setup);
    await see(tab, "Proxied", "table");
    zoneDetailResponse = () => pendingRefresh.promise;
    await click(tab, "Refresh domain", setup);
    siblingDiscovery.resolve({ result: [{ ...zoneA, status: "pending" }, zoneB, zoneEmpty, zoneDenied], total: 1 });
    await delay(100);
    zoneDetailResponse = undefined;
    zoneA.status = "active";
    pendingRefresh.resolve({ result: { ...zoneA } });
    await see(tab, "Active", setup);
    await see(tab, "Proxied", "table");
    await click(tab, "Back to domains");
    await see(tab, "Domains", "h1");
    assert.equal((await domainStatusRows(tab)).find((row) => row.name === zoneA.name && row.account === "Acme")?.status, "Active");

    zoneDiscovery.delete(firstToken);
    zoneA.status = undefined;
    zoneDetailResponse = () => ({ result: { id: zoneA.id, name: zoneA.name, account: zoneA.account } });
    await openZoneWithConnection(tab, zoneA.name, secondEmail);
    await click(tab, "Refresh domain", setup);
    await eventually("omitted status hides Domain status card", () => evaluate(tab.id,
      `!document.querySelector('${setup}')?.textContent.includes("Domain status")`));
    await click(tab, "Back to domains");
    await see(tab, "Domains", "h1");
    assert.equal((await domainStatusRows(tab)).find((row) => row.name === zoneA.name && row.account === "Acme")?.status, "—");

    zoneDetailResponse = undefined;
    zoneA.status = "active";
    await click(tab, "Refresh domains");
    await eventually("restored Active status on Domains", async () =>
      (await domainStatusRows(tab)).find((row) => row.name === zoneA.name && row.account === "Acme")?.status === "Active");

    // 5+ rows verify all status combinations, Light/Dark contrast on odd and striped rows, and narrow-viewport wrapping
    zoneB.paused = true;
    zonePrefix.paused = true;
    await connect(tab, catalogEmailZ, catalogTokenZ);
    await see(tab, zoneAardvark.name, "table");
    const statusRows = await domainStatusRows(tab);
    assert.equal(statusRows.find((row) => row.name === zoneAardvark.name)?.status, "—");
    assert.equal(statusRows.find((row) => row.name === zoneDenied.name)?.status, "Pending");
    assert.equal(statusRows.find((row) => row.name === zoneEmpty.name)?.status, "Initializing");
    assert.equal(statusRows.find((row) => row.name === zoneA.name && row.account.startsWith("Acme"))?.status, "Active");
    assert.equal(statusRows.find((row) => row.name === zoneB.name && row.account === "Bureau")?.status, "Pending Paused");
    assert.equal(statusRows.find((row) => row.name === zonePrefix.name)?.status, "Paused");

    for (const appearance of ["light", "dark"]) {
      await emulateAppearance(tab, appearance);
      await expectAppearance(tab, appearance);
      const samples = await evaluate(tab.id, `(() => {
        const table = document.querySelector("table");
        const tableBg = getComputedStyle(table.closest("div")).backgroundColor;
        return [...table.tBodies[0].rows].map((row, index) => {
          const rowBg = getComputedStyle(row).backgroundColor;
          const surfaceBg = rowBg === "rgba(0, 0, 0, 0)" ? tableBg : rowBg;
          const cell = row.cells[1];
          const items = [...cell.querySelectorAll("strong, span")].filter(el => el.children.length === 0);
          return {
            index,
            name: row.cells[0].textContent.trim(),
            rowBg,
            items: items.map(el => {
              const s = getComputedStyle(el);
              const bg = s.backgroundColor !== "rgba(0, 0, 0, 0)" ? s.backgroundColor : surfaceBg;
              return { text: el.textContent.trim(), color: s.color, bg };
            }),
          };
        });
      })()`);
      assert(samples.some((row) => row.index % 2 === 1 && row.rowBg !== "rgba(0, 0, 0, 0)"));
      for (const row of samples) {
        assert(row.items.length > 0, `Expected status element on ${row.name}`);
        for (const item of row.items) {
          assert(contrast(item.color, item.bg) >= 4.5, `${appearance} ${row.name} "${item.text}" low contrast: ${item.color} on ${item.bg}`);
        }
      }
    }

    await emulateAppearance(tab, "light");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 900, deviceScaleFactor: 1, mobile: false }, tab.id);
    const narrow = await eventually("390px domains layout", () => evaluate(tab.id, `(() => {
      const cells = [...document.querySelectorAll("table tbody tr td:nth-child(2)")];
      const nowrapBroken = cells.some(cell => [...cell.querySelectorAll("strong")].some(el => el.getClientRects().length > 1));
      return {
        pageOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        nowrapBroken,
      };
    })()`));
    assert.equal(narrow.pageOverflow, false);
    assert.equal(narrow.nowrapBroken, false);
    console.log("Domains Status column displays Active, Pending, Paused, other statuses, and syncs across connections");
  } finally {
    zoneDiscovery.delete(firstToken);
    zoneDetailResponse = undefined;
    zoneA.status = "active";
    delete zoneA.paused;
    delete zoneB.paused;
    delete zonePrefix.paused;
    zoneRecords.set(zoneA.id, previousRecords);
    await send("Emulation.clearDeviceMetricsOverride", {}, tab.id).catch(() => {});
    await send("Target.closeTarget", { targetId: tab.targetId }).catch(() => {});
  }
}

async function exerciseDomainRemoval(output, url) {
  await restartWithExtension(output, url, resolve(profile, "domain-removal-profile"));
  const tab = await openDashboard(url);
  const dialog = '[role="dialog"]';
  const remove = "Remove from Cloudflare";
  const priorRecords = zoneRecords.get(zoneA.id);
  const since = requests.length;
  const deletes = () => requests.slice(since).filter(({ method }) => method === "DELETE")
    .map(({ pathname, token }) => [pathname, token]);

  async function openRemoval(zone) {
    await click(tab, "Domain actions");
    await see(tab, remove, '[role="menu"]');
    const items = await evaluate(tab.id, '[...document.querySelectorAll("[role=menuitem]")].map(item => item.textContent.trim())');
    assert.equal(items.at(-1), remove);
    await click(tab, remove, '[role="menu"]');
    await see(tab, zone.name, dialog);
    await see(tab, zone.account.name, dialog);
    await see(tab, "nameservers", dialog);
    await see(tab, `Type "${zone.name}" to confirm removal`, dialog);
  }
  const disabled = () => evaluate(tab.id, `${buttons(remove, dialog)}.length === 0`);
  async function confirm(zone) {
    await fill(tab, "confirmDomain", zone.name);
    await eventually("removal enabled", async () => !await disabled());
    await click(tab, remove, dialog);
  }
  try {
    await fill(tab, "password", password);
    await fill(tab, "confirmation", password);
    await click(tab, "Create vault");
    await connect(tab, firstEmail, firstToken);
    await connect(tab, secondEmail, secondToken, { account: true });
    await see(tab, secondEmail, "table");
    await openZoneWithConnection(tab, zoneA.name, firstEmail);
    await see(tab, "CAA", "table");
    await fill(tab, "recordSearch", "absent");
    await see(tab, "No matching DNS records");
    await openRemoval(zoneA);
    await see(tab, "Export DNS records", dialog);
    await fill(tab, "confirmDomain", zoneB.name + ".wrong");
    assert(await disabled());
    await fill(tab, "confirmDomain", `"${zoneA.name}"`);
    assert(await disabled());
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", windowsVirtualKeyCode: 13 }, tab.id);
    await click(tab, "Cancel", dialog);
    await click(tab, "Clear search");
    await setRowSelected(tab, `Select A ${original.name}`, true);
    await openRemoval(zoneA);
    const downloadPath = resolve(profile, "removed-domain-download");
    await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath });
    exportFailure = true;
    await click(tab, "Export DNS records", dialog);
    await see(tab, "This zone could not be exported.", dialog);
    await fill(tab, "confirmDomain", zoneA.name);
    assert(await disabled());
    exportFailure = false;
    await click(tab, "Retry", dialog);
    const path = join(downloadPath, `${zoneA.name}.txt`);
    await eventually("full zone file", () => existsSync(path));
    assert.deepEqual(readFileSync(path), zoneFile);
    assert.deepEqual(deletes(), []);

    let deleteResponse = { status: 403, code: 10000 };
    let refreshResponse;
    zoneDetailResponse = ({ method }) => method === "DELETE" ? deleteResponse : refreshResponse;
    await confirm(zoneA);
    await see(tab, "Zone Write");
    await click(tab, "Choose a different connection");
    await click(tab, secondEmail, dialog);
    await see(tab, "CAA", "table");
    const firstDelete = [`/client/v4/zones/${zoneA.id}`, firstToken];
    const secondDelete = [firstDelete[0], secondToken];
    assert.deepEqual(deletes(), [firstDelete]);

    await openRemoval(zoneA);
    await see(tab, "Export DNS records", dialog);
    deleteResponse = { networkError: true };
    await confirm(zoneA);
    await see(tab, "did not confirm the removal");
    refreshResponse = { status: 404, code: 7003 };
    await click(tab, "Refresh domain");
    await see(tab, "Cloudflare rejected the request (404");
    await see(tab, "did not confirm the removal");
    assert.equal(await evaluate(tab.id, `${buttons("Domain actions")}.length`), 0);
    assert.deepEqual(deletes(), [firstDelete, secondDelete]);
    refreshResponse = undefined;
    await click(tab, "Refresh domain");
    await eventually("domain actions available", () => evaluate(tab.id, `${buttons("Domain actions")}.length === 1`));
    recordReadHandler = () => ({ networkError: true });
    await openRemoval(zoneA);
    await see(tab, "Could not reach Cloudflare", dialog);
    await fill(tab, "confirmDomain", zoneA.name);
    assert(await disabled());
    recordReadHandler = undefined;
    await click(tab, "Retry", dialog);
    await see(tab, "Export DNS records", dialog);
    exportFailure = true;
    await click(tab, "Export DNS records", dialog);
    await click(tab, "Continue without export", dialog);
    await click(tab, "Cancel", dialog);
    await openRemoval(zoneA);
    await see(tab, "Export DNS records", dialog);
    assert(await disabled());
    await click(tab, "Export DNS records", dialog);
    await click(tab, "Continue without export", dialog);
    const other = await openDashboard(url);
    await see(other, secondEmail, "table");
    await openZoneWithConnection(other, zoneA.name, firstEmail);
    await see(other, "CAA", "table");
    deleteResponse = { result: { id: zoneA.id } };
    await confirm(zoneA);
    await see(tab, "Domains", "h1");
    await see(other, "Domains", "h1");
    assert.equal(await evaluate(other.id, `${buttons(zoneA.name, "table")}.length`), 1);
    await send("Target.closeTarget", { targetId: other.targetId });
    assert.deepEqual(deletes(), [firstDelete, secondDelete, secondDelete]);
    assert.equal(await evaluate(tab.id, `${buttons(zoneA.name, "table")}.length`), 1);
    await click(tab, zoneB.name);
    await see(tab, zoneB.account.name, "main");
    await see(tab, "198.51.100.1", "table");
    await click(tab, "Back to domains");

    await click(tab, zoneEmpty.name);
    await see(tab, "No DNS records in this domain");
    await openRemoval(zoneEmpty);
    const pendingDelete = Promise.withResolvers();
    deleteResponse = pendingDelete.promise;
    await fill(tab, "confirmDomain", zoneEmpty.name);
    await eventually("confirmed empty", async () => !await disabled());
    assert.equal(await evaluate(tab.id, `${buttons("Export DNS records", dialog)}.length`), 0);
    await click(tab, remove, dialog);
    await eventually("empty domain delete requested", () => deletes().length === 4);
    await evaluate(tab.id, "history.back()");
    await see(tab, "Domains", "h1");
    await click(tab, "Settings");
    await see(tab, "Settings", "h1");
    pendingDelete.resolve({ result: { id: zoneEmpty.id } });
    await eventually("deletion response received", () => evaluate(tab.id, 'performance.getEntriesByType("resource").some(entry => entry.name.endsWith("/zones/zone-empty"))'));
    await see(tab, "Settings", "h1");
    await click(tab, "Domains");
    assert.equal(await evaluate(tab.id, `${buttons(zoneEmpty.name, "table")}.length`), 0);
    assert.deepEqual(deletes(), [firstDelete, secondDelete, secondDelete, [`/client/v4/zones/${zoneEmpty.id}`, firstToken]]);

    // Rediscover the Zone ID in the fixture to verify neither Connection can reuse its old DNS cache.
    zoneRecords.set(zoneA.id, [{ ...original, content: "192.0.2.245" }]);
    await click(tab, "Refresh domains");
    await see(tab, secondEmail, "table");
    for (const [token, email] of [[firstToken, firstEmail], [secondToken, secondEmail]]) {
      const beforeOpen = requests.length;
      await openZoneWithConnection(tab, zoneA.name, email);
      await see(tab, "192.0.2.245", "table");
      assert.equal(countZoneReads(beforeOpen, zoneA, token).length, 1);
      await click(tab, "Back to domains");
    }
    console.log("Domain removal verifies the typed target, full export, errors, selected tokens, and catalog cleanup");
  } finally {
    zoneRecords.set(zoneA.id, priorRecords);
    recordReadHandler = undefined;
    exportFailure = false;
    zoneDetailResponse = undefined;
    await send("Target.closeTarget", { targetId: tab.targetId }).catch(() => {});
  }
}

async function exerciseDnsCacheAndRefresh(output, url) {
  await restartWithExtension(output, url, resolve(profile, "dns-cache-profile"));
  const tab = await openDashboard(url);
  try {
    await see(tab, "Set up your vault", "h1");
    await fill(tab, "password", password);
    await fill(tab, "confirmation", password);
    await click(tab, "Create vault");
    await connect(tab, firstEmail, firstToken);
    await connect(tab, secondEmail, secondToken, { account: true });
    await see(tab, secondEmail, "table");

    await exerciseRefreshDomain(tab, url);
    await exerciseDnsRecordCache(tab, url);
    await exerciseCrossViewInvalidation(tab, url);
  } finally {
    denied.delete(firstToken);
    zoneB.status = "pending";
    zoneDetailResponse = undefined;
    recordReadHandler = undefined;
    batchFailure = null;
    importFailure = undefined;
    zoneRecords.set(zoneA.id, [original, similar, caa]);
    zoneRecords.set(zoneB.id, [{ ...original, id: "bureau-a", content: "198.51.100.1" }]);
    await send("Target.closeTarget", { targetId: tab.targetId }).catch(() => {});
  }
}

async function exerciseVaultPasswordChange(output, url) {
  const userDataDir = resolve(profile, "password-change-profile");
  await restartWithExtension(output, url, userDataDir);
  const settings = await openDashboard(url);
  await see(settings, "Set up your vault", "h1");
  await fill(settings, "password", password);
  await fill(settings, "confirmation", password);
  await click(settings, "Create vault");
  await connect(settings, secondEmail, secondToken, { account: true });
  await selectOption(settings, "sort", "email");
  await click(settings, "Settings");
  await selectOption(settings, "theme", "dark");
  await expectAppearance(settings, "dark");
  const dialog = '[role="dialog"]';
  const alert = `${dialog} [role="alert"]`;
  const newPassword = "new vault 12";
  const before = await downloadToolkitBackup(settings, resolve(profile, "before-password-change"));
  assert.deepEqual(await evaluate(settings.id, '[...document.querySelectorAll("main section h2")].map(heading => heading.textContent)'),
    ["Appearance", "Vault password", "Toolkit backup"]);

  async function enterChange(tab, current, next, confirmation = next) {
    await click(tab, "Change vault password", "section");
    await see(tab, "Change vault password", dialog);
    await see(tab, "Existing backups still need the password used to export them.", dialog);
    await see(tab, "Future exports will use your new password.", dialog);
    await fill(tab, "currentPassword", current);
    await fill(tab, "newPassword", next);
    await fill(tab, "confirmation", confirmation);
  }

  async function unlock(tab, rejected, accepted) {
    await see(tab, "Unlock your vault", "h1");
    await fill(tab, "password", rejected);
    await click(tab, "Unlock vault");
    await see(tab, "Incorrect vault password.", '[role="alert"]');
    await fill(tab, "password", accepted);
    await click(tab, "Unlock vault");
    await see(tab, secondEmail, "table");
  }

  zoneRecords.set(zoneA.id, [original, caa]);
  const editor = await openDashboard(url);
  let draftContent = "192.0.2.212";
  async function startDnsEdit() {
    await send("Target.activateTarget", { targetId: editor.targetId });
    await click(editor, zoneA.name);
    await see(editor, "CAA", "table");
    await setRowSelected(editor, `Select A ${original.name}`, true);
    await click(editor, `Edit A ${original.name}`);
    await fill(editor, "content", draftContent);
    await send("Target.activateTarget", { targetId: settings.targetId });
    return await evaluate(editor.id, "location.href");
  }

  async function stillEditing(location) {
    assert.equal(await evaluate(editor.id, "location.href"), location);
    assert.equal(await evaluate(editor.id, 'document.querySelector(\'input[name="content"]\')?.value'), draftContent);
    assert.equal(await evaluate(editor.id, 'document.querySelectorAll("tbody input:checked").length'), 1);
  }

  const editingLocation = await startDnsEdit();
  for (const [current, next, confirmation, error] of [
    ["wrong password", newPassword, newPassword, "Incorrect vault password."],
    [password, password, password, "Choose a different Vault password."],
    [password, "short", "short", "Use at least 12 characters"],
    [password, newPassword, password, "The new passwords do not match."],
  ]) {
    await enterChange(settings, current, next, confirmation);
    await click(settings, "Change vault password", dialog);
    await see(settings, error, alert);
    await click(settings, "Cancel", dialog);
    await stillEditing(editingLocation);
  }
  await enterChange(settings, password, newPassword);
  await click(settings, "Cancel", dialog);
  await stillEditing(editingLocation);

  for (const area of ["session", "local"]) {
    await enterChange(settings, password, newPassword);
    const storage = `chrome.storage.${area}`;
    await evaluate(settings.id, `(() => {
      const set = ${storage}.set;
      ${storage}.set = (...args) => {
        ${storage}.set = set;
        return Promise.reject(new Error("Simulated storage write failure"));
      };
    })()`);
    await click(settings, "Change vault password", dialog);
    await see(settings, "Could not change the Vault password.", alert);
    await stillEditing(editingLocation);
    await click(settings, "Cancel", dialog);
  }
  await send("Target.activateTarget", { targetId: editor.targetId });
  await click(editor, "Save record", dialog);
  await see(editor, draftContent, "table");
  await send("Target.activateTarget", { targetId: settings.targetId });
  await click(settings, "Lock vault");
  await unlock(settings, newPassword, password);
  draftContent = "192.0.2.213";
  const nextEditingLocation = await startDnsEdit();
  await click(settings, "Settings");

  const connections = await openDashboard(url);
  await click(connections, "Connections");
  await click(connections, "Add connection");
  await fill(connections, "email", firstEmail);
  await fill(connections, "token", firstToken);
  await selectOption(connections, "tokenType", "user");
  await send("Target.activateTarget", { targetId: settings.targetId });
  await enterChange(settings, password, newPassword);
  await evaluate(settings.id, `void navigator.locks.request("toolkitVault",
    () => new Promise(resolve => { window.releaseVaultTestLock = resolve; }))`);
  await eventually("test holds Vault write lock", () => evaluate(settings.id, "Boolean(window.releaseVaultTestLock)"));
  await click(settings, "Change vault password", dialog);
  await see(settings, "Changing", dialog);
  await send("Target.activateTarget", { targetId: connections.targetId });
  await click(connections, "Save connection", dialog);
  await eventually("password change and Connection save queued", () => evaluate(settings.id,
    'navigator.locks.query().then(({pending}) => pending.filter(lock => lock.name === "toolkitVault").length === 2)'));
  await evaluate(settings.id, "window.releaseVaultTestLock()");
  await see(connections, firstEmail, "main");
  await send("Target.activateTarget", { targetId: settings.targetId });
  await see(settings, "Vault password changed.", '[role="status"]');
  await see(settings, "Settings", "h1");
  await expectAppearance(settings, "dark");
  await stillEditing(nextEditingLocation);
  await send("Target.activateTarget", { targetId: editor.targetId });
  await click(editor, "Save record", dialog);
  await see(editor, draftContent, "table");
  assert.equal(writes().at(-1).token, secondToken);
  await send("Target.activateTarget", { targetId: settings.targetId });

  await click(settings, "Export backup");
  await fill(settings, "password", password);
  await click(settings, "Download backup", dialog);
  await see(settings, "Incorrect vault password.", alert);
  await click(settings, "Cancel", dialog);
  const after = await downloadToolkitBackup(settings, resolve(profile, "after-password-change"), newPassword);
  await click(settings, "Lock vault");
  await unlock(settings, password, newPassword);
  await see(settings, firstEmail, "table");
  await restartWithExtension(output, url, userDataDir);
  const restarted = await openDashboard(url);
  await unlock(restarted, password, newPassword);
  await see(restarted, firstEmail, "table");

  await click(restarted, "Settings");
  await click(restarted, "Restore from backup");
  await chooseToolkitBackup(restarted, before);
  await fill(restarted, "backupPassword", password);
  await click(restarted, "Preview restore", dialog);
  const confirm = '[role="alertdialog"]';
  await see(restarted, "Replace this Vault?", confirm);
  const rotation = await openDashboard(url);
  await see(rotation, firstEmail, "table");
  await see(rotation, secondEmail, "table");
  await click(rotation, "Settings");
  const finalPassword = "final vault password";
  await enterChange(rotation, newPassword, finalPassword);
  const beforeRotation = requests.length;
  await click(rotation, "Change vault password", dialog);
  await see(rotation, "Vault password changed.", '[role="status"]');
  await send("Target.activateTarget", { targetId: restarted.targetId });
  await fill(restarted, "destinationPassword", newPassword);
  await click(restarted, "Replace vault", confirm);
  await see(restarted, "Incorrect vault password.", `${confirm} [role="alert"]`);
  assert.equal(requests.slice(beforeRotation).filter(({ pathname }) => pathname === "/client/v4/zones").length, 0,
    "Password rotation alone must not reload the domain lists");
  await fill(restarted, "destinationPassword", finalPassword);
  await click(restarted, "Replace vault", confirm);
  await see(restarted, "Domains", "h1");
  await see(restarted, secondEmail, "table");
  assert(!await evaluate(restarted.id, `document.querySelector("table")?.textContent.includes(${JSON.stringify(firstEmail)})`));
  await click(restarted, "Lock vault");
  await unlock(restarted, newPassword, finalPassword);

  for (const [label, file, accepted, rejected] of [
    ["before", before, password, newPassword],
    ["after", after, newPassword, password],
  ]) {
    await restartWithExtension(output, url, resolve(profile, `restore-${label}-change`));
    const restored = await openDashboard(url);
    await click(restored, "Restore from backup");
    await chooseToolkitBackup(restored, file);
    await fill(restored, "backupPassword", rejected);
    await click(restored, "Restore backup", dialog);
    await see(restored, "Could not unlock this backup.", alert);
    await fill(restored, "backupPassword", accepted);
    await click(restored, "Restore backup", dialog);
    await see(restored, secondEmail, "table");
    if (label === "after") await see(restored, firstEmail, "table");
    assert.equal(await evaluate(restored.id, `document.querySelector("table")?.textContent.includes(${JSON.stringify(firstEmail)})`), label === "after");
    await expectAppearance(restored, "dark");
    assert.equal(await evaluate(restored.id, 'document.querySelector(\'select[name="sort"]\')?.value'), "email");
  }
  console.log("Vault password change: validation, failed writes, multi-tab DNS draft, concurrent Connection save, lock and restart, and backups with each export-time password");
}

async function exerciseFreshBackupRestore(output, url, backupPath) {
  const userDataDir = resolve(profile, "fresh-restore-profile");
  await restartWithExtension(output, url, userDataDir);
  const first = await openDashboard(url);
  const second = await openDashboard(`${url}#settings`);
  for (const tab of [first, second]) await see(tab, "Set up your vault", "h1");
  const dialog = '[role="dialog"]';
  const beforeWrites = writes().length;
  const previousPreferences = { toolkitTheme: "light", toolkitDomainSort: "account" };
  await evaluate(first.id, `chrome.storage.local.set(${JSON.stringify(previousPreferences)})`);

  async function enterBackup(path, sourcePassword = password) {
    await click(first, "Restore from backup");
    await see(first, "Restore from backup", dialog);
    await chooseToolkitBackup(first, path);
    await fill(first, "backupPassword", sourcePassword);
  }

  async function cancelRestore() {
    await click(first, "Cancel", dialog);
    await eventually("restore dialog closed", () => evaluate(first.id, '!document.querySelector("[role=dialog]")'));
    await eventually("focus returned to Restore from backup", () =>
      evaluate(first.id, 'document.activeElement?.textContent.trim() === "Restore from backup"'));
    for (const tab of [first, second]) {
      await see(tab, "Set up your vault", "h1");
      await expectAppearance(tab, "light");
    }
    assert.deepEqual(await evaluate(first.id, `chrome.storage.local.get(${JSON.stringify([...Object.keys(previousPreferences), "toolkitVault"])})`),
      previousPreferences);
    assert.deepEqual(await evaluate(first.id, "chrome.storage.session.get(null)"), {});
  }

  await enterBackup(backupPath);
  await cancelRestore();
  const envelope = JSON.parse(readFileSync(backupPath, "utf8"));
  const tampered = Buffer.from(envelope.ciphertext, "base64");
  tampered[0] ^= 1;
  const key = pbkdf2Sync(password, Buffer.from(envelope.salt, "base64"), 600_000, 32, "sha256");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const connection = { id: "815ce692-761d-4d6a-b99e-c3e1833f0419", email: firstEmail, token: firstToken, accountToken: false };
  const duplicateIds = Buffer.concat([cipher.update(JSON.stringify({
    connections: [connection, { ...connection, email: secondEmail }], theme: "dark", domainSort: "email",
  })), cipher.final(), cipher.getAuthTag()]);
  const rejected = [
    ["malformed", "{", "Choose a valid Toolkit backup file."],
    ["unsupported", JSON.stringify({ ...envelope, version: 2 }), "This Toolkit backup version is unsupported."],
    ["tampered", JSON.stringify({ ...envelope, ciphertext: tampered.toString("base64") }), "Could not unlock this backup."],
    ["duplicate-ids", JSON.stringify({ ...envelope, iv: iv.toString("base64"), ciphertext: duplicateIds.toString("base64") }), "Choose a valid Toolkit backup file."],
  ];
  for (const [name, contents, error] of rejected) {
    const path = resolve(profile, `${name}.json`);
    writeFileSync(path, contents);
    await enterBackup(path);
    await click(first, "Restore backup", dialog);
    await see(first, error, `${dialog} [role="alert"]`);
    await cancelRestore();
  }

  await enterBackup(backupPath, "wrong vault password");
  await click(first, "Restore backup", dialog);
  await see(first, "Could not unlock this backup.", `${dialog} [role="alert"]`);
  await cancelRestore();

  await evaluate(first.id, `(async () => {
    const storage = chrome.storage.local;
    const remaining = storage.QUOTA_BYTES - await storage.getBytesInUse(null);
    await storage.set({ padding: "x".repeat(remaining - 64) });
  })()`);
  await enterBackup(backupPath);
  await click(first, "Restore backup", dialog);
  await see(first, "Could not save the restored Vault.", `${dialog} [role="alert"]`);
  await cancelRestore();
  await evaluate(first.id, 'chrome.storage.local.remove("padding")');

  await enterBackup(backupPath);
  await click(first, "Restore backup", dialog);

  async function seeRestoredDomains(tab) {
    await see(tab, "Domains", "h1");
    await see(tab, firstEmail, "table");
    await see(tab, secondEmail, "table");
    await expectAppearance(tab, "dark");
    await eventually("restored Domain sort", () => evaluate(tab.id, 'document.querySelector(\'select[name="sort"]\')?.value === "email"'));
  }

  for (const tab of [first, second]) {
    await seeRestoredDomains(tab);
    assert.equal(await evaluate(tab.id, "location.href"), url);
  }
  for (const [email, token] of [[firstEmail, firstToken], [secondEmail, secondToken]]) {
    const beforeRequests = requests.length;
    await click(first, zoneA.name);
    await click(first, email, dialog);
    await see(first, "CAA", "table");
    assert(requests.slice(beforeRequests).some((request) => request.token === token &&
      request.pathname.endsWith(`/${zoneA.id}/dns_records`)));
    await click(first, "Back to domains");
  }

  await restartWithExtension(output, url, userDataDir);
  const restarted = await openDashboard(url);
  await see(restarted, "Unlock your vault", "h1");
  await fill(restarted, "password", password);
  await click(restarted, "Unlock vault");
  await seeRestoredDomains(restarted);
  assert.equal(writes().length, beforeWrites);
  console.log("Fresh Chrome preserves preferences on rejected restores, restores the Toolkit backup in both tabs, and unlocks with the source password after restart");
}

async function exerciseBackupExport(tab) {
  const directory = resolve(profile, "backup-rejected-downloads");
  const beforeWrites = writes().length;
  mkdirSync(directory);
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: directory });
  const previousSort = await eventually("domain sort preference", () => evaluate(tab.id,
    `document.querySelector('select[name="sort"]')?.value`));
  await selectOption(tab, "sort", "email");
  await click(tab, "Settings");
  const previousTheme = await eventually("theme preference", () => evaluate(tab.id,
    `document.querySelector('select[name="theme"]')?.value`));
  await selectOption(tab, "theme", "dark");
  await click(tab, "Export backup");
  await fill(tab, "password", "incorrect vault password");
  await click(tab, "Download backup", '[role="dialog"]');
  await see(tab, "Incorrect vault password.", '[role="dialog"] [role="alert"]');
  assert.deepEqual(readdirSync(directory), []);
  await click(tab, "Cancel", '[role="dialog"]');
  await eventually("backup cancelled", () => evaluate(tab.id, '!document.querySelector("[role=dialog]")'));
  await eventually("focus returned to Export backup", () => evaluate(tab.id, 'document.activeElement?.textContent.trim() === "Export backup"'));
  assert.deepEqual(readdirSync(directory), []);

  const path = await downloadToolkitBackup(tab, resolve(profile, "backup-downloads"));
  const contents = readFileSync(path, "utf8");
  for (const value of [firstToken, secondToken, firstEmail, secondEmail, password]) {
    assert(!contents.includes(value), "The backup exposed a fixture secret in plaintext");
  }
  const envelope = JSON.parse(contents);
  assert.deepEqual(Object.keys(envelope).sort(), ["ciphertext", "format", "iv", "salt", "version"]);
  assert.equal(envelope.format, "cloudflare-toolkit-backup");
  assert.equal(envelope.version, 1);
  const salt = Buffer.from(envelope.salt, "base64");
  const iv = Buffer.from(envelope.iv, "base64");
  assert.equal(salt.length, 16);
  assert.equal(iv.length, 12);
  const ciphertext = Buffer.from(envelope.ciphertext, "base64");
  const key = pbkdf2Sync(password, salt, 600_000, 32, "sha256");
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(ciphertext.subarray(-16));
  const payload = JSON.parse(Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]));
  assert.deepEqual(Object.keys(payload).sort(), ["connections", "domainSort", "theme"]);
  assert.equal(payload.theme, "dark");
  assert.equal(payload.domainSort, "email");
  assert.deepEqual(payload.connections.map(({ id, ...connection }) => {
    assert.match(id, /^[\da-f-]{36}$/);
    return connection;
  }), [
    { email: firstEmail, token: firstToken, accountToken: false },
    { email: secondEmail, token: secondToken, accountToken: true },
  ]);
  assert.notEqual(payload.connections[0].id, payload.connections[1].id);

  const secondPath = await downloadToolkitBackup(tab, resolve(profile, "backup-second-downloads"));
  const second = JSON.parse(readFileSync(secondPath, "utf8"));
  assert.notEqual(second.salt, envelope.salt);
  assert.notEqual(second.iv, envelope.iv);
  assert.equal(writes().length, beforeWrites);
  await selectOption(tab, "theme", previousTheme);
  await click(tab, "Domains");
  await selectOption(tab, "sort", previousSort);
  console.log("Toolkit backup export verifies the password, downloads encrypted connections and preferences, and makes no DNS changes");
  return path;
}

async function emulateAppearance(tab, appearance) {
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: appearance }] }, tab.id);
  await eventually(`system appearance is ${appearance}`, () => evaluate(tab.id,
    `matchMedia(${JSON.stringify(`(prefers-color-scheme: ${appearance})`)}).matches`));
}

async function exerciseReplaceBackup(output, url, path) {
  const dialog = '[role="dialog"]';
  const confirm = '[role="alertdialog"]';
  const destinationPassword = "different destination vault password";
  const destinationEmail = "destination@example.test";
  const damagedPath = resolve(profile, "tampered-toolkit-backup.json");
  const damaged = JSON.parse(readFileSync(path, "utf8"));
  damaged.ciphertext = (damaged.ciphertext.startsWith("A") ? "B" : "A") + damaged.ciphertext.slice(1);
  writeFileSync(damagedPath, JSON.stringify(damaged));

  const userDataDir = resolve(profile, "replace-restore-profile");
  await restartWithExtension(output, url, userDataDir);
  const editor = await openDashboard(url);
  await see(editor, "Set up your vault", "h1");
  await fill(editor, "password", destinationPassword);
  await fill(editor, "confirmation", destinationPassword);
  await click(editor, "Create vault");
  await connect(editor, destinationEmail, replacementToken);
  await selectOption(editor, "sort", "account");
  const settings = await openDashboard(url);
  await click(settings, "Settings");
  await selectOption(settings, "theme", "light");
  await see(editor, destinationEmail, "table");
  await click(editor, zoneA.name);
  await see(editor, "CAA", "table");
  await setRowSelected(editor, `Select A ${original.name}`, true);
  await click(editor, "Edit A www.example.test");
  await fill(editor, "content", "192.0.2.212");
  await send("Target.activateTarget", { targetId: settings.targetId });
  const beforeWrites = writes().length;
  const editorLocation = await evaluate(editor.id, "location.href");
  const previousSession = await evaluate(editor.id, "history.state.dashboardSession");

  async function preview(file, sourcePassword) {
    await click(settings, "Restore from backup");
    await see(settings, "Restore from backup", `${dialog} h2`);
    await chooseToolkitBackup(settings, file);
    await fill(settings, "backupPassword", sourcePassword);
    await click(settings, "Preview restore", dialog);
  }

  async function stillEditing() {
    assert.equal(await evaluate(editor.id, "location.href"), editorLocation);
    assert.equal(await evaluate(editor.id, "history.state.dashboardSession"), previousSession);
    assert.equal(await evaluate(editor.id, 'document.querySelector(\'input[name="content"]\')?.value'), "192.0.2.212");
    assert.equal(await evaluate(editor.id, 'document.querySelectorAll("tbody input:checked").length'), 1);
    assert.equal(await evaluate(editor.id, "document.documentElement.dataset.theme"), "light");
    assert.equal(writes().length, beforeWrites);
  }

  await preview(path, "wrong backup password");
  await see(settings, "password", `${dialog} [role="alert"]`);
  await stillEditing();
  await click(settings, "Cancel", dialog);
  await preview(damagedPath, password);
  await see(settings, "backup", `${dialog} [role="alert"]`);
  await stillEditing();
  await click(settings, "Cancel", dialog);

  await preview(path, password);
  await see(settings, "Replace 1 saved connection", confirm);
  await see(settings, "restore 2 connections", confirm);
  await see(settings, "All dashboard tabs will return to Domains and lose unsaved edits and selections.", confirm);
  await eventually("Cancel receives focus", () => evaluate(settings.id, 'document.activeElement?.textContent.trim() === "Cancel"'));
  await click(settings, "Cancel", confirm);
  await stillEditing();
  await click(settings, "Connections");
  await see(settings, destinationEmail, "main");
  await click(settings, "Domains");
  await eventually("destination sort preserved", () => evaluate(settings.id, 'document.querySelector(\'select[name="sort"]\')?.value === "account"'));
  await click(settings, "Settings");

  await preview(path, password);
  await fill(settings, "destinationPassword", "incorrect destination password");
  await click(settings, "Replace vault", confirm);
  await see(settings, "Incorrect vault password.", `${confirm} [role="alert"]`);
  await stillEditing();

  const originalStore = await evaluate(settings.id, "chrome.storage.local.get(null)");
  await evaluate(settings.id, `(async () => {
    const local = chrome.storage.local;
    const free = local.QUOTA_BYTES - await local.getBytesInUse(null);
    await local.set({ padding: "x".repeat(free - "padding".length - 2) });
  })()`);
  await fill(settings, "destinationPassword", destinationPassword);
  await click(settings, "Replace vault", confirm);
  await see(settings, "Could not restore the backup.", `${confirm} [role="alert"]`);
  await stillEditing();
  await evaluate(settings.id, 'chrome.storage.local.remove("padding")');
  assert.deepEqual(await evaluate(settings.id, "chrome.storage.local.get(null)"), originalStore);

  const beforeRestore = requests.length;
  await click(settings, "Replace vault", confirm);
  for (const tab of [settings, editor]) {
    await see(tab, "Domains", "h1");
    await see(tab, firstEmail, "table");
    await see(tab, secondEmail, "table");
    await eventually("restored theme and domain sort", () => evaluate(tab.id,
      'document.documentElement.dataset.theme === "dark" && document.querySelector(\'select[name="sort"]\')?.value === "email"'));
    assert.notEqual(await evaluate(tab.id, "history.state.dashboardSession"), previousSession);
    assert.equal(await evaluate(tab.id, "location.href"), url);
    assert.equal(await evaluate(tab.id, `document.querySelector('${dialog}, ${confirm}')`), null);
    assert.equal(await evaluate(tab.id, `document.body.textContent.includes(${JSON.stringify(destinationEmail)})`), false);
  }
  assert.equal(writes().length, beforeWrites);
  assert(requests.slice(beforeRestore).some(({ token }) => token === secondToken));
  await send("Target.activateTarget", { targetId: editor.targetId });
  await click(editor, zoneA.name);
  await click(editor, secondEmail, dialog);
  await see(editor, "CAA", "table");
  assert.equal(await evaluate(editor.id, 'document.querySelectorAll("tbody input:checked").length'), 0);

  await restartWithExtension(output, url, userDataDir);
  const restarted = await openDashboard(url);
  await see(restarted, "Unlock your vault", "h1");
  await fill(restarted, "password", password);
  await click(restarted, "Unlock vault");
  await see(restarted, "Incorrect vault password.", '[role="alert"]');
  await fill(restarted, "password", destinationPassword);
  await click(restarted, "Unlock vault");
  await see(restarted, secondEmail, "table");
  await click(restarted, "Lock vault");
  await see(restarted, "Unlock your vault", "h1");
  console.log("existing Toolkit backup restore: two passwords, two tabs, cancellation, tampering, quota failure and restart");
}

function parseColor(color) {
  const rgbMatch = /^rgba?\((\d+), (\d+), (\d+)(?:, ([0-9.]+))?\)$/.exec(color);
  if (rgbMatch) {
    return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3]), rgbMatch[4] === undefined ? 1 : Number(rgbMatch[4])];
  }
  const oklabMatch = /^oklab\(([+-]?[0-9.]+)\s+([+-]?[0-9.]+)\s+([+-]?[0-9.]+)(?:\s*\/\s*([0-9.]+))?\)$/.exec(color);
  assert(oklabMatch, `Expected an RGB/RGBA or OKLab color, got ${color}`);
  const L = Number(oklabMatch[1]), a = Number(oklabMatch[2]), b = Number(oklabMatch[3]);
  const alpha = oklabMatch[4] === undefined ? 1 : Number(oklabMatch[4]);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  const toByte = (x) => {
    const c = Math.max(0, Math.min(1, x));
    const srgb = c <= 0.0031308 ? 12.92 * c : 1.055 * (c ** (1 / 2.4)) - 0.055;
    return Math.round(srgb * 255);
  };
  return [
    toByte(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toByte(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toByte(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
    alpha,
  ];
}

function compositeOver(foreground, backdrop) {
  const [fr, fg, fb, fa] = parseColor(foreground);
  if (fa >= 1) return `rgb(${fr}, ${fg}, ${fb})`;
  const [br, bg, bb] = parseColor(backdrop);
  return `rgb(${Math.round(fa * fr + (1 - fa) * br)}, ${Math.round(fa * fg + (1 - fa) * bg)}, ${Math.round(fa * fb + (1 - fa) * bb)})`;
}

function luminance(color) {
  const [r, g, b, a] = parseColor(color);
  assert.equal(a, 1, `Expected an opaque RGB color for luminance, got ${color}`);
  const linear = [r, g, b].map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(first, second) {
  const [darker, lighter] = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (lighter + 0.05) / (darker + 0.05);
}

async function expectAppearance(tab, appearance) {
  await eventually(`${appearance} Toolkit canvas`, async () => {
    const colors = await evaluate(tab.id, `(() => {
      const header = document.querySelector('header');
      if (!header) return null;
      const style = getComputedStyle(header);
      return [style.color, style.backgroundColor, getComputedStyle(document.body).backgroundColor];
    })()`);
    if (!colors) return false;
    const headerBg = compositeOver(colors[1], colors[2]);
    return (luminance(headerBg) < 0.2 ? "dark" : "light") === appearance && contrast(colors[0], headerBg) >= 4.5;
  });
}

async function assertTextContrast(tab, selector, backgroundSelector) {
  const colors = await evaluate(tab.id, `[
    getComputedStyle(document.querySelector(${JSON.stringify(selector)})).color,
    getComputedStyle(document.querySelector(${JSON.stringify(backgroundSelector)})).backgroundColor,
  ]`);
  assert(contrast(...colors) >= 4.5, `${selector} text must stay readable: ${colors.join(" on ")}`);
}

const themeTrigger = 'header button[aria-label="Theme"]';
const themeItems = '[role="menu"] [role="menuitemradio"]';

async function expectThemeMenu(tab, selected) {
  await eventually(`three visible theme choices with ${selected} checked`, () => evaluate(tab.id, `(() => {
    const items = [...document.querySelectorAll('${themeItems}')];
    return items.length === 3 && items.every((item, index) => {
      const box = item.getBoundingClientRect();
      const label = ["System", "Dark", "Light"][index];
      const checked = label === ${JSON.stringify(selected)};
      return box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth
        && item.textContent.trim() === label && item.getAttribute('aria-checked') === String(checked)
        && Boolean(item.querySelector('svg')) === checked;
    });
  })()`));
}

async function openThemeMenu(tab, selected) {
  if (tab.targetId) await send("Target.activateTarget", { targetId: tab.targetId });
  await click(tab, "Theme", "header");
  await expectThemeMenu(tab, selected);
}

async function expectThemeMenuClosed(tab) {
  await eventually("theme menu dismissed", () => evaluate(tab.id,
    `document.querySelector('${themeTrigger}').getAttribute('aria-expanded') === 'false' && !document.querySelector('${themeItems}')`));
}

async function expectFocusedTheme(tab, label) {
  await eventually(`${label} focused in the theme menu`, () => evaluate(tab.id,
    `document.activeElement.matches('${themeItems}') && document.activeElement.textContent.trim() === ${JSON.stringify(label)}`));
}

async function exerciseThemes(settings, url) {
  const records = await openDashboard(url);
  const tabs = [settings, records];
  const dialog = '[role="dialog"]';
  const proxyLabel = 'tbody tr:has(input:checked) td:nth-last-child(2) span';
  for (const tab of tabs) await emulateAppearance(tab, "light");
  await click(settings, "Settings");
  await selectOption(records, "accountFilter", zoneA.account.id);
  await click(records, zoneA.name);
  await click(records, secondEmail, dialog);
  await see(records, "DNS only", "table");
  await setRowSelected(records, `Select A ${original.name}`, true);
  await click(records, "Edit A www.example.test");
  await see(records, "Edit DNS record", dialog);
  await fill(records, "content", "192.0.2.200");
  await click(records, "Proxy status", dialog);
  await see(records, "Proxied", dialog);

  for (const appearance of ["light", "dark"]) {
    for (const tab of tabs) {
      await emulateAppearance(tab, appearance);
      await expectAppearance(tab, appearance);
    }
    await assertTextContrast(records, proxyLabel, 'div:has(> table)');
    await assertTextContrast(records, `${dialog} button[role="switch"] span:last-child`, dialog);
    await assertTextContrast(records, `${dialog} h2`, dialog);
    const expectedCardBg = appearance === "dark" ? "rgb(15, 15, 15)" : "rgb(255, 255, 255)";
    const settingsCards = await evaluate(settings.id, `Array.from(document.querySelectorAll("main section"), (el) => ({
      bg: getComputedStyle(el).backgroundColor,
      radius: getComputedStyle(el).borderRadius,
    }))`);
    assert(settingsCards.length >= 2 && settingsCards.every((c) => c.bg === expectedCardBg && c.radius === "12px"), JSON.stringify(settingsCards));
    const recordsSurfaces = await evaluate(records.id, `(() => {
      const card = (sel) => {
        const el = document.querySelector(sel);
        const s = getComputedStyle(el);
        return { bg: s.backgroundColor, radius: s.borderRadius };
      };
      return {
        setup: card('section[aria-label="Domain setup"]'),
        table: card('[aria-label="DNS Records table"]'),
        dialog: card('${dialog}'),
        input: card('${dialog} input[name="content"]'),
      };
    })()`);
    assert.deepEqual(recordsSurfaces.setup, { bg: expectedCardBg, radius: "12px" });
    assert.deepEqual(recordsSurfaces.table, { bg: expectedCardBg, radius: "12px" });
    assert.deepEqual(recordsSurfaces.dialog, { bg: expectedCardBg, radius: "12px" });
    assert.deepEqual(recordsSurfaces.input, { bg: expectedCardBg, radius: "6px" });
    await pressKey(records.id, "Tab", 9);
    const focus = await evaluate(records.id, `(() => {
      const style = getComputedStyle(document.activeElement);
      return { width: style.outlineWidth, color: style.outlineColor,
        surface: getComputedStyle(document.querySelector('${dialog}')).backgroundColor };
    })()`);
    assert(contrast(focus.color, focus.surface) >= 3 && parseInt(focus.width) >= 2, `Expected a visible focus outline: ${JSON.stringify(focus)}`);
  }

  for (const [preference, system, visible] of [["Light", "dark", "light"], ["Dark", "light", "dark"], ["System", "light", "light"]]) {
    await selectOption(settings, "theme", preference.toLowerCase());
    for (const tab of tabs) {
      await emulateAppearance(tab, system);
      await expectAppearance(tab, visible);
    }
    await eventually(`${preference} is selected`, () => evaluate(settings.id,
      `document.querySelector('select[name="theme"]:enabled')?.value === ${JSON.stringify(preference.toLowerCase())}`));
    await openThemeMenu(settings, preference);
    await pressKey(settings.id, "Escape", 27);
    await expectThemeMenuClosed(settings);
  }

  await openThemeMenu(settings, "System");
  await clickElement(settings, themeItems, 1);
  for (const tab of tabs) await expectAppearance(tab, "dark");
  assert.equal(await evaluate(settings.id, `document.querySelector('select[name="theme"]').value`), "dark");

  assert.equal(await evaluate(records.id, `document.querySelector('${dialog} input[name="content"]').value`), "192.0.2.200");
  await send("Target.closeTarget", { targetId: records.targetId });
  await click(settings, "Domains");
  console.log("appearance: live System, shared Settings and header choices, dialog focus and DNS row contrast");
}

async function exerciseRecordsNavigation(url) {
  const acme = await openDashboard(url);
  const bureau = await openDashboard(url);
  const recordsPath = ({ id }) => `/client/v4/zones/${id}/dns_records`;
  const dialog = '[role="dialog"]';
  await click(acme, zoneA.name);
  await click(acme, secondEmail, dialog);
  await see(acme, "CAA", "table");
  await click(bureau, zoneB.name, undefined, 1);
  await see(bureau, "198.51.100.1", "table");
  const acmeUrl = await evaluate(acme.id, "location.href");
  const bureauUrl = await evaluate(bureau.id, "location.href");
  assert.notEqual(acmeUrl, url, "DNS Records has its own URL");
  assert.notEqual(acmeUrl, bureauUrl, "same-name zones have different destinations");

  const recordSearchValue = (tab) => evaluate(tab.id, 'document.querySelector(\'input[name="recordSearch"]\').value');
  const acmeQuery = " 192.0.2.1 ";
  const bureauQuery = "198.51.100.1";
  await click(acme, "Back to domains");
  await click(acme, zoneA.name);
  await click(acme, secondEmail, dialog);
  await see(acme, "CAA", "table");
  await fill(acme, "recordSearch", acmeQuery);
  await evaluate(acme.id, `new Promise(resolve => {
    addEventListener("popstate", () => resolve(true), { once: true });
    history.go(-2);
  })`);
  assert.equal(await recordSearchValue(acme), acmeQuery);
  await setRowSelected(acme, `Select A ${original.name}`, true);
  await see(acme, "Delete 1 record");
  await fill(bureau, "recordSearch", bureauQuery);
  assert.equal(await evaluate(acme.id, "location.href"), acmeUrl);
  assert.equal(await evaluate(bureau.id, "location.href"), bureauUrl);

  await click(acme, "Edit A www.example.test");
  await fill(acme, "content", "192.0.2.200");
  const beforeReload = writes().length;
  for (const [tab, zone, token, email, content, query] of [
    [acme, zoneA, secondToken, secondEmail, "192.0.2.1", acmeQuery],
    [bureau, zoneB, firstToken, firstEmail, "198.51.100.1", bureauQuery],
  ]) {
    const timeOrigin = await evaluate(tab.id, "performance.timeOrigin");
    const beforeReads = requests.length;
    const destination = await evaluate(tab.id, "decodeURIComponent(location.href)");
    for (const sensitive of [email, token, password, "192.0.2.200"]) assert(!destination.includes(sensitive));
    await send("Page.reload", {}, tab.id);
    await eventually(`${zone.account.name} tab reloaded`, () => evaluate(tab.id, `performance.timeOrigin !== ${timeOrigin}`));
    await see(tab, "DNS Records", "h1");
    await see(tab, zone.name, "main");
    await see(tab, zone.account.name, "main");
    await see(tab, email, "main");
    await see(tab, content, "table");
    assert.equal(await recordSearchValue(tab), query);
    assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody tr").length'), 1);
    assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input:checked").length'), 0);
    assert.equal(await evaluate(tab.id, 'document.querySelector("[role=dialog]")'), null);
    const reads = requests.slice(beforeReads).filter(({ pathname }) => pathname === recordsPath(zone));
    assert(reads.length && reads.every((request) => request.token === token));
  }
  assert.equal(writes().length, beforeReload);

  for (const [tab, destination, email, content] of [
    [acme, acmeUrl, secondEmail, "CAA"], [bureau, bureauUrl, firstEmail, "198.51.100.1"],
  ]) {
    await evaluate(tab.id, "history.back()");
    await see(tab, "Domains", "h1");
    await evaluate(tab.id, "history.forward()");
    await see(tab, "DNS Records", "h1");
    await see(tab, email, "main");
    await see(tab, content, "table");
    assert.equal(await recordSearchValue(tab), "");
    assert.equal(await evaluate(tab.id, "location.href"), destination);
  }

  await fill(acme, "recordSearch", "CAA");
  await evaluate(acme.id, `Storage.prototype.setItem = () => { throw new DOMException("Storage is full", "QuotaExceededError"); }`);
  await fill(acme, "recordSearch", acmeQuery);
  await see(acme, "192.0.2.1", "table");
  assert.equal(await evaluate(acme.id, 'document.querySelectorAll("tbody tr").length'), 1);
  const timeOrigin = await evaluate(acme.id, "performance.timeOrigin");
  await send("Page.reload", {}, acme.id);
  await eventually("Acme tab reloaded after quota failure", () => evaluate(acme.id, `performance.timeOrigin !== ${timeOrigin}`));
  await see(acme, "CAA", "table");
  assert.equal(await recordSearchValue(acme), "");

  await evaluate(acme.id, `Object.defineProperty(window, "sessionStorage", {
    get() { throw new DOMException("Storage is blocked", "SecurityError"); },
  }); true`);
  await evaluate(acme.id, "history.back()");
  await see(acme, "Domains", "h1");
  await evaluate(acme.id, "history.forward()");
  await see(acme, "CAA", "table");
  await fill(acme, "recordSearch", acmeQuery);
  await see(acme, "192.0.2.1", "table");
  assert.equal(await evaluate(acme.id, 'document.querySelectorAll("tbody tr").length'), 1);

  for (const tab of [acme, bureau]) await send("Target.closeTarget", { targetId: tab.targetId });
  console.log("DNS Records preserves search on same-route history and reload, resets search when leaving, and filters when storage fails");
}

async function exerciseRecordsRecovery(url) {
  const tab = await openDashboard(url);
  const controller = await openDashboard(url);
  const zoneWithoutStatus = { ...zoneA, status: undefined };
  await click(tab, zoneA.name);
  await click(tab, secondEmail, '[role="dialog"]');
  await see(tab, "CAA", "table");
  const destination = await evaluate(tab.id, "location.href");
  let beforeReads = requests.length;
  const recordReads = () => requests.slice(beforeReads).filter(({ pathname }) => pathname.includes("/dns_records"));
  const discovery = Promise.withResolvers();
  zoneDiscovery.set(secondToken, () => discovery.promise);
  await send("Page.reload", {}, tab.id);
  await see(tab, "DNS Records", "h1");
  await see(tab, "Loading domain", '[role="status"]');
  assert.equal(await evaluate(tab.id, "location.href"), destination);
  assert.deepEqual(recordReads(), []);
  zoneDiscovery.delete(secondToken);
  discovery.resolve({ result: [zoneA] });
  await see(tab, "CAA", "table");
  assert(recordReads().length && recordReads().every(({ token }) => token === secondToken));

  for (const [response, message] of [
    [{ networkError: true }, "Could not reach Cloudflare"],
    [{ status: 503, code: 10000 }, "Cloudflare rejected the request (503, code 10000)."],
  ]) {
    beforeReads = requests.length;
    zoneDiscovery.set(secondToken, () => response);
    await send("Page.reload", {}, tab.id);
    await see(tab, message, '[role="alert"]');
    await see(tab, "DNS Records", "h1");
    assert.equal(await evaluate(tab.id, "location.href"), destination);
    assert.deepEqual(recordReads(), []);
    zoneDiscovery.set(secondToken, () => ({ result: [zoneWithoutStatus] }));
    await click(tab, "Retry");
    await see(tab, "CAA", "table");
    zoneDiscovery.delete(secondToken);
    assert(recordReads().length && recordReads().every(({ token }) => token === secondToken));
  }

  beforeReads = requests.length;
  const beforeWrites = writes().length;
  await setRowSelected(tab, `Select A ${original.name}`, true);
  await click(tab, `Edit A ${original.name}`);
  await fill(tab, "content", "192.0.2.200");
  zoneDiscovery.set(secondToken, () => ({ networkError: true }));
  await connect(controller, bureauEmail, bureauToken, { account: true });
  await see(tab, "Could not reach Cloudflare", 'main [role="alert"]');
  assert.equal(await evaluate(tab.id, `document.querySelector('[role="dialog"] input[name="content"]')?.value`), "192.0.2.200");
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 1);
  assert.equal(await evaluate(tab.id, "location.href"), destination);
  assert.deepEqual(recordReads(), []);
  assert.equal(writes().length, beforeWrites);
  await click(tab, "Cancel", '[role="dialog"]');
  zoneDiscovery.delete(secondToken);
  await click(tab, "Refresh domain");
  await eventually("discovery retry succeeded", () => evaluate(tab.id,
    'Boolean(document.querySelector(\'[aria-label="Domain setup"]\')) && !document.querySelector(\'main [role="alert"]\')'));
  await see(tab, "CAA", "table");
  assert.equal(await evaluate(tab.id, 'document.querySelectorAll("tbody input[type=checkbox]:checked").length'), 1);

  for (const response of [{ result: [] }, { status: 200, code: 10000 }]) {
    beforeReads = requests.length;
    zoneDiscovery.set(secondToken, () => response);
    await send("Page.reload", {}, tab.id);
    await see(tab, "Domains", "h1");
    await see(tab, "This domain is no longer available", '[role="alert"]');
    await eventually("lost access clears the destination", () => evaluate(tab.id, "location.href").then(href => href === url));
    assert.deepEqual(recordReads(), []);
    await click(tab, zoneA.name);
    await see(tab, firstEmail, "main");
    await see(tab, "CAA", "table");
    zoneDiscovery.delete(secondToken);
    await click(tab, "Back to domains");
    await click(tab, "Refresh domains");
    await see(tab, secondEmail, "table");
    await click(tab, zoneA.name);
    await click(tab, secondEmail, '[role="dialog"]');
    await see(tab, secondEmail, "main");
    await see(tab, "CAA", "table");
  }

  await fill(tab, "domainSearch", zoneB.name);
  await eventually("same-name domains in search", async () => (await searchOptions(tab)).length === 2);
  await clickElement(tab, '[role="listbox"] [role="option"]', 1);
  await see(tab, "Choose a connection", '[role="dialog"]');
  await see(tab, bureauEmail, '[role="dialog"]');
  beforeReads = requests.length;
  await click(controller, "Connections");
  await removeConnectionRow(controller, secondEmail);
  await see(tab, "Domains", "h1");
  await see(tab, "selected connection was removed", '[role="alert"]');
  await eventually("removed connection clears the destination", () => evaluate(tab.id, "location.href").then(href => href === url));
  await eventually("unrelated connection chooser dismissed", () => evaluate(tab.id, '!document.querySelector("[role=dialog]")'));
  assert.deepEqual(recordReads(), []);
  await send("Target.closeTarget", { targetId: tab.targetId });
  await removeConnectionRow(controller, bureauEmail);
  await connect(controller, secondEmail, secondToken, { account: true });
  await see(controller, "1 domain", "main ul");
  await send("Target.closeTarget", { targetId: controller.targetId });
  console.log("DNS Records waits for discovery, preserves drafts on temporary failures, and dismisses choosers when access is lost");
}

async function verifyExtensionIcons(output, tab) {
  const manifest = JSON.parse(readFileSync(resolve(output, "manifest.json")));
  assert.deepEqual(Object.keys(manifest.icons ?? {}).sort((a, b) => Number(a) - Number(b)), ["16", "32", "48", "128"]);
  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  for (const size of [16, 32, 48, 128]) {
    const iconPath = manifest.icons[String(size)];
    const file = resolve(output, iconPath);
    assert(existsSync(file), `Missing icon file ${iconPath}`);
    const bytes = readFileSync(file);
    assert(bytes.subarray(0, 8).equals(pngSignature), `Invalid PNG signature for ${iconPath}`);
    assert.equal(bytes.subarray(12, 16).toString("ascii"), "IHDR");
    assert.equal(bytes.readUInt32BE(16), size);
    assert.equal(bytes.readUInt32BE(20), size);

    const decoded = await evaluate(tab.id, `(async () => {
      const res = await fetch(chrome.runtime.getURL(${JSON.stringify(iconPath)}));
      if (!res.ok) return { ok: false, status: res.status };
      const bitmap = await createImageBitmap(await res.blob());
      const canvas = new OffscreenCanvas(${size}, ${size});
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      const { data } = ctx.getImageData(0, 0, ${size}, ${size});
      const alphaAt = (x, y) => data[(y * ${size} + x) * 4 + 3];
      let minX = ${size}, minY = ${size}, maxX = -1, maxY = -1;
      let primaryOrange = 0, secondaryOrange = 0;
      for (let y = 0; y < ${size}; y++) {
        for (let x = 0; x < ${size}; x++) {
          const offset = (y * ${size} + x) * 4;
          const r = data[offset], g = data[offset + 1], b = data[offset + 2], a = data[offset + 3];
          if (a === 0) continue;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (a >= 160 && r >= 220 && g >= 70 && g <= 130 && b <= 65) primaryOrange++;
          if (a >= 160 && r >= 220 && g >= 131 && g <= 190 && b <= 55) secondaryOrange++;
        }
      }
      return {
        ok: true,
        width: bitmap.width,
        height: bitmap.height,
        corners: [alphaAt(0, 0), alphaAt(${size} - 1, 0), alphaAt(0, ${size} - 1), alphaAt(${size} - 1, ${size} - 1)],
        minX, minY, maxX, maxY, primaryOrange, secondaryOrange,
      };
    })()`);

    assert.equal(decoded.ok, true, `${iconPath} failed to fetch`);
    assert.equal(decoded.width, size);
    assert.equal(decoded.height, size);
    assert.deepEqual(decoded.corners, [0, 0, 0, 0], `${iconPath} corners must be transparent`);
    const boxWidth = decoded.maxX - decoded.minX + 1;
    const boxHeight = decoded.maxY - decoded.minY + 1;
    assert(boxWidth > boxHeight, `${iconPath} should preserve horizontal cloud proportions: ${JSON.stringify(decoded)}`);
    const centerX = (decoded.minX + decoded.maxX) / 2;
    const centerY = (decoded.minY + decoded.maxY) / 2;
    assert(Math.abs(centerX - (size - 1) / 2) <= 2, `${iconPath} not centered horizontally: ${JSON.stringify(decoded)}`);
    assert(Math.abs(centerY - (size - 1) / 2) <= 2, `${iconPath} not centered vertically: ${JSON.stringify(decoded)}`);
    assert(decoded.primaryOrange > 0 && decoded.secondaryOrange > 0, `${iconPath} missing Cloudflare orange tones: ${JSON.stringify(decoded)}`);
  }

  const favicon = await evaluate(tab.id, `(async () => {
    const link = document.querySelector('link[rel="icon"]');
    if (!link) return { exists: false };
    const res = await fetch(link.href);
    const body = await res.text();
    return {
      exists: true,
      type: link.getAttribute("type"),
      sameOrigin: link.href.startsWith(location.origin + "/"),
      ok: res.ok,
      contentType: res.headers.get("content-type"),
      hasViewBox: body.includes('viewBox="0 0 49 22"'),
      hasPrimary: body.includes("#FF5E1F"),
      hasSecondary: body.includes("#FF9911"),
    };
  })()`);
  assert.deepEqual(favicon, {
    exists: true,
    type: "image/svg+xml",
    sameOrigin: true,
    ok: true,
    contentType: "image/svg+xml",
    hasViewBox: true,
    hasPrimary: true,
    hasSecondary: true,
  });
  console.log("manifest PNG icons and options SVG favicon verified");
}

function verifyFontAssets(output) {
  const assetsDir = resolve(output, "assets");
  const assets = existsSync(assetsDir) ? readdirSync(assetsDir) : [];
  assert(assets.some((name) => /^inter-.*\.woff2$/i.test(name)), `Missing bundled Inter Variable woff2 files in ${assetsDir}`);
  assert(assets.some((name) => /^jetbrains-mono-.*\.woff2$/i.test(name)), `Missing bundled JetBrains Mono Variable woff2 files in ${assetsDir}`);
  for (const file of ["options.html", ...assets.filter((name) => name.endsWith(".css")).map((name) => join("assets", name))]) {
    const content = readFileSync(resolve(output, file), "utf8");
    assert.equal(/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(content), false, `External font CDN reference found in ${file}`);
  }
}

async function verifyBundledFonts(sessionId, { checkMono = false } = {}) {
  const loaded = await evaluate(sessionId, `(async () => {
    await document.fonts.ready;
    const bodyStyle = getComputedStyle(document.body);
    return {
      sansFont: bodyStyle.fontFamily,
      interLoaded: Array.from(document.fonts).some((f) => f.family.replaceAll('"', "") === "Inter Variable" && f.status === "loaded"),
      monoLoaded: Array.from(document.fonts).some((f) => f.family.replaceAll('"', "") === "JetBrains Mono Variable" && f.status === "loaded"),
    };
  })()`);
  assert.match(loaded.sansFont, /Inter Variable/, JSON.stringify(loaded));
  assert.equal(loaded.interLoaded, true, `Inter Variable font failed to load: ${JSON.stringify(loaded)}`);
  if (checkMono) assert.equal(loaded.monoLoaded, true, `JetBrains Mono Variable font failed to load: ${JSON.stringify(loaded)}`);
}

async function verifyDocsHeaderShell(sessionId) {
  const header = await evaluate(sessionId, `(() => {
    const el = document.querySelector("header");
    if (!el) return null;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return {
      position: style.position,
      top: style.top,
      height: rect.height,
      left: rect.left,
      right: rect.right,
      viewportWidth: document.documentElement.clientWidth,
      backdrop: style.backdropFilter || style.webkitBackdropFilter || "",
    };
  })()`);
  assert(header, "Missing options header");
  assert.equal(header.position, "sticky", JSON.stringify(header));
  assert.equal(header.top, "0px", JSON.stringify(header));
  assert(Math.abs(header.height - 56) <= 1, `Expected 56px Docs header height: ${JSON.stringify(header)}`);
  assert(Math.abs(header.left) <= 1 && Math.abs(header.right - header.viewportWidth) <= 1, `Expected full-width header: ${JSON.stringify(header)}`);
  assert.match(header.backdrop, /blur\(/, `Expected backdrop blur on Docs header: ${JSON.stringify(header)}`);
}

async function verifyHeaderLogo(sessionId) {
  const result = await evaluate(sessionId, `(() => {
    const header = document.querySelector("header");
    if (!header) return { ok: false, reason: "missing header" };
    const svg = header.querySelector("svg");
    if (!svg) return { ok: false, reason: "missing svg" };
    const norm = (s) => s?.replace(/\\s+/g, " ").trim() ?? "";
    const label = Array.from(header.querySelectorAll("span")).find((el) => !el.querySelector("svg") && norm(el.textContent) === "Cloudflare Toolkit");
    if (!label) return { ok: false, reason: "missing label" };
    const wordmark = Array.from(label.querySelectorAll("span")).find((el) => norm(el.textContent).toLowerCase() === "cloudflare");
    const badge = Array.from(label.querySelectorAll("span")).find((el) => norm(el.textContent).toLowerCase() === "toolkit");
    const badgeStyle = badge ? getComputedStyle(badge) : null;
    const svgRect = svg.getBoundingClientRect();
    const labelRect = label.getBoundingClientRect();
    return {
      ok: true,
      wordmarkTransform: wordmark ? getComputedStyle(wordmark).textTransform : null,
      badgeText: norm(badge?.textContent) || null,
      badgeTransform: badgeStyle?.textTransform ?? null,
      badgeBorderWidth: badgeStyle?.borderTopWidth ?? null,
      hasPlaceholderBar: Boolean(header.querySelector('span[aria-hidden="true"]')),
      hasInteractive: Boolean(svg.closest("a, button") || label.closest("a, button")),
      ariaHidden: svg.getAttribute("aria-hidden"),
      viewBox: svg.getAttribute("viewBox"),
      fills: Array.from(svg.querySelectorAll("path")).map((path) => path.getAttribute("fill")),
      svgWidth: svgRect.width,
      svgHeight: svgRect.height,
      beforeLabel: svgRect.right <= labelRect.left + 0.5,
      verticalDiff: Math.abs((svgRect.top + svgRect.bottom) / 2 - (labelRect.top + labelRect.bottom) / 2),
    };
  })()`);

  assert.equal(result.ok, true, `Header logo check failed: ${JSON.stringify(result)}`);
  assert.equal(result.wordmarkTransform, "uppercase", JSON.stringify(result));
  assert.equal(result.badgeText?.toLowerCase(), "toolkit", JSON.stringify(result));
  assert.equal(result.badgeTransform, "uppercase", JSON.stringify(result));
  assert.equal(result.badgeBorderWidth, "1px", JSON.stringify(result));
  assert.equal(result.hasPlaceholderBar, false, "Old vertical orange bar placeholder should be removed");
  assert.equal(result.hasInteractive, false, "Header brand block should be non-interactive");
  assert.equal(result.ariaHidden, "true");
  assert.equal(result.viewBox, "0 0 49 22");
  assert.deepEqual(result.fills, ["#FF5E1F", "#FF9911"]);
  assert(Math.abs(result.svgHeight - 20) <= 1, `Expected height ~20px: ${JSON.stringify(result)}`);
  const expectedWidth = result.svgHeight * (49 / 22);
  assert(Math.abs(result.svgWidth - expectedWidth) <= 1.2, `Expected 49:22 aspect ratio (~${expectedWidth.toFixed(1)}px): ${JSON.stringify(result)}`);
  assert(result.beforeLabel, `Logo should appear before Cloudflare Toolkit label: ${JSON.stringify(result)}`);
  assert(result.verticalDiff <= 3, `Logo should be vertically aligned with label: ${JSON.stringify(result)}`);
}

async function exerciseDashboard(output, url) {
  let first = await openDashboard(url);
  await see(first, "Set up your vault", "h1");
  for (const appearance of ["dark", "light"]) {
    await emulateAppearance(first, appearance);
    await expectAppearance(first, appearance);
  }
  await verifyExtensionIcons(output, first);
  await verifyDocsHeaderShell(first.id);
  await verifyHeaderLogo(first.id);
  const vaultCard = await evaluate(first.id, `(() => {
    const section = document.querySelector("main section");
    const cta = document.querySelector('main button[type="submit"]');
    const secStyle = getComputedStyle(section);
    const ctaStyle = getComputedStyle(cta);
    return {
      cardBg: secStyle.backgroundColor,
      cardRadius: secStyle.borderRadius,
      cardBorder: secStyle.borderTopWidth,
      ctaRadius: parseFloat(ctaStyle.borderRadius),
      ctaHeight: cta.getBoundingClientRect().height,
    };
  })()`);
  assert.equal(vaultCard.cardBg, "rgb(255, 255, 255)", JSON.stringify(vaultCard));
  assert.equal(vaultCard.cardRadius, "12px", JSON.stringify(vaultCard));
  assert.equal(vaultCard.cardBorder, "1px", JSON.stringify(vaultCard));
  assert(vaultCard.ctaRadius >= 999, `Vault CTA should be pill: ${JSON.stringify(vaultCard)}`);
  assert(Math.abs(vaultCard.ctaHeight - 40) <= 1, `Vault CTA should be 40px: ${JSON.stringify(vaultCard)}`);
  await openThemeMenu(first, "System");
  await clickElement(first, themeItems, 1);
  await expectAppearance(first, "dark");
  await openThemeMenu(first, "Dark");
  await clickElement(first, themeItems);
  await expectAppearance(first, "light");
  await fill(first, "password", password);
  await fill(first, "confirmation", password);
  await click(first, "Create vault");
  await see(first, "Domains", "h1");
  await exerciseSettingsNavigation(first);
  await exerciseTokenDetection(first);
  await exerciseReplacementTokenDetection(first);
  await connect(first, firstEmail, firstToken);
  await see(first, "Bureau", "table");
  await verifyDocsHeaderShell(first.id);
  await verifyHeaderLogo(first.id);
  await exerciseDashboardNavigation(url);
  delayOverlap = true;
  await connect(first, secondEmail, secondToken, { account: true });
  await see(first, "Loading domains");
  assert.equal(await evaluate(first.id, `${buttons(zoneA.name)}.length`), 0);
  await see(first, secondEmail, "table");
  delayOverlap = false;
  assert.equal(await evaluate(first.id, 'document.querySelectorAll("tbody tr").length'), 4);
  await exerciseRecords(first);
  await exerciseZoneExport(first);
  await exerciseCompactRecords(first);
  await exerciseBulkProxy(first);
  await exerciseBulkDelete(first);
  await exerciseRecordSearch(first);
  zoneRecords.set(zoneA.id, [original, similar, caa]);
  await click(first, "Back to domains");
  await exerciseRecordsNavigation(url);
  await exerciseRecordsRecovery(url);
  first = await exerciseDomainSort(first, url);
  first = await exerciseDomainFilters(first, url);
  await exerciseThemes(first, url);
  await exerciseDomainSearch(first);
  await click(first, "Connections");
  await removeConnectionRow(first, catalogEmailZ);
  await removeConnectionRow(first, catalogEmailA);
  await click(first, "Domains");
  await selectOption(first, "sort", "name");
  await see(first, "example.test", "table");
  await click(first, "Connections");
  await see(first, "User API Token");
  await see(first, "Account API Token");
  await click(first, "Domains");
  const backupPath = await exerciseBackupExport(first);
  await click(first, "Connections");
  discoverMore = true;
  await click(first, "Refresh domains");
  await click(first, "Domains");
  await see(first, discoveredZone.name, "table");
  await see(first, "Acme", "table");
  discoverMore = false;
  await click(first, "Refresh domains");
  await click(first, zoneA.name);
  await click(first, secondEmail, '[role="dialog"]');
  await see(first, "CAA", "table");

  first = await exerciseDomainCreation(first, url);
  await exerciseFirstDomain(first);

  const parallel = await openDashboard(url);
  await see(parallel, secondEmail, "table");
  await click(parallel, zoneA.name);
  await click(parallel, secondEmail, '[role="dialog"]');
  await see(parallel, "CAA", "table");
  await click(first, "Edit A www.example.test");
  await click(parallel, "Edit A www.example.test");
  await fill(parallel, "ttl", 900);
  await click(parallel, "Save record");
  await see(parallel, "900 s", "table");
  await fill(first, "content", "192.0.2.100");
  await click(first, "Save record");
  await see(first, "192.0.2.100", "table");
  assert.deepEqual(writes().at(-1).body, { content: "192.0.2.100" });
  assert.equal(zoneRecords.get(zoneA.id).find(({ id }) => id === original.id).ttl, 900);
  await send("Target.closeTarget", { targetId: parallel.targetId });

  await click(first, "Connections");
  denied.add(firstToken);
  await click(first, "Refresh domains");
  await see(first, "denied access", '[role="alert"]');
  await click(first, "Domains");
  await click(first, zoneA.name);
  await see(first, secondEmail, "main");
  await click(first, "Connections");
  const readsBeforeReplace = requests.length;
  await click(first, "Replace token");
  await connect(first, firstEmail, replacementToken, { replace: true });
  await eventually("replacement token used", () => requests.slice(readsBeforeReplace).some(({ token }) => token === replacementToken));
  await click(first, "Domains");
  await see(first, firstEmail, "table");
  await click(first, "Connections");
  const beforeLocalRemoval = writes().length;
  const secondRow = 'li:has(p)';
  // Select the removal button belonging to the replacement email by its row.
  const removal = await evaluate(first.id, `[...document.querySelectorAll(${JSON.stringify(secondRow)})].findIndex(li => li.textContent.includes(${JSON.stringify(firstEmail)}))`);
  await click(first, "Remove", undefined, removal);
  await see(first, firstEmail, '[role="alertdialog"]');
  await click(first, "Remove connection", '[role="alertdialog"]');
  await eventually("removal dialog closed", () => evaluate(first.id, '!document.querySelector("[role=alertdialog]")'));
  await click(first, "Domains");
  await see(first, secondEmail, "table");
  assert.equal(writes().length, beforeLocalRemoval);

  const stored = await evaluate(first.id, "chrome.storage.local.get(null)");
  assert(!JSON.stringify(stored).includes(secondToken));
  assert(!JSON.stringify(stored).includes(password));
  assert(!JSON.stringify(stored).includes(secondEmail));
  assert.deepEqual(await evaluate(first.id, "chrome.storage.sync.get(null)"), {});
  await send("Target.closeTarget", { targetId: first.targetId });
  const next = await openDashboard(url);
  const other = await openDashboard(url);
  await see(next, secondEmail, "table");
  await see(other, secondEmail, "table");
  await click(next, zoneA.name);
  await see(next, "CAA", "table");
  await click(next, "Add record");
  const beforeLock = writes().length;
  await click(other, "Lock vault");
  for (const tab of [next, other]) {
    await see(tab, "Unlock your vault", "h1");
    assert.equal(await evaluate(tab.id, "location.href"), url);
    assert.equal(await evaluate(tab.id, 'document.body.textContent.includes("second@example.test")'), false);
  }
  assert.equal(await evaluate(next.id, 'document.querySelector("[role=dialog]")'), null);
  assert.equal(writes().length, beforeLock);
  await fill(other, "password", "wrong vault password");
  await click(other, "Unlock vault");
  await see(other, "Incorrect vault password", '[role="alert"]');
  await fill(other, "password", password);
  await click(other, "Unlock vault");
  await see(next, "Domains", "h1");
  await see(next, secondEmail, "table");

  await chrome.close();
  chrome = startChrome();
  const { id } = await send("Extensions.loadUnpacked", { path: output });
  assert(url.startsWith(`chrome-extension://${id}/`));
  const restarted = await openDashboard(url);
  await see(restarted, "Unlock your vault", "h1");
  await emulateAppearance(restarted, "light");
  await expectAppearance(restarted, "dark");
  await openThemeMenu(restarted, "Dark");
  await clickElement(restarted, themeItems, 2);
  await expectAppearance(restarted, "light");
  await openThemeMenu(restarted, "Light");
  await clickElement(restarted, themeItems, 1);
  await expectAppearance(restarted, "dark");
  assert.deepEqual(await evaluate(restarted.id, "chrome.storage.session.get(null)"), {});
  await fill(restarted, "password", password);
  await click(restarted, "Unlock vault");
  await see(restarted, secondEmail, "table");
  assert.equal(await evaluate(restarted.id, 'document.querySelectorAll("tbody tr").length'), 1);
  await click(restarted, "Lock vault");
  await click(restarted, "Forgot password?");
  await click(restarted, "Cancel", '[role="alertdialog"]');
  await see(restarted, "Unlock your vault", "h1");
  await click(restarted, "Forgot password?");
  await click(restarted, "Clear vault", '[role="alertdialog"]');
  await see(restarted, "Set up your vault", "h1");
  const afterReset = await evaluate(restarted.id, "chrome.storage.local.get(null)");
  assert.equal(afterReset.toolkitVault, undefined);
  assert.equal(afterReset.toolkitTheme, "dark");
  assert.deepEqual(Object.keys(afterReset).filter((key) => key !== "toolkitDomainSort" && key !== "toolkitTheme"), []);
  console.log("overlap, replacement, local removal, encrypted storage, shared lock, password rejection, Chrome restart and vault reset");
  denied.delete(firstToken);
  return backupPath;
}

async function exerciseToolbar(output, url) {
  zoneRecords.set(zoneA.id, [original, similar, caa]);
  const extensionId = await restartWithExtension(output, url, resolve(profile, "toolbar-profile"));
  // loadUnpacked returns before the installed service worker starts listening.
  const worker = await eventually("Toolkit service worker started", async () => (await targets()).find(
    ({ type, url }) => type === "service_worker" && url.startsWith(`chrome-extension://${extensionId}/`)));
  const { sessionId } = await send("Target.attachToTarget", { targetId: worker.targetId, flatten: true });
  await eventually("Toolkit toolbar listener registered", () => evaluate(sessionId, "chrome.action.onClicked.hasListeners()"));
  await send("Target.detachFromTarget", { sessionId });
  const startPage = await eventually("start page", async () => (await targets()).find(
    ({ type, url }) => type === "page" && url.startsWith("data:")));
  const startTab = await eventually("start tab", async () => (await targets()).find(
    ({ type, url }) => type === "tab" && url.startsWith("data:")));
  const toolkitPages = async () => (await targets()).filter(
    ({ type, url: targetUrl }) => type === "page" && (targetUrl === url || targetUrl.startsWith(url + "#")));
  const launch = async (clickCount = 1) => {
    await send("Target.activateTarget", { targetId: startPage.targetId });
    await Promise.all(Array.from({ length: clickCount }, () =>
      send("Extensions.triggerAction", { id: extensionId, targetId: startTab.targetId })));
  };
  const openFromToolbar = async (clickCount) => {
    await launch(clickCount);
    const page = await eventually("a Toolkit tab opened by the toolbar", async () => (await toolkitPages())[0]);
    assert.equal((await toolkitPages()).length, 1);
    return attachDashboard(page.targetId);
  };
  const passwordFocused = `document.activeElement.matches('input[name="password"]')`;
  const unlockFromKeyboard = async (tab) => {
    await eventually("Vault password focused by toolbar", () => evaluate(tab.id, passwordFocused));
    for (const text of password) {
      await send("Input.dispatchKeyEvent", { type: "char", text }, tab.id);
    }
    await pressKey(tab.id, "Enter", 13);
    await see(tab, "Domains", "h1");
  };

  let tab = await openFromToolbar(6);
  await see(tab, "Set up your vault", "h1");
  assert.equal((await toolkitPages()).length, 1);
  await eventually("First Vault setup field focused", () => evaluate(tab.id, passwordFocused));
  await pressKey(tab.id, "Tab", 9, 8);
  assert(await evaluate(tab.id, `document.activeElement.matches('${themeTrigger}:focus-visible')`));
  await pressKey(tab.id, "ArrowDown", 40);
  await expectThemeMenu(tab, "System");
  await expectFocusedTheme(tab, "System");
  await pressKey(tab.id, "ArrowDown", 40);
  await expectFocusedTheme(tab, "Dark");
  await pressKey(tab.id, "ArrowDown", 40);
  await expectFocusedTheme(tab, "Light");
  await pressKey(tab.id, "Escape", 27);
  await expectThemeMenuClosed(tab);

  await fill(tab, "password", password);
  await fill(tab, "confirmation", password);
  await click(tab, "Create vault");
  await see(tab, "Domains", "h1");
  await click(tab, "Lock vault");
  await see(tab, "Unlock your vault", "h1");
  const cancelFocused = `document.activeElement.closest('[role="alertdialog"]') &&
    document.activeElement.textContent.trim() === "Cancel"`;
  await click(tab, "Forgot password?");
  await eventually("Vault reset dialog focused", () => evaluate(tab.id, cancelFocused));
  await launch();
  await eventually("Toolkit tab focused with reset dialog open", () => evaluate(tab.id, "document.hasFocus()"));
  assert(await evaluate(tab.id, cancelFocused));
  await pressKey(tab.id, "Tab", 9);
  await eventually("Clear vault still receives keyboard focus", () => evaluate(tab.id,
    `document.activeElement.closest('[role="alertdialog"]') && document.activeElement.textContent.trim() === "Clear vault"`));
  await pressKey(tab.id, "Tab", 9, 8);
  assert(await evaluate(tab.id, cancelFocused));
  await click(tab, "Cancel", '[role="alertdialog"]');
  await eventually("Vault reset dialog closed", () => evaluate(tab.id, `!document.querySelector('[role="alertdialog"]:not([data-closed])')`));
  assert.equal(await evaluate(tab.id, passwordFocused), false);
  await launch();
  await unlockFromKeyboard(tab);
  assert.deepEqual((await toolkitPages()).map(({ targetId }) => targetId), [tab.targetId]);

  await click(tab, "Lock vault");
  await see(tab, "Unlock your vault", "h1");
  await send("Target.closeTarget", { targetId: tab.targetId });

  tab = await openFromToolbar();
  await see(tab, "Unlock your vault", "h1");
  await unlockFromKeyboard(tab);
  await send("Target.closeTarget", { targetId: tab.targetId });

  tab = await openFromToolbar();
  await see(tab, "Domains", "h1");
  await connect(tab, firstEmail, firstToken);
  await click(tab, zoneA.name);
  await click(tab, "Edit A www.example.test");
  await see(tab, "Edit DNS record", '[role="dialog"]');
  await fill(tab, "content", "192.0.2.200");
  const recordUrl = await evaluate(tab.id, "location.href");
  await launch();
  await eventually("Toolkit tab focused again", () => evaluate(tab.id, "document.hasFocus()"));
  assert.deepEqual((await toolkitPages()).map(({ targetId }) => targetId), [tab.targetId]);
  assert.equal(await evaluate(tab.id, "location.href"), recordUrl);
  await see(tab, "Edit DNS record", '[role="dialog"]');
  assert.equal(await evaluate(tab.id, `document.querySelector('[role="dialog"] input[name="content"]').value`), "192.0.2.200");

  console.log("toolbar: Vault setup focus, keyboard unlock in new and reused tabs, dialog focus, keyboard theme menu, and preserved DNS edit");
}

try {
  const version = await send('Browser.getVersion');
  console.log(version.product);
  const output = resolve(process.env.TOOLKIT_EXTENSION_PATH ?? '.output/chrome-mv3');
  verifyFontAssets(output);
  const manifest = JSON.parse(readFileSync(resolve(output, 'manifest.json')));
  const { id: extensionId } = await send('Extensions.loadUnpacked', { path: output });
  assert.equal(manifest.options_ui?.open_in_tab, true);
  assert.equal(manifest.action?.default_popup, undefined);
  const dashboardUrl = `chrome-extension://${extensionId}/${manifest.options_ui.page}`;

  const freshRestoreOnly = process.argv.includes("--fresh-restore");
  const replaceRestoreOnly = process.argv.includes("--replace-restore");
  const passwordOnly = process.argv.includes("--vault-password");
  const dnsCacheOnly = process.argv.includes("--dns-cache");
  const removalOnly = process.argv.includes("--domain-removal");
  const toolbarOnly = process.argv.includes("--toolbar");
  const motionOnly = process.argv.includes("--motion");
  const restoreOnly = freshRestoreOnly || replaceRestoreOnly;
  const domainPauseOnly = process.argv.includes("--domain-pause");
  const runAll = !restoreOnly && !passwordOnly && !dnsCacheOnly && !motionOnly && !toolbarOnly && !domainPauseOnly && !removalOnly;
  if (runAll || restoreOnly) {
    const backupPath = restoreOnly
      ? await createToolkitBackupFixture(dashboardUrl)
      : await exerciseDashboard(output, dashboardUrl);
    if (runAll || freshRestoreOnly) await exerciseFreshBackupRestore(output, dashboardUrl, backupPath);
    if (runAll || replaceRestoreOnly) await exerciseReplaceBackup(output, dashboardUrl, backupPath);
  }
  if (runAll || dnsCacheOnly) await exerciseDnsCacheAndRefresh(output, dashboardUrl);
  if (runAll || domainPauseOnly) await exerciseDomainPause(output, dashboardUrl);
  if (runAll || removalOnly) await exerciseDomainRemoval(output, dashboardUrl);
  if (runAll || motionOnly) await exerciseAccessibleMotion(output, dashboardUrl);
  if (runAll || passwordOnly) await exerciseVaultPasswordChange(output, dashboardUrl);
  if (runAll || toolbarOnly) await exerciseToolbar(output, dashboardUrl);
} finally {
  await chrome.close();
  rmSync(profile, { recursive: true, force: true });
}
