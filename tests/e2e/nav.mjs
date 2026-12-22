// TASK-0052: one navigation across the experiences. Called from smoke.mjs with its browser,
// URL, step() and the axe source. Every page reaches every other by keyboard, aria-current marks
// the current page, focus lands on the new page's h1, and the change is announced once.
// Labels, hashes and order come from routes.ts (TASK-0063), the table main.tsx and LabsNav use;
// only each page's h1 is kept here, and a lab without one fails the import.
import "./ts-hooks.mjs";

const routes = await import("../../apps/web/src/routes.ts");
const H1 = {
  solar: /^Space Lab/,
  relativity: /Black hole up close/,
  stellar: /Life of a star/,
  stars: /Nearby stars/,
  galaxies: /Galaxy collisions/,
  wormhole: /Wormholes \(hypothetical\)/,
};
const LABS = Object.fromEntries(
  routes.LABS.map(({ id, label, hash }) => {
    if (!H1[id]) throw new Error(`nav.mjs: no h1 pattern for lab "${id}"`);
    return [id, { label, hash, h1: H1[id] }];
  }),
);
// Visits every ordered pair of labs exactly once: an Eulerian circuit of the complete directed
// graph (Hierholzer), starting and ending at the solar lab. Adding a lab extends it automatically.
function eulerTour(keys) {
  const unused = new Map(keys.map((k) => [k, keys.filter((o) => o !== k)]));
  const stack = [keys[0]];
  const tour = [];
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    const next = unused.get(top);
    if (next.length > 0) stack.push(next.shift());
    else tour.push(stack.pop());
  }
  return tour.reverse();
}
const TOUR = eulerTour(Object.keys(LABS));

export async function runNavTests({ browser, url, step, axeSource }) {
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const open = async (viewport, options = {}) => {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce", ...options });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url);
    await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
    return { context, page, errors };
  };
  const nav = (page) => page.locator('nav[aria-label="Labs"]:visible');
  const axeClean = async (page, where) => {
    await page.evaluate(axeSource);
    const ids = await page.evaluate(async () =>
      (await window.axe.run(document)).violations.map((v) => `${v.id} (${v.nodes.length})`),
    );
    assert(ids.length === 0, `axe on ${where}: ${ids.join(", ")}`);
  };
  /** Presses Tab until the visible Labs link for `label` has focus. */
  const tabTo = async (page, label) => {
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const hit = await page.evaluate((name) => {
        const el = document.activeElement;
        return (
          el instanceof HTMLAnchorElement &&
          el.closest('nav[aria-label="Labs"]') !== null &&
          el.textContent?.trim() === name
        );
      }, label);
      if (hit) return;
    }
    throw new Error(`Tab never reached the "${label}" link`);
  };
  /** After a move to `id`: h1 focused, aria-current right, title announced once. */
  const arrived = async (page, id) => {
    const lab = LABS[id];
    await page.waitForFunction(
      (source) => {
        const el = document.activeElement;
        return el?.tagName === "H1" && new RegExp(source).test(el.textContent ?? "");
      },
      lab.h1.source,
      { timeout: 15_000 },
    );
    const current = await nav(page).locator('a[aria-current="page"]').allTextContents();
    assert(
      current.length === 1 && current[0].trim() === lab.label,
      `aria-current on ${id}: ${JSON.stringify(current)}`,
    );
    const status = await nav(page).getByRole("status").innerText();
    assert(status.trim() === `${lab.label} page`, `announcement on ${id}: "${status}"`);
    assert(page.url().endsWith(lab.hash), `url ${page.url()}`);
  };

  await step("TASK-0063: routes.ts matches each hash to one lab", async () => {
    const cases = {
      "": "solar",
      "#/": "solar",
      "#/relativity": "relativity",
      "#/relativity/lensing": "relativity",
      "#/stars-life": "stellar",
      "#/stars": "stars",
      "#/stars/": "stars",
      "#/starsx": "solar",
      "#/galaxies": "galaxies",
      "#/wormhole": "wormhole",
    };
    for (const [hash, id] of Object.entries(cases))
      assert(routes.labFor(hash) === id, `${hash} -> ${routes.labFor(hash)}, expected ${id}`);
    for (const lab of routes.LABS) assert(routes.labFor(lab.hash) === lab.id, `${lab.hash}`);
  });

  await step(
    "TASK-0052: every lab reaches every other by keyboard; focus on h1; aria-current; axe",
    async () => {
      const { context, page, errors } = await open({ width: 1440, height: 900 });
      try {
        const initial = await page.evaluate(() => document.activeElement?.tagName);
        assert(initial !== "H1", "the first load moved focus to the h1");
        const axed = new Set();
        for (let i = 1; i < TOUR.length; i++) {
          const [from, to] = [TOUR[i - 1], TOUR[i]];
          await tabTo(page, LABS[to].label);
          await page.keyboard.press("Enter");
          await arrived(page, to).catch((e) => {
            throw new Error(`${from} -> ${to}: ${e.message}`);
          });
          if (!axed.has(to)) {
            if (to === "relativity")
              await page.getByRole("region", { name: /^lensing/i }).waitFor();
            await axeClean(page, to);
            axed.add(to);
          }
        }
        assert(axed.size === Object.keys(LABS).length, `axe ran on ${[...axed].join(", ")}`);
        assert(errors.length === 0, errors.join(" | "));
        console.log(
          `  nav: ${TOUR.length - 1} keyboard moves, axe clean on all ${Object.keys(LABS).length} labs at 1440 px`,
        );
      } finally {
        await context.close();
      }
    },
  );

  // TASK-0105: a click with no hover, focus or touch before it (element.click() from a script,
  // some assistive-technology activation paths) waits on the old page for the chunk (at most
  // 1 s), so React's ≥ 300 ms Suspense fallback is not shown; focus and announcement as before.
  /** Records every "Loading …" status text the page shows from now on. */
  const watchFallback = (page) =>
    page.evaluate(() => {
      window.__fallbacks = [];
      const seen = () => {
        for (const el of document.querySelectorAll('[role="status"]')) {
          const text = el.textContent ?? "";
          if (/^Loading /.test(text) && !window.__fallbacks.includes(text))
            window.__fallbacks.push(text);
        }
      };
      new MutationObserver(seen).observe(document.body, { childList: true, subtree: true });
    });
  const clickOnly = (page, hash) =>
    page.evaluate((h) => {
      const link = [...document.querySelectorAll(`nav[aria-label="Labs"] a[href="${h}"]`)].find(
        (a) => a.getClientRects().length > 0,
      );
      link.click();
    }, hash);

  await step(
    "TASK-0105: a click-only Labs link shows no loading fallback; focus on h1, announced",
    async () => {
      const { context, page, errors } = await open({ width: 1440, height: 900 });
      try {
        for (const to of ["stellar", "solar", "galaxies"]) {
          await watchFallback(page);
          await clickOnly(page, LABS[to].hash);
          await arrived(page, to);
          const shown = await page.evaluate(() => window.__fallbacks);
          assert(shown.length === 0, `to ${to}, the fallback showed: ${shown.join(" | ")}`);
        }
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "TASK-0105: a click-only Labs link whose chunk is slow navigates after at most ~1 s",
    async () => {
      const { context, page, errors } = await open({ width: 1440, height: 900 });
      try {
        await page.route(/\/StellarPage-[^/]*\.js$/, async (route) => {
          await new Promise((r) => setTimeout(r, 3000));
          await route.continue();
        });
        await watchFallback(page);
        const t0 = Date.now();
        await clickOnly(page, LABS.stellar.hash);
        await page.waitForTimeout(300);
        const early = await page.evaluate(() => window.location.hash);
        assert(early === "" || early === "#/", `the hash changed at once: ${early}`);
        await page.waitForFunction((h) => window.location.hash === h, LABS.stellar.hash, {
          timeout: 2500,
        });
        const held = Date.now() - t0;
        assert(held >= 800 && held < 2500, `navigated after ${held} ms`);
        await arrived(page, "stellar");
        const shown = await page.evaluate(() => window.__fallbacks);
        assert(shown.length === 1, `fallback after the hold: ${JSON.stringify(shown)}`);
        assert(errors.length === 0, errors.join(" | "));
        console.log(`  nav: slow chunk, hash changed after ${held} ms`);
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "TASK-0105 (WALKTHROUGH-0100 L4): back from another lab, a visible note says the run paused",
    async () => {
      const { context, page, errors } = await open({ width: 1440, height: 900 });
      try {
        const note = page.getByText(/^Paused while you were on another lab\./);
        await page.locator("#play-button").click();
        await page.getByRole("button", { name: /^\W*pause$/i }).waitFor();
        await nav(page).getByRole("link", { name: LABS.stellar.label, exact: true }).click();
        await arrived(page, "stellar");
        await nav(page).getByRole("link", { name: LABS.solar.label, exact: true }).click();
        await arrived(page, "solar");
        await note.waitFor();
        assert(await note.isVisible(), "the note is not visible");
        await page.locator("#play-button").click();
        await note.waitFor({ state: "detached" });
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "TASK-0052: 320 px Labs disclosure (Escape returns to summary), N9 budget, axe",
    async () => {
      const { context, page } = await open(
        { width: 320, height: 640 },
        { hasTouch: true, isMobile: true },
      );
      try {
        const top = await page.evaluate(
          () => document.querySelector(".viewport-frame").getBoundingClientRect().top,
        );
        assert(top < 300, `orbit view starts at y=${top} at 320×640`);
        const summary = nav(page).locator("summary");
        assert((await summary.innerText()).trim() === "Labs", "no Labs disclosure at 320 px");
        assert(
          !(await nav(page).getByRole("link").first().isVisible()),
          "links shown while closed",
        );
        await summary.focus();
        await page.keyboard.press("Enter");
        await nav(page).getByRole("link", { name: "Nearby stars" }).waitFor();
        await axeClean(page, "320 px with Labs open");
        await page.keyboard.press("Tab");
        await page.keyboard.press("Escape");
        assert(
          !(await nav(page)
            .locator("details")
            .evaluate((d) => d.open)),
          "Escape did not close",
        );
        assert(await summary.evaluate((s) => s === document.activeElement), "focus not on summary");
        await page.keyboard.press("Enter");
        await tabTo(page, "Nearby stars");
        await page.keyboard.press("Enter");
        await arrived(page, "stars");
        assert(
          (await nav(page).locator("summary").count()) === 1,
          "no disclosure on the stars page at 320 px",
        );
        await axeClean(page, "nearby stars at 320 px");
        console.log(`  nav 320×640: orbit view top y=${Math.round(top)}`);
      } finally {
        await context.close();
      }
    },
  );
}
