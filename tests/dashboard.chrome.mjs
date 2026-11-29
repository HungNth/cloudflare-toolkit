import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Use a disposable Chrome profile and intercept Cloudflare at the HTTP boundary.
const profile = mkdtempSync('/tmp/toolkit-dns-profile.');
function startChrome() {
  const chrome = spawn(process.env.TOOLKIT_CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    ...(process.env.TOOLKIT_HEADED ? [] : ['--headless']),
    '--host-resolver-rules=MAP api.cloudflare.com ~NOTFOUND',
    '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'data:text/html,Toolkit%20test%20tab',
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

async function pressKey(session, key, windowsVirtualKeyCode) {
  await send('Input.dispatchKeyEvent', {
    type: key === 'Enter' ? 'keyDown' : 'rawKeyDown',
    key, code: key, windowsVirtualKeyCode,
    ...(key === 'Enter' ? { text: '\r' } : {}),
  }, session);
  if (key !== 'Enter') await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode }, session);
}

const zoneA = { id: "zone-a", name: "example.test", account: { id: "a", name: "Acme" } };
const zoneB = { id: "zone-b", name: "example.test", account: { id: "b", name: "Bureau" } };
const zoneEmpty = { id: "zone-empty", name: "empty.test", account: zoneA.account };
const zoneDenied = { id: "zone-denied", name: "denied.test", account: zoneA.account };
const firstToken = "toolkit-test-first-token";
const secondToken = "toolkit-test-second-token";
const replacementToken = "toolkit-test-replacement-token";
const firstEmail = "first@example.test";
const secondEmail = "second@example.test";
const password = "toolkit test vault password";
const denied = new Set();
let delayOverlap = false;
const requests = [];
const caa = { id: "caa", type: "CAA", name: zoneA.name, data: { tag: "issue", value: "issuer.test" }, ttl: 60 };
const original = { id: "original", type: "A", name: "www.example.test", content: "192.0.2.1", ttl: 300, proxiable: true, proxied: false, comment: "keep me" };
const similar = { ...original, id: "similar", content: "192.0.2.2" };
const zoneRecords = new Map([
  [zoneA.id, [original, similar, caa]],
  [zoneB.id, [{ ...original, id: "bureau-a", content: "198.51.100.1" }]],
  [zoneEmpty.id, []],
]);

function cloudflare(request) {
  const { method, headers, url } = request;
  const token = Object.entries(headers).find(([name]) => name.toLowerCase() === "authorization")?.[1].replace(/^Bearer /, "");
  const { pathname, searchParams } = new URL(url);
  const page = Number(searchParams.get("page") ?? 1);
  const body = request.postData ? JSON.parse(request.postData) : undefined;
  requests.push({ method, pathname, token, body, page });
  if (denied.has(token)) return { status: 401 };
  if (pathname === "/client/v4/zones") {
    const pages = token === firstToken ? [[zoneA], [zoneB, zoneEmpty, zoneDenied]]
      : token === secondToken ? [[zoneA]] : token === replacementToken ? [[zoneA]] : [];
    return { result: pages[page - 1] ?? [], total: pages.length };
  }

  const match = pathname.match(/^\/client\/v4\/zones\/([^/]+)\/dns_records(?:\/([^/]+))?$/);
  assert(match, pathname);
  const [, zoneId, recordId] = match;
  assert([firstToken, secondToken, replacementToken].includes(token));
  if (token !== firstToken && zoneId !== zoneA.id) return { status: 403 };
  if (zoneId === zoneDenied.id) return { status: 403 };
  const records = zoneRecords.get(zoneId);
  assert(records, zoneId);
  if (method === "GET") return { result: records.slice((page - 1) * 2, page * 2), total: Math.ceil(records.length / 2) };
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
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  chrome.events.set(sessionId, async ({ requestId, request }) => {
    const { status = 200, result, total } = cloudflare(request);
    if (delayOverlap && request.url.endsWith("/zones?page=1") &&
        Object.values(request.headers).includes(`Bearer ${secondToken}`)) await delay(700);
    const envelope = status === 200
      ? { success: true, result, ...(total != null && { result_info: { total_pages: total } }) }
      : { success: false, errors: [{ code: 10000, message: "This vendor message should stay hidden" }] };
    await send("Fetch.fulfillRequest", {
      requestId, responseCode: status,
      responseHeaders: [{ name: "Content-Type", value: "application/json" }],
      body: Buffer.from(JSON.stringify(envelope)).toString("base64"),
    }, sessionId);
  });
  await send("Fetch.enable", { patterns: [{ urlPattern: "https://api.cloudflare.com/*" }] }, sessionId);
  await send("Page.navigate", { url }, sessionId);
  return { targetId, id: sessionId };
}

function buttons(label, scope) {
  return `Array.from(document.querySelectorAll(${JSON.stringify(scope ? scope + " button" : "button")})).filter(button =>
    !button.disabled && (button.getAttribute("aria-label") ?? button.textContent.trim()) === ${JSON.stringify(label)})`;
}

async function click(tab, label, scope, index = 0) {
  const point = await eventually(label, () => evaluate(tab.id, `(() => {
    const node = ${buttons(label, scope)}[${index}];
    if (!node) return null;
    node.scrollIntoView({ block: "center", inline: "center" });
    const box = node.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  })()`));
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, button: "left", clickCount: 1, ...point }, tab.id);
  }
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

async function connect(tab, email, token, replace = false) {
  if (!replace) {
    await click(tab, "Add connection");
    await fill(tab, "email", email);
  }
  await fill(tab, "token", token);
  await click(tab, replace ? "Replace token" : "Save connection", '[role="dialog"]');
}

function writes() {
  return requests.filter(({ method }) => method !== "GET");
}

async function exerciseRecords(tab) {
  await click(tab, zoneDenied.name);
  await see(tab, "denied access", '[role="alert"]');
  await click(tab, "Retry");
  await see(tab, "denied access", '[role="alert"]');
  await click(tab, "Back to domains");
  await click(tab, zoneEmpty.name);
  await see(tab, "No DNS records in this domain");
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
  assert.equal(await evaluate(tab.id, 'document.querySelector("table").querySelector("[aria-label*=CAA]")'), null);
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
    if (type === "A") {
      await evaluate(tab.id, 'document.querySelector("input[type=checkbox]").click()');
      await see(tab, "TTL is Auto");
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
    }

    await click(tab, `Edit ${type} ${name}`, undefined, recordIndex);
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
  console.log("DNS read, pagination, correct account and connection, rejected write and delete, five CRUD types, keyboard cancel and confirm");
}

async function exerciseDashboard(output, url) {
  const first = await openDashboard(url);
  await see(first, "Set up your vault", "h1");
  await fill(first, "password", password);
  await fill(first, "confirmation", password);
  await click(first, "Create vault");
  await connect(first, firstEmail, firstToken);
  await see(first, "Bureau", "table");
  delayOverlap = true;
  await connect(first, secondEmail, secondToken);
  await see(first, "Loading domains");
  assert.equal(await evaluate(first.id, `${buttons(zoneA.name)}.length`), 0);
  await see(first, secondEmail, "table");
  delayOverlap = false;
  assert.equal(await evaluate(first.id, 'document.querySelectorAll("tbody tr").length'), 4);
  await exerciseRecords(first);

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
  await connect(first, firstEmail, replacementToken, true);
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
    assert.equal(await evaluate(tab.id, 'document.body.textContent.includes("second@example.test")'), false);
  }
  assert.equal(await evaluate(next.id, 'document.querySelector("[role=dialog]")'), null);
  assert.equal(writes().length, beforeLock);
  await fill(other, "password", "wrong vault password");
  await click(other, "Unlock vault");
  await see(other, "Incorrect vault password", '[role="alert"]');
  await fill(other, "password", password);
  await click(other, "Unlock vault");
  await see(next, secondEmail, "table");

  await chrome.close();
  chrome = startChrome();
  const { id } = await send("Extensions.loadUnpacked", { path: output });
  assert(url.startsWith(`chrome-extension://${id}/`));
  const restarted = await openDashboard(url);
  await see(restarted, "Unlock your vault", "h1");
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
  assert.deepEqual(await evaluate(restarted.id, "chrome.storage.local.get(null)"), {});
  console.log("overlap, replacement, local removal, encrypted storage, shared lock, password rejection, Chrome restart and vault reset");
}

try {
  const version = await send('Browser.getVersion');
  console.log(version.product);
  const output = resolve('.output/chrome-mv3');
  const manifest = JSON.parse(readFileSync(resolve(output, 'manifest.json')));
  const { id: extensionId } = await send('Extensions.loadUnpacked', { path: output });
  const popupUrl = `chrome-extension://${extensionId}/${manifest.action.default_popup}`;
  const { targetId } = await eventually('main page', async () => (await targets()).find(target => target.type === 'page' && target.url.startsWith('data:')));
  const { targetId: tabTargetId } = await eventually('main tab', async () => (await targets()).find(target => target.type === 'tab' && target.url.startsWith('data:')));
  assert.equal(manifest.options_ui?.open_in_tab, true);
  const dashboardUrl = `chrome-extension://${extensionId}/${manifest.options_ui.page}`;

  for (const method of ['keyboard', 'mouse']) {
    await send('Target.activateTarget', { targetId });
    await send('Extensions.triggerAction', { id: extensionId, targetId: tabTargetId });
    const popup = await eventually('the real toolbar popup', async () => (await targets()).find(target => target.url === popupUrl));
    const { sessionId } = await send('Target.attachToTarget', { targetId: popup.targetId, flatten: true });
    await send('Runtime.enable', {}, sessionId);
    const action = 'document.querySelector(\'button[type="button"]\')';
    const details = await eventually('the rendered dashboard action', () => evaluate(sessionId, `(() => {
      const link = ${action};
      if (!link) return null;
      const style = getComputedStyle(link);
      const box = link.getBoundingClientRect();
      return { text: link.textContent.trim(),
        fg: style.color, bg: style.backgroundColor, radius: style.borderRadius, border: style.borderColor,
        popupBg: getComputedStyle(document.querySelector('main')).backgroundColor,
        h: box.height, x: box.x + box.width / 2, y: box.y + box.height / 2 };
    })()`));
    assert.equal(details.text, 'Open Cloudflare Toolkit');
    assert.equal(details.bg, 'rgb(255, 94, 31)');
    assert.equal(details.fg, 'rgb(23, 23, 23)');
    assert.equal(details.popupBg, 'rgb(249, 247, 246)');
    assert.equal(details.radius, '8px');
    assert.equal(details.border, 'rgb(23, 23, 23)');
    assert(details.h >= 44, JSON.stringify(details));

    if (method === 'keyboard') {
      await pressKey(sessionId, 'Tab', 9);
      const focus = await evaluate(sessionId, `(() => {
        const link = ${action};
        const style = getComputedStyle(link);
        return { focused: document.activeElement === link && link.matches(':focus-visible'),
          width: style.outlineWidth, offset: style.outlineOffset, color: style.outlineColor,
          style: style.outlineStyle };
      })()`);
      assert.deepEqual(focus, { focused: true, width: '2px', offset: '2px', color: 'rgb(23, 23, 23)', style: 'solid' });
      await pressKey(sessionId, 'Enter', 13);
    } else {
      const { x, y } = details;
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, sessionId);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', x, y, clickCount: 1 }, sessionId);
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', x, y, clickCount: 1 }, sessionId);
    }

    const opened = await eventually('a new Toolkit options tab', async () => (await targets()).find(target =>
      target.type === 'page' && target.targetId !== targetId && target.url.startsWith(dashboardUrl)
    ));
    console.log(`${method}: toolbar popup opened, Toolkit opened in a new tab`);
    assert((await targets()).some(target => target.targetId === targetId && target.url.startsWith('data:')));
    await send('Target.closeTarget', { targetId: opened.targetId });
    const existingPopup = (await targets()).find(target => target.targetId === popup.targetId);
    if (existingPopup) await send('Target.closeTarget', { targetId: popup.targetId });
  }
  await exerciseDashboard(output, dashboardUrl);
} finally {
  await chrome.close();
  rmSync(profile, { recursive: true, force: true });
}
