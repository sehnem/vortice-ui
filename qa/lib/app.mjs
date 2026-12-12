// SPDX-License-Identifier: AGPL-3.0-or-later
// One WebDriver client for the native app, shared by the journey scenarios. It drives the
// real Tauri window, Rust bridge and Python engine. The only thing it replaces is the
// operating system's file chooser, which WebDriver cannot reach.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Tauri blocks its custom-protocol IPC under automation, so every command reaches the
// shell through the webview's script-message handler. A file chooser is answered there.
const DIALOG_STUB = `
  window.__qaPaths = null;
  const handler = window.webkit.messageHandlers.ipc;
  const post = handler.postMessage.bind(handler);
  handler.postMessage = (data) => {
    const message = typeof data === "string" ? JSON.parse(data) : data;
    if (message.cmd === "plugin:dialog|open") {
      window.__TAURI_INTERNALS__.runCallback(message.callback, window.__qaPaths);
      return;
    }
    post(data);
  };
  window.__qaErrors = [];
  addEventListener("error", (e) => window.__qaErrors.push(e.message));
  addEventListener("unhandledrejection", (e) => window.__qaErrors.push(String(e.reason)));
`;

// Elements are found by what a person sees: visible text or an accessible label.
const FIND = {
  // Buttons, tabs, links and disclosure summaries by their visible name.
  control: `
    const want = arguments[0], scope = [...document.querySelectorAll('.mantine-Popover-dropdown[aria-label]')].find((e) => e.getClientRects().length > 0) || document.querySelector('.mantine-Modal-content') || document;
    const seen = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    const all = [...scope.querySelectorAll('button,[role=tab],a,summary,[role=option],[role=menuitem],.mantine-SegmentedControl-label')];
    return all.filter(seen).find((e) => (e.getAttribute('aria-label') || e.textContent).trim() === want) || null;`,
  // The input, select or textarea with this accessible name, or that a visible label belongs to.
  field: `
    const clean = (s) => s.replaceAll('*', '').trim();
    const want = arguments[0], nth = arguments[1] || 0;
    const scope = [...document.querySelectorAll('.mantine-Popover-dropdown[aria-label]')].find((e) => e.getClientRects().length > 0) || document.querySelector('.mantine-Modal-content') || document;
    const seen = (e) => e.getClientRects().length > 0;
    const named = [...scope.querySelectorAll('input,textarea,select')].filter((e) => seen(e) && e.getAttribute('aria-label') === want);
    if (named[nth]) return named[nth];
    const labels = [...scope.querySelectorAll('label')].filter((l) => seen(l) && clean(l.textContent) === want);
    const l = labels[nth];
    return l && document.getElementById(l.htmlFor);`,
};

export class App {
  constructor({ driver = process.env.QA_DRIVER ?? "http://127.0.0.1:4444", out }) {
    this.driver = driver;
    this.out = out;
    this.session = null;
    this.results = [];
  }

  async request(route, body, method = body ? "POST" : "GET") {
    const response = await fetch(this.driver + route, {
      method,
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(60_000),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const { value } = await response.json();
    if (value?.error) throw new Error(`${value.error}: ${value.message}`);
    return value;
  }
  wd = (route, body) => this.request(`/session/${this.session}/${route}`, body);
  js = (script, ...args) => this.wd("execute/sync", { script, args });
  text = () => this.js("return document.body.innerText");

  async start({ width = 1280, height = 820 } = {}) {
    await fs.mkdir(this.out, { recursive: true });
    ({ sessionId: this.session } = await this.request("/session", {
      capabilities: {
        alwaysMatch: {
          "webkitgtk:browserOptions": {
            binary: process.env.QA_BINARY ?? path.join(repo, "src-tauri/target/debug/vortice-ui"),
          },
        },
      },
    }));
    await this.waitText("Engine 0.1.0");
    await this.js(DIALOG_STUB);
    await this.wd("window/rect", { width, height });
  }
  async stop() {
    if (this.session) await this.request(`/session/${this.session}`, null, "DELETE").catch(() => {});
  }

  async wait(check, what = "condition", timeout = 30_000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (await check()) return;
      await sleep(120);
    }
    throw new Error(`Timed out waiting for ${what}. The screen shows:\n${(await this.text()).slice(0, 1500)}`);
  }
  waitText = (s, timeout) => this.wait(async () => (await this.text()).includes(s), `"${s}"`, timeout);
  waitGone = (s, timeout) => this.wait(async () => !(await this.text()).includes(s), `"${s}" to go`, timeout);
  has = async (s) => (await this.text()).includes(s);

  async shot(name) {
    await sleep(350);
    await fs.writeFile(path.join(this.out, `${name}.png`), Buffer.from(await this.wd("screenshot"), "base64"));
  }

  async reveal(el) {
    await this.js("arguments[0].scrollIntoView({block:'center',inline:'nearest'})", el);
    let previous = "";
    for (let i = 0; i < 20; i++) {
      const box = JSON.stringify(
        await this.js("const r=arguments[0].getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)", el),
      );
      if (box === previous) return;
      previous = box;
      await sleep(60);
    }
  }
  async press(el) {
    await this.reveal(el);
    for (let attempt = 0; ; attempt++) {
      try {
        await this.wd(`element/${el[ELEMENT]}/click`, {});
        return;
      } catch (error) {
        if (attempt >= 4 || !/intercepted|not interactable|stale/i.test(String(error))) throw error;
        await sleep(200);
      }
    }
  }

  async find(script, ...args) {
    let el = null;
    await this.wait(async () => (el = await this.js(script, ...args)), `element ${JSON.stringify(args)}`, 15_000);
    return el;
  }
  /** Click a button, tab, link or disclosure by its visible name. */
  async click(name) {
    console.log(`  click  ${name}`);
    await this.press(await this.find(FIND.control, name));
    await sleep(120);
  }
  canClick = async (name) => !!(await this.js(FIND.control, name));
  isDisabled = async (name) => !!(await this.js(`const e=(function(){${FIND.control}}).call(null,arguments[0]);return !!e&&(e.disabled||e.getAttribute('aria-disabled')==='true')`, name));

  /** Replace the contents of a text or number field, typing through the real handlers. */
  async fill(label, value, nth = 0) {
    console.log(`  fill   ${label} = ${value}`);
    const el = await this.find(FIND.field, label, nth);
    await this.press(el);
    // A field that is being prefilled can swallow the first keys: retype until it holds.
    for (let attempt = 0; attempt < 3; attempt++) {
      await this.js("arguments[0].focus();arguments[0].select()", el);
      // U+E003 is WebDriver's backspace: it removes the selection, also when `value` is empty.
      await this.wd(`element/${el[ELEMENT]}/value`, { text: `\uE003${value}` });
      await sleep(80);
      if ((await this.js("return arguments[0].value", el)) === `${value}`) return;
    }
  }
  value = async (label, nth = 0) => this.js(`const e=(function(){${FIND.field}}).call(null,arguments[0],arguments[1]);return e&&e.value`, label, nth);

  /** Open a dropdown and pick an option by its visible text. */
  async choose(label, option, nth = 0) {
    console.log(`  choose ${label} = ${option}`);
    const el = await this.find(FIND.field, label, nth);
    await this.press(el);
    const item = await this.find(
      `const want=arguments[0];return [...document.querySelectorAll('[role=option]')].find((e)=>e.getClientRects().length&&(e.textContent.trim()===want||e.textContent.trim().startsWith(want)))||null`,
      option,
    );
    await this.press(item);
    await sleep(120);
  }
  /** Type into a searchable dropdown, then take the option with that exact text. */
  async search(label, query, option = query, nth = 0) {
    console.log(`  search ${label} = ${option}`);
    const el = await this.find(FIND.field, label, nth);
    await this.press(el);
    await this.js("arguments[0].focus();arguments[0].select()", el);
    await this.wd(`element/${el[ELEMENT]}/value`, { text: `${query}` });
    const item = await this.find(
      `const want=arguments[0];return [...document.querySelectorAll('[role=option]')].find((e)=>e.getClientRects().length&&e.textContent.trim()===want)||null`,
      option,
    );
    await this.press(item);
    await sleep(120);
  }
  async check(label) {
    console.log(`  check  ${label}`);
    const el = await this.find(FIND.field, label);
    if (!(await this.js("return arguments[0].checked", el))) await this.press(el);
  }

  /** Answer the next file chooser with these paths, then click the control that opens it. */
  async pick(paths, opener) {
    await this.js("window.__qaPaths = arguments[0]", paths);
    await this.click(opener);
  }

  async scenario(name, run) {
    console.log(`START ${name}`);
    const started = Date.now();
    try {
      await run();
    } catch (error) {
      await this.shot(`FAIL-${name.replace(/\W+/g, "-")}`).catch(() => {});
      this.results.push({ name, ok: false, error: String(error).slice(0, 800) });
      throw error;
    }
    const seconds = (Date.now() - started) / 1000;
    this.results.push({ name, ok: true, seconds });
    console.log(`PASS  ${name} (${seconds.toFixed(1)} s)`);
  }

  async noPageErrors() {
    const errors = await this.js("return window.__qaErrors");
    if (errors.length) throw new Error(`The page reported errors: ${errors.join(" | ")}`);
  }
  async noHorizontalOverflow(where) {
    const over = await this.js("return document.documentElement.scrollWidth - innerWidth");
    if (over > 1) throw new Error(`${where}: the page is ${over}px wider than the window`);
  }
}
