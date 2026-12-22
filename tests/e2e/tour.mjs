// TASK-0061: first-visit orientation tour. Called from smoke.mjs with its browser, URL, step()
// and the axe source. Each step opens a fresh browser context (a fresh profile).
const STEP_TITLES = [
  /Run the simulation/,
  /Pick a body/,
  /derived values/,
  /Build your own system/,
  /What if/,
  /other labs/,
];

export async function runTourTests({ browser, url, step, axeSource }) {
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const open = async (viewport = { width: 1440, height: 900 }, init = null) => {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(e.message));
    if (init) await page.addInitScript(init);
    await page.goto(url);
    await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
    return { context, page, errors };
  };
  const card = (page) => page.locator('section[aria-labelledby="tour-card-h"]');
  const bubble = (page) => page.getByRole("region", { name: /^Tour, step/ });
  const entry = (page) =>
    page.locator(".tour-entry").getByRole("button", { name: "Take the tour" });
  const active = (page) =>
    page.evaluate(() => {
      const el = document.activeElement;
      return {
        id: el?.id ?? "",
        tag: el?.tagName ?? "",
        text: el?.textContent?.trim().slice(0, 40) ?? "",
        describedBy: el?.getAttribute("aria-describedby") ?? "",
        inBubble: !!el?.closest(".tour-bubble"),
      };
    });
  const axeClean = async (page, where) => {
    await page.evaluate(axeSource);
    const ids = await page.evaluate(async () =>
      (await window.axe.run(document)).violations.map((v) => `${v.id} (${v.nodes.length})`),
    );
    assert(ids.length === 0, `axe at ${where}: ${ids.join(", ")}`);
  };
  /** The focused control is visible and the bubble does not cover all of it (WCAG 2.4.11). */
  const focusClear = (page) =>
    page.evaluate(() => {
      const t = document.activeElement.getBoundingClientRect();
      const b = document.querySelector(".tour-bubble").getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const onScreen = t.bottom > 0 && t.top < innerHeight && t.width > 0;
      const covered =
        b.left <= t.left && b.right >= t.right && b.top <= t.top && b.bottom >= t.bottom;
      return {
        ok: onScreen && !covered && b.left >= 0 && b.right <= vw + 0.5,
        detail: `target ${Math.round(t.top)}-${Math.round(t.bottom)}, bubble ${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)}, vw ${vw}`,
      };
    });

  await step("TASK-0061 card: shown on a fresh profile, no focus taken, axe clean", async () => {
    const { context, page, errors } = await open();
    try {
      await card(page).waitFor();
      assert(/New here\?/.test(await card(page).innerText()), "card heading");
      const a = await active(page);
      assert(a.tag === "BODY", `focus moved on load to ${a.tag}#${a.id}`);
      assert((await bubble(page).count()) === 0, "tour started by itself");
      await axeClean(page, "card");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step(
    "TASK-0061 card: No thanks hides it, focus to Take the tour, not shown again",
    async () => {
      const { context, page } = await open();
      try {
        await card(page).getByRole("button", { name: "No thanks" }).click();
        assert((await card(page).count()) === 0, "card still shown");
        await page.waitForFunction(() => document.activeElement?.textContent === "Take the tour");
        const stored = await page.evaluate(() => localStorage.getItem("space-lab.tour-seen"));
        assert(stored === "1", `seen flag ${stored}`);
        // TASK-0109: the legend's own first-visit flag is not the tour's.
        const keys = await page.evaluate(() =>
          Object.keys(localStorage).filter((k) => k !== "space-lab.legend-seen"),
        );
        assert(keys.length === 1, `storage keys: ${keys.join(", ")}`);
        await page.reload();
        await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
        assert((await card(page).count()) === 0, "card shown after dismissal");
        assert((await entry(page).count()) === 1, "no Take the tour button after reload");
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "TASK-0061 tour: full keyboard run, focus on each real control, axe clean",
    async () => {
      const { context, page, errors } = await open();
      try {
        await card(page).getByRole("button", { name: "Take the tour" }).focus();
        await page.keyboard.press("Enter");
        const expect = [
          (a) => a.id === "play-button",
          (a) => a.tag === "INPUT" && a.id === "body-Earth",
          (a) => a.id === "derived-orbit-h",
          (a) => a.id === "build",
          (a) => a.id === "experiments-h",
          (a) => a.tag === "A" && /Black hole lab/.test(a.text),
        ];
        for (let i = 0; i < expect.length; i++) {
          const region = page.getByRole("region", { name: `Tour, step ${i + 1} of 6:` });
          await region.waitFor();
          assert(STEP_TITLES[i].test(await region.innerText()), `step ${i + 1} title`);
          const a = await active(page);
          assert(expect[i](a), `step ${i + 1} focus on ${a.tag}#${a.id} "${a.text}"`);
          assert(a.describedBy === "tour-title tour-text", `step ${i + 1} not described`);
          assert(await page.locator(".tour-ring").isVisible(), `step ${i + 1} no highlight`);
          const clear = await focusClear(page);
          assert(clear.ok, `step ${i + 1} focus obscured: ${clear.detail}`);
          await axeClean(page, `step ${i + 1}`);
          // Tab from the control reaches the bubble; Shift+Tab goes back to the control.
          await page.keyboard.press("Tab");
          const first = await active(page);
          assert(first.inBubble, `step ${i + 1}: Tab went to ${first.tag}#${first.id}`);
          await page.keyboard.press("Shift+Tab");
          assert(expect[i](await active(page)), `step ${i + 1}: Shift+Tab did not return`);
          await page.keyboard.press("Tab");
          if (i === 2) {
            // Back once by keyboard, then forward again.
            assert((await active(page)).text === "Back", "Back is not first on step 3");
            await page.keyboard.press("Enter");
            await page.getByRole("region", { name: "Tour, step 2 of 6:" }).waitFor();
            assert((await active(page)).id === "body-Earth", "Back did not refocus the picker");
            await page.keyboard.press("Tab");
            await page.keyboard.press("Tab");
            assert((await active(page)).text === "Next", "Next not after Back on step 2");
            await page.keyboard.press("Enter");
            await page.getByRole("region", { name: "Tour, step 3 of 6:" }).waitFor();
            await page.keyboard.press("Tab");
          }
          if (i > 0) await page.keyboard.press("Tab"); // past Back
          const next = await active(page);
          const want = i === expect.length - 1 ? "Done" : "Next";
          assert(next.text === want, `step ${i + 1}: expected ${want}, on "${next.text}"`);
          await page.keyboard.press("Enter");
        }
        assert((await bubble(page).count()) === 0, "bubble still shown after Done");
        assert((await page.locator(".tour-ring").count()) === 0, "highlight left behind");
        const after = await active(page);
        assert(after.text === "Take the tour", `focus after Done on "${after.text}"`);
        const leftover = await page.locator('[aria-describedby~="tour-text"]').count();
        assert(leftover === 0, `${leftover} element(s) still described by the tour`);
        const borrowed = await page.locator("#derived-orbit-h[tabindex]").count();
        assert(borrowed === 0, "tabindex left on a heading");
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step("TASK-0061 tour: Escape ends it and returns focus to where it was", async () => {
    const { context, page } = await open();
    try {
      await card(page).getByRole("button", { name: "No thanks" }).click();
      await entry(page).focus();
      await page.keyboard.press("Enter");
      await page.getByRole("region", { name: "Tour, step 1 of 6:" }).waitFor();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter"); // Next
      await page.getByRole("region", { name: "Tour, step 2 of 6:" }).waitFor();
      assert((await active(page)).id === "body-Earth", "step 2 focus");
      await page.keyboard.press("Escape");
      assert((await bubble(page).count()) === 0, "Escape did not end the tour");
      const a = await active(page);
      assert(a.text === "Take the tour", `focus after Escape on ${a.tag}#${a.id} "${a.text}"`);
      const radio = await page.locator("#body-Earth").getAttribute("aria-describedby");
      assert(radio === null, `picker radio keeps aria-describedby=${radio}`);
      // Escape from inside the bubble too.
      await page.keyboard.press("Enter");
      await page.getByRole("region", { name: "Tour, step 1 of 6:" }).waitFor();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Escape");
      assert((await active(page)).text === "Take the tour", "focus after Escape in bubble");
    } finally {
      await context.close();
    }
  });

  await step(
    "TASK-0061 tour: 320 px at 200% text, focus never covered, no sideways scroll",
    async () => {
      const { context, page } = await open({ width: 320, height: 640 });
      try {
        await page.evaluate(() => {
          document.documentElement.style.fontSize = "200%";
        });
        await card(page).getByRole("button", { name: "Take the tour" }).click();
        for (let i = 1; i <= 6; i++) {
          await page.getByRole("region", { name: `Tour, step ${i} of 6:` }).waitFor();
          const clear = await focusClear(page);
          assert(clear.ok, `step ${i}: ${clear.detail}`);
          const wide = await page.evaluate(
            () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
          );
          assert(!wide, `step ${i}: page scrolls sideways`);
          if (i === 6) {
            const a = await active(page);
            assert(a.tag === "SUMMARY", `narrow labs step focuses ${a.tag}`);
          }
          await page
            .locator(".tour-bubble")
            .getByRole("button", { name: i === 6 ? "Done" : "Next" })
            .click();
        }
        const motion = await page.evaluate(() => {
          const probe = document.createElement("div");
          probe.className = "tour-ring";
          document.body.append(probe);
          const d = getComputedStyle(probe).transitionDuration;
          probe.remove();
          return d;
        });
        assert(/^0s(, 0s)*$/.test(motion), `reduced motion still animates: ${motion}`);
      } finally {
        await context.close();
      }
    },
  );

  await step("TASK-0061 card: works with storage blocked (once per session)", async () => {
    const blocked = () => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("blocked", "SecurityError");
        },
      });
    };
    const { context, page, errors } = await open(undefined, blocked);
    try {
      await card(page).waitFor();
      await card(page).getByRole("button", { name: "No thanks" }).click();
      assert((await card(page).count()) === 0, "card still shown");
      assert((await entry(page).count()) === 1, "no Take the tour button");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });
}
