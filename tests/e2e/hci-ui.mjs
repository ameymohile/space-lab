// TASK-0045: regressions for the HCI-M1b panel findings (docs/reviews/HCI-M1b.md N2-N14).
// Called from smoke.mjs with its browser, URL and step(). Each step opens a fresh page.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import "./ts-hooks.mjs";

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

/** Records commands and keeps the worker's message handler so a test can inject an event. */
const INSTRUMENT = () => {
  window.__sent = [];
  window.Worker = class extends Worker {
    set onmessage(fn) {
      window.__deliver = (data) => fn({ data });
      super.onmessage = fn;
    }
    postMessage(cmd) {
      window.__sent.push(cmd);
      super.postMessage(cmd);
    }
  };
};

export async function runHciUiTests({ browser, url, step }) {
  const open = async (viewport = { width: 1440, height: 900 }, options = {}) => {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce", ...options });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.addInitScript(INSTRUMENT);
    await page.goto(url);
    await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
    return { context, page };
  };
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const button = (page, name) => page.getByRole("button", { name });
  const live = (page) => page.locator("[aria-live=polite]").innerText();
  const waitLive = (page, re) =>
    page.waitForFunction(
      (src) => new RegExp(src).test(document.querySelector("[aria-live=polite]")?.textContent),
      re.source,
    );
  const active = (page) =>
    page.evaluate(() => {
      const el = document.activeElement;
      return { tag: el?.tagName ?? "", id: el?.id ?? "", text: el?.textContent?.trim() ?? "" };
    });
  const playTop = async (page) => (await page.locator("#play-button").boundingBox())?.y ?? NaN;
  const axeClean = async (page, where) => {
    await page.evaluate(axeSource);
    const ids = await page.evaluate(async () =>
      (await window.axe.run(document)).violations.map((v) => `${v.id} (${v.nodes.length})`),
    );
    assert(ids.length === 0, `axe in ${where}: ${ids.join(", ")}`);
  };
  const injectMerge = (page) =>
    page.evaluate(() =>
      window.__deliver({
        type: "merged",
        merges: [{ survivor: "Venus", absorbed: "Mercury", timeS: 86_400 * 12.5 }],
      }),
    );

  await step("HCI-M1b N2: arrow keys on Starting system open no dialog; Load… does", async () => {
    const { context, page } = await open();
    try {
      assert(
        (await page.locator('input[type="radio"][name="preset"]').count()) === 0,
        "preset radios still present",
      );
      const current = await page.locator(".preset-current").innerText();
      assert(/Inner System/.test(current), `current system: ${current}`);
      const load = button(page, /^Load Solar System/);
      await load.focus();
      for (const key of ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"]) {
        await page.keyboard.press(key);
      }
      assert(!(await page.getByRole("dialog").isVisible()), "an arrow key opened a dialog");
      await page.keyboard.press("Enter");
      await page.getByRole("dialog", { name: /Load Solar System/ }).waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      const f = await active(page);
      assert(/^Load Solar System/.test(f.text), `focus after Escape: ${f.tag} ${f.text}`);
    } finally {
      await context.close();
    }
  });

  await step(
    "HCI-M1b N6 + N10: Play/Pause stays put; current system readable when running",
    async () => {
      const { context, page } = await open();
      try {
        const before = await playTop(page);
        await page.locator("#play-button").click();
        await button(page, /^\W*Pause$/).waitFor();
        const running = await playTop(page);
        assert(Math.abs(running - before) < 0.5, `Play at y=${before}, Pause at y=${running}`);
        // N10: ink on amber in the running state, and the load buttons say they are unavailable.
        const ratio = await page.evaluate(() => {
          const el = document.querySelector(".preset-current");
          const rgb = (c) =>
            c
              .match(/[\d.]+/g)
              .slice(0, 3)
              .map(Number);
          const lum = ([r, g, b]) => {
            const f = (v) => {
              const s = v / 255;
              return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            };
            return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
          };
          const cs = getComputedStyle(el);
          const [a, b] = [lum(rgb(cs.color)), lum(rgb(cs.backgroundColor))].sort((x, y) => y - x);
          return (a + 0.05) / (b + 0.05);
        });
        assert(ratio >= 4.5, `current system contrast while running ${ratio.toFixed(2)}:1`);
        assert(await button(page, /^Load Solar System/).isDisabled(), "Load enabled while running");
        console.log(
          `  Play y ${before} → Pause y ${running}; current system ${ratio.toFixed(2)}:1`,
        );
        await axeClean(page, "running");
        await page.locator("#play-button").click();
        await button(page, /^\W*Play$/).waitFor();
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "HCI-M1b N5 + N6: merge notice keeps Play in place; Dismiss focuses Play",
    async () => {
      const { context, page } = await open();
      try {
        const before = await playTop(page);
        await injectMerge(page);
        await page.getByRole("heading", { name: "A merge happened in this run" }).waitFor();
        const notice = await page.locator(".merges li").innerText();
        assert(notice === "By day 12.5: Mercury hit Venus and merged into it.", notice);
        const withNotice = await playTop(page);
        assert(
          Math.abs(withNotice - before) < 0.5,
          `merge notice moved Play ${before}→${withNotice}`,
        );
        await axeClean(page, "merge notice");
        await button(page, "Dismiss the merge notice").focus();
        await page.keyboard.press("Enter");
        await page.getByRole("heading", { name: /merge/i }).waitFor({ state: "detached" });
        await page.waitForFunction(() => document.activeElement?.id === "play-button");
      } finally {
        await context.close();
      }
    },
  );

  await step("HCI-M1b N3: an empty Library name focuses the field and is announced", async () => {
    const { context, page } = await open();
    try {
      const name = page.getByLabel(/Scenario name/);
      await name.fill("");
      await button(page, "Save current experiment").click();
      await waitLive(page, /^Not saved\. Give the scenario a name/);
      let f = await active(page);
      assert(
        f.tag === "INPUT" && (await name.evaluate((el) => el === document.activeElement)),
        `focus after Save: ${f.tag}#${f.id}`,
      );
      assert((await name.getAttribute("aria-invalid")) === "true", "name not marked invalid");
      await button(page, "Export current as JSON").focus();
      await page.keyboard.press("Enter");
      await waitLive(page, /^Not exported\. Give the scenario a name/);
      f = await active(page);
      assert(f.tag === "INPUT", `focus after Export: ${f.tag}#${f.id}`);
    } finally {
      await context.close();
    }
  });

  await step(
    "HCI-M1b N7: every disclosure shows a closed/open chevron, names unchanged",
    async () => {
      const { context, page } = await open();
      try {
        const chevron = (sel) =>
          page.evaluate((s) => {
            const el = document.querySelector(s);
            const cs = getComputedStyle(el, "::before");
            return { border: cs.borderRightWidth, transform: cs.transform, text: el.textContent };
          }, sel);
        for (const [sel, text] of [
          [".compare > summary", "Compare all bodies"],
          [".diagnostics > summary", null],
          [".learn-advanced > summary", "Advanced"],
          [".learn-more > summary", null],
        ]) {
          const closed = await chevron(sel);
          assert(closed.border === "2px", `${sel}: no chevron`);
          if (text) assert(closed.text === text, `${sel}: text became ${closed.text}`);
          await page.locator(sel).click();
          const opened = await chevron(sel);
          assert(opened.transform !== closed.transform, `${sel}: chevron does not turn when open`);
        }
        await axeClean(page, "all disclosures open");
      } finally {
        await context.close();
      }
    },
  );

  await step("HCI-M1b N8: section index jumps to Library; Learn topics are folded", async () => {
    const { context, page } = await open();
    try {
      const nav = page.getByRole("navigation", { name: "Inspector sections" });
      for (const name of ["Selected body", "Build", "Learn", "Library", "Sound"]) {
        assert((await nav.getByRole("link", { name }).count()) === 1, `no ${name} link`);
      }
      assert(
        !(await page.locator(".learn").getByRole("button", { name: "Habitable zone" }).isVisible()),
        "Learn topics not folded",
      );
      // Tab stops from the top of the page to the Library name field.
      const stop = await page.evaluate(() => {
        const all = [
          ...document.querySelectorAll(
            "a[href], button:not([disabled]), input:not([disabled]), select, summary, [tabindex]:not([tabindex='-1'])",
          ),
        ].filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);
        const name = document.querySelector(".library input.field");
        return { at: all.indexOf(name) + 1, of: all.length };
      });
      console.log(`  Library name field is tab stop ${stop.at} of ${stop.of}`);
      await nav.getByRole("link", { name: "Library" }).click();
      await page.waitForFunction(() => document.activeElement?.id === "library-heading");
      const inView = await page.evaluate(() => {
        const r = document.getElementById("library-heading").getBoundingClientRect();
        return r.top >= 0 && r.bottom <= innerHeight;
      });
      assert(inView, "Library heading not scrolled into view");
      await nav.getByRole("link", { name: "Sound" }).focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.activeElement?.id === "sound-heading");
    } finally {
      await context.close();
    }
  });

  await step(
    "HCI-M1b N9 + N11: 320 px shows the orbit first; mass tagged as input, summary as simulated",
    async () => {
      const { context, page } = await open(
        { width: 320, height: 640 },
        { hasTouch: true, isMobile: true },
      );
      try {
        // N9: the orbit view starts on the first screen; labels fold; no text separators.
        const top = await page.evaluate(
          () => document.querySelector(".viewport-frame").getBoundingClientRect().top,
        );
        assert(top < 300, `orbit view starts at y=${top} at 320×640`);
        const labels = page.getByText("Model labels", { exact: true });
        await labels.click();
        // TASK-0109: plain label first (the technical one is in its Help).
        await page
          .getByRole("list", { name: "Model labels" })
          .getByText(/^Planets start on perfect circles/)
          .waitFor();
        const dots = await page.evaluate(() =>
          [...document.querySelectorAll(".mode-labels li")].some((li) =>
            getComputedStyle(li, "::before").content.includes("·"),
          ),
        );
        assert(!dots, "text separators in the mode labels");
        assert(await page.getByText("Visual exaggeration").first().isVisible(), "size tag hidden");
        const presets = await page.locator(".narrow-presets").boundingBox();
        const play = await page.locator("#play-button").boundingBox();
        assert(presets && play && presets.y > play.y, "starting systems not after the transport");
        console.log(`  320×640: orbit view top y=${Math.round(top)}`);
        await page.getByText("Compare all bodies", { exact: true }).click();
        const caption = await page.locator(".compare-table caption").innerText();
        assert(/Mass is the starting input/.test(caption), `caption: ${caption}`);
        assert(!/^Simulated values/m.test(caption), "caption still calls every column simulated");
        const summary = await page.locator(".transport-selection").innerText();
        assert(/\(simulated\)/.test(summary), `transport summary: ${summary}`);
        await axeClean(page, "320 px");
      } finally {
        await context.close();
      }
    },
  );

  await step("HCI-M1b N12: Running at names the pending rate, with day pluralised", async () => {
    const { reducer, initialState, rateText } = await import("../../apps/web/src/ui/useSim.ts");
    assert(rateText(1) === "1 simulated day per second", rateText(1));
    assert(rateText(20) === "20 simulated days per second", rateText(20));
    const snap = { elapsedS: 0, preset: 0, bodies: [], epochJdTdb: null };
    let s = { ...initialState, phase: "paused", snapshot: snap, rate: 20 };
    s = reducer(s, { type: "transport", action: "play" });
    s = reducer(s, { type: "rate", rate: 1 });
    assert(s.announcement.text === "Rate set to 1 simulated day per second.", s.announcement.text);
    // The worker confirms Play with a snapshot that still carries the old rate.
    s = reducer(s, {
      type: "event",
      event: { type: "snapshot", snapshot: snap, running: true, rate: 20 },
    });
    assert(
      s.announcement.text === "Running at 1 simulated day per second.",
      `stale rate announced: ${s.announcement.text}`,
    );
  });

  await step(
    "HCI-M1b N13: the mass label's lower bound is the × 0.1 value, and typing it applies",
    async () => {
      const { context, page } = await open();
      try {
        await page.locator("#mass-trigger").click();
        const label = await page
          .locator("label", { hasText: /New starting mass in kg/ })
          .innerText();
        const m = /from (\S+) to (\S+)/.exec(label);
        assert(m, `label: ${label}`);
        await page.getByRole("button", { name: /^× 0\.1$/ }).click();
        const field = page.getByLabel(/New starting mass in kg/);
        const chip = await field.inputValue();
        assert(chip === m[1], `label says from ${m[1]}, × 0.1 fills ${chip}`);
        await field.fill(m[1]); // typed, so the exact chip value is not used
        await button(page, /^Apply/).click();
        await page.locator("#mass-trigger").waitFor();
        const sent = await page.evaluate(() =>
          window.__sent.filter((c) => c.type === "setMass").at(-1),
        );
        assert(sent && sent.massKg > 5.97e23 && sent.massKg < 5.973e23, `sent ${sent?.massKg}`);
      } finally {
        await context.close();
      }
    },
  );

  await step("HCI-M1b N14: the restore banner is announced with the ready message", async () => {
    const { context, page } = await open();
    try {
      await page.locator("#body-Mercury").check();
      await button(page, /^Remove Mercury…/).click();
      await button(page, /Remove Mercury and restart/).click();
      await waitLive(page, /Mercury removed/);
      await page.waitForTimeout(300); // autosave is asynchronous (IndexedDB)
      await page.reload();
      await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
      await button(page, "Restore last session").waitFor();
      await waitLive(page, /A previous session can be restored/);
      console.log(`  said: ${await live(page)}`);
    } finally {
      await context.close();
    }
  });

  await step(
    "HCI-M1b N4: Empty space is described honestly in the dialog and mode bar",
    async () => {
      const { context, page } = await open();
      try {
        await button(page, "Load Empty space…").click();
        const dialog = page.getByRole("dialog", { name: "Load Empty space?" });
        const copy = await dialog.innerText();
        assert(
          /Starts with no bodies/.test(copy) && !/circular orbits/.test(copy),
          `dialog: ${copy}`,
        );
        await button(page, "Load and restart").click();
        await page.getByRole("heading", { name: "Empty space", level: 2 }).waitFor();
        const modes = await page.getByRole("list", { name: "Model and view labels" }).innerText();
        assert(/Empty system, no bodies yet/.test(modes), `mode bar: ${modes}`);
        assert(
          !/Planets start on perfect circles|made-up places/.test(modes),
          `mode bar: ${modes}`,
        );
        assert(/Empty space/.test(await page.locator(".preset-current").innerText()), "current");
        await axeClean(page, "Empty space");
      } finally {
        await context.close();
      }
    },
  );
}
