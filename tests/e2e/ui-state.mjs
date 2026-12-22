// UI state regressions for the M1a review (docs/reviews/M1a.md #1-3, #5, #7, #8, #11 and
// docs/reviews/HCI-M1a.md F1, F2, F7). Called from smoke.mjs with its browser, URL and step().
//
// Delay injection follows the reviewer's probes (docs/tasks/TASK-0013-review-m1a.md): a Worker
// subclass installed before page scripts records every command and event and can defer event
// delivery. Delays preserve the worker's message order; they only widen the gaps between events.

const INSTRUMENT = () => {
  window.__sent = [];
  window.__events = [];
  window.__delay = () => 0;
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args);
      window.__worker = this;
    }
    set onmessage(fn) {
      // TASK-0066: one FIFO queue and one timer. A timer per event (the old form) could fire out
      // of order: delays from a coarsened performance.now() are truncated to whole ms, so an edit
      // reply and its snapshot arriving < 1 ms apart could swap. The snapshot then found the edit
      // unacknowledged, and the paused worker never sent another (a stuck "pending" edit).
      const queue = [];
      let timer = null;
      const pump = () => {
        timer = null;
        while (queue.length > 0 && queue[0].due <= performance.now()) fn(queue.shift().e);
        if (queue.length > 0) timer = setTimeout(pump, queue[0].due - performance.now());
      };
      super.onmessage = (e) => {
        window.__events.push(e.data);
        const ms = window.__delay(e.data);
        if (!ms && queue.length === 0) return fn(e);
        // Keep order: never deliver before an earlier, still-delayed event.
        queue.push({ e, due: Math.max(performance.now() + ms, queue.at(-1)?.due ?? 0) });
        if (timer === null) timer = setTimeout(pump, queue[0].due - performance.now());
      };
    }
    postMessage(cmd) {
      window.__sent.push(cmd);
      super.postMessage(cmd);
    }
  };
};

export async function runUiStateTests({ browser, url, step }) {
  const open = async (viewport = { width: 1440, height: 900 }) => {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.addInitScript(INSTRUMENT);
    return { context, page };
  };
  const ready = (page) => page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
  const button = (page, name) => page.getByRole("button", { name });
  const days = async (page) =>
    Number((await page.locator(".clock-days > .num").innerText()).replaceAll(",", ""));
  const focusId = (page) =>
    page.evaluate(() => `${document.activeElement?.tagName}#${document.activeElement?.id ?? ""}`);
  const lastSent = (page, type) =>
    page.evaluate((t) => window.__sent.filter((c) => c.type === t).at(-1) ?? null, type);
  const catalog = (page, name) =>
    page.evaluate(
      (n) =>
        window.__events
          .filter((e) => e.type === "snapshot")
          .at(-1)
          ?.snapshot.bodies.find((b) => b.name === n)?.catalogMassKg ?? null,
      name,
    );
  const massText = async (page, name) => {
    await page.locator(`#body-${name}`).check();
    return page.locator(".fact dd").first().innerText();
  };
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };

  await step("M1a #1: an edit after a delayed removal reaches the intended body", async () => {
    const { context, page } = await open();
    try {
      await page.goto(url);
      await ready(page);
      // Every event after the first successful edit arrives 2 s late.
      await page.evaluate(() => {
        let late = false;
        window.__delay = (e) => {
          const ms = late ? 2000 : 0;
          if (e.type === "edit" && e.ok) late = true;
          return ms;
        };
      });
      await page.locator("#body-Mercury").check();
      await button(page, /^Remove Mercury…/).click();
      await button(page, /Remove Mercury and restart/).click();
      await page.locator("#body-Venus").check();
      const trigger = button(page, /Change Venus's starting mass/);
      assert(await trigger.isDisabled(), "mass edit enabled while the removal is still pending");
      await trigger.waitFor({ state: "visible" });
      await page.locator("#mass-trigger:enabled").waitFor({ timeout: 6000 });
      assert((await page.locator("#body-Mercury").count()) === 0, "Mercury still listed");
      const venusKg = await catalog(page, "Venus");
      await trigger.click();
      await button(page, /^× 2$/).click();
      await button(page, /Apply and restart/).click();
      const sent = await lastSent(page, "setMass");
      assert(sent?.index === 1, `setMass index ${sent?.index}, expected 1 (Venus after removal)`);
      assert(sent?.massKg === 2 * venusKg, `sent ${sent?.massKg}, expected exactly ${2 * venusKg}`);
      await page.locator("#mass-trigger:enabled").waitFor({ timeout: 6000 });
      const focus = await focusId(page);
      assert(focus === "BUTTON#mass-trigger", `focus after Apply was ${focus}`);
      const venus = await massText(page, "Venus");
      const earth = await massText(page, "Earth");
      assert(/9\.735/.test(venus), `Venus shows ${venus}`);
      assert(/5\.972/.test(earth), `Earth changed: ${earth}`);
    } finally {
      await context.close();
    }
  });

  await step("M1a #1/#8: delayed add and reset commit selection and focus together", async () => {
    const { context, page } = await open();
    try {
      await page.goto(url);
      await ready(page);
      await page.evaluate(() => {
        window.__delay = (e) => (e.type === "snapshot" && !e.running ? 800 : 0);
      });
      await page.getByLabel(/Orbit radius in AU/).fill("1.3");
      await page.getByLabel(/Mass in Earth masses/).fill("2");
      await button(page, /Add Nova and restart/).click();
      assert(
        await page.locator("#mass-trigger").isDisabled(),
        "mass edit enabled before Nova's snapshot arrived",
      );
      await page.locator("#body-Nova").waitFor();
      await page.locator("#body-heading", { hasText: "Nova" }).waitFor();
      await page.waitForFunction(() => document.activeElement?.id === "body-Nova");
      await button(page, "Reset to the starting system…").click();
      await button(page, "Reset and restart").click();
      await page.locator("#body-Nova").waitFor({ state: "detached" });
      await page.waitForFunction(() => document.activeElement?.id === "body-heading");
    } finally {
      await context.close();
    }
  });

  await step("M1a #2: rapid Play/Pause/Play stays consistent with the worker", async () => {
    const { context, page } = await open();
    try {
      await page.goto(url);
      await ready(page);
      await page.evaluate(() => {
        window.__delay = () => 250;
      });
      const play = page.locator("#play-button");
      await play.click();
      await page.waitForTimeout(450);
      await play.click();
      await play.click();
      await page.waitForTimeout(1500);
      const label = (await play.innerText()).trim();
      const a = await days(page);
      await page.waitForTimeout(600);
      const b = await days(page);
      const running = await page.evaluate(
        () => window.__events.filter((e) => e.type === "snapshot").at(-1)?.running,
      );
      if (/Pause$/.test(label))
        assert(running && b > a, `shows Pause but worker running=${running}, ${a} -> ${b}`);
      else if (/Play$/.test(label))
        assert(!running && a === b, `shows Play but worker running=${running}, ${a} -> ${b}`);
      else throw new Error(`transport did not settle: "${label}"`);
      assert(
        (await page.locator("#mass-trigger").isDisabled()) === Boolean(running),
        "edit availability disagrees with the worker",
      );
    } finally {
      await context.close();
    }
  });

  await step(
    "M1a #2: a paused rate change followed at once by Play runs at that rate",
    async () => {
      const { context, page } = await open();
      try {
        await page.goto(url);
        await ready(page);
        await page.evaluate(() => {
          window.__delay = () => 250;
        });
        await page.getByText("60 days/s", { exact: true }).click();
        await page.locator("#play-button").click();
        await page.getByRole("button", { name: /Pause$/ }).waitFor();
        await page.waitForTimeout(400);
        const state = await page.evaluate(() => {
          const s = window.__events.filter((e) => e.type === "snapshot").at(-1);
          return { running: s?.running, rate: s?.rate };
        });
        assert(state.running && state.rate === 60, `worker ${JSON.stringify(state)}`);
        assert(
          await page.locator('[name=rate][value="60"]').isChecked(),
          "rate radio does not show 60",
        );
        await page.locator("#play-button").click();
        await page.getByRole("button", { name: /Play$/ }).waitFor();
      } finally {
        await context.close();
      }
    },
  );

  await step("M1a #3: startup failure offers Retry and recovers with focus on Play", async () => {
    const { context, page } = await open();
    try {
      await page.route("**/lab.wasm", (r) => r.fulfill({ status: 404 }), { times: 1 });
      await page.goto(url);
      await button(page, /^Retry$/).click();
      await ready(page);
      await page.waitForFunction(() => document.activeElement?.id === "play-button");
    } finally {
      await context.close();
    }
  });

  await step("M1a #3: a fatal error after load keeps one Retry and marks data stale", async () => {
    const { context, page } = await open();
    try {
      await page.goto(url);
      await ready(page);
      await page.evaluate(() => {
        window.__worker.terminate();
        window.__worker.dispatchEvent(new Event("error"));
      });
      await page.getByText("The simulation engine stopped", { exact: true }).waitFor();
      assert((await button(page, /^Retry$/).count()) === 1, "expected exactly one Retry");
      await page.locator(".stale-note").waitFor();
      await button(page, /^Retry$/).click();
      await ready(page);
      assert((await page.locator(".stale-note").count()) === 0, "still marked stale");
      await page.waitForFunction(() => document.activeElement?.id === "play-button");
    } finally {
      await context.close();
    }
  });

  await step(
    "M1a #3: a fatal error during an edit settles it and Retry restores editing",
    async () => {
      const { context, page } = await open();
      try {
        await page.goto(url);
        await ready(page);
        await page.evaluate(() => {
          window.__delay = (e) => (e.type === "edit" ? 3000 : 0);
        });
        await button(page, /Change Earth's starting mass/).click();
        await button(page, /^× 2$/).click();
        await button(page, /Apply and restart/).click();
        await page.evaluate(() => {
          window.__delay = () => 0;
          window.__worker.terminate();
          window.__worker.dispatchEvent(new Event("error"));
        });
        await page.getByText("The simulation engine stopped", { exact: true }).waitFor();
        assert((await button(page, /^Retry$/).count()) === 1, "expected exactly one Retry");
        await button(page, /^Retry$/).click();
        await ready(page);
        // The draft survives; the edit can now be applied.
        await page
          .locator("#mass-trigger")
          .or(button(page, /Apply and restart/))
          .first()
          .waitFor();
        if (await button(page, /Apply and restart/).count())
          await button(page, /Apply and restart/).click();
        else {
          await page.locator("#mass-trigger").click();
          await button(page, /^× 2$/).click();
          await button(page, /Apply and restart/).click();
        }
        await page.locator("#mass-trigger:enabled").waitFor();
        assert(/1\.194/.test(await massText(page, "Earth")), "Earth ×2 not applied after Retry");
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "M1a #5/#7, F2, F7: exact values, strict ranges, announced errors, Escape",
    async () => {
      const { context, page } = await open();
      try {
        await page.goto(url);
        await ready(page);
        const live = page.locator('p.sr-only[aria-live="polite"]');
        // Out-of-range orbit is rejected in the learner's units, not snapped into range.
        await page.getByLabel(/Orbit radius in AU/).fill("2.0001");
        await button(page, /Add Nova and restart/).click();
        assert((await lastSent(page, "addPlanet")) === null, "2.0001 AU was sent");
        assert(/Not applied/.test(await live.innerText()), "orbit error not announced");
        // Bounded, linear-time parsing of long drafts.
        const field = page.getByLabel(/Orbit radius in AU/);
        assert((await field.getAttribute("maxlength")) === "32", "orbit field has no maxlength");
        // Escape cancels; drafts survive a selection change.
        await button(page, /Change Earth's starting mass/).click();
        const mass = page.getByLabel(/New starting mass in kg/);
        await mass.fill("1e25");
        await page.locator("#body-Mars").check();
        await page.locator("#body-Earth").check();
        assert((await mass.inputValue()) === "1e25", "draft lost after switching bodies");
        await mass.focus();
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => document.activeElement?.id === "mass-trigger");
        // Invalid mass is announced and leaves the run untouched.
        await page.locator("#mass-trigger").click();
        await page.getByLabel(/New starting mass in kg/).fill("1e30");
        await button(page, /Apply and restart/).click();
        assert(/Not applied\. Enter a mass from/.test(await live.innerText()), "mass error silent");
        assert((await lastSent(page, "setMass")) === null, "invalid mass was sent");
        // Preset values are sent exactly.
        const earthKg = await catalog(page, "Earth");
        await button(page, /^× 2$/).click();
        await button(page, /Apply and restart/).click();
        const sent = await lastSent(page, "setMass");
        assert(sent?.massKg === 2 * earthKg, `sent ${sent?.massKg}, expected ${2 * earthKg}`);
        await page.waitForFunction(() => document.activeElement?.id === "mass-trigger");
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "v1.2 presets: load the Solar System, date shows 2026-01-01, play, reset",
    async () => {
      const { context, page } = await open();
      try {
        await page.goto(url);
        await ready(page);
        await button(page, /^Load Solar System/).click();
        await page.getByRole("dialog").waitFor();
        await button(page, "Load and restart").click();
        const bodies = page.getByRole("group", { name: /^Bodies$/ }).getByRole("radio");
        await page.waitForFunction(
          () => document.querySelectorAll('.picker input[type="radio"]').length === 11,
        );
        assert((await bodies.count()) === 11, `listed ${await bodies.count()} bodies`);
        await page.locator("#body-Pluto").waitFor();
        const date = page.locator(".clock-date");
        assert(/2026-01-01 00:00 TDB/.test(await date.innerText()), await date.innerText());
        // TASK-0109: plain label first; the DE441 label is behind its Help.
        assert(
          await page.getByText(/NASA JPL's data put every body on 2026-01-01/).isVisible(),
          "epoch label missing",
        );
        await page.waitForFunction(() => document.activeElement?.id === "body-heading");
        await page.getByRole("button", { name: "Help about the starting positions" }).click();
        assert(
          await page.getByText(/JPL Horizons DE441 vectors at 2026-01-01 TDB/).isVisible(),
          "epoch technical label missing from Help",
        );
        await page.locator("#body-Jupiter").check();
        assert(await page.getByText("System mass", { exact: true }).isVisible(), "no system tag");
        await page.locator("#play-button").click();
        await page.getByRole("button", { name: /Pause$/ }).waitFor();
        await page.waitForTimeout(1000);
        await page.locator("#play-button").click();
        await page.getByRole("button", { name: /Play$/ }).waitFor();
        assert((await days(page)) > 0, "no simulated time elapsed");
        assert(!/2026-01-01 00:00/.test(await date.innerText()), "date did not advance");
        await button(page, /^Reset to the starting system/).click();
        if (await page.getByRole("dialog").isVisible())
          await button(page, "Reset and restart").click();
        await page.waitForFunction(() =>
          /^0\.0$/.test(document.querySelector(".clock-days > .num")?.textContent ?? ""),
        );
        assert((await bodies.count()) === 11, "reset left the Solar System preset");
        assert(/2026-01-01 00:00 TDB/.test(await date.innerText()), "date not back at epoch");
      } finally {
        await context.close();
      }
    },
  );

  await step("M1a #11: 320 px with 200 % text does not scroll sideways", async () => {
    const { context, page } = await open({ width: 320, height: 640 });
    try {
      await page.goto(url);
      await ready(page);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      await page.waitForTimeout(100);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      if (width > 320) {
        const wide = await page.evaluate(() =>
          [...document.querySelectorAll("body *")]
            .filter((e) => e.getBoundingClientRect().right > 321)
            .slice(0, 5)
            .map((e) => `${e.tagName}.${e.className}`),
        );
        throw new Error(`scroll width ${width}px: ${wide.join(", ")}`);
      }
    } finally {
      await context.close();
    }
  });
}
