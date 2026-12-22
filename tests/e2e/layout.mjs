// TASK-0102 (WALKTHROUGH-0100 H3, M1, L6, L7): the merge notice says what hit what and when, in
// days, without pushing the layout; at 1280x720 and 1440x900 the controls leave most of the view
// clear and Fit all / Fit inner never leave a body under them; Place here and Cancel are not
// clipped; builder systems are described as built. Called from smoke.mjs with its browser, URL
// and step(). Each browser step opens a fresh context.
import "./ts-hooks.mjs";

const AU = 1.495978707e11;

/** Records commands, keeps the worker's handler (to inject events) and the last snapshot event. */
const INSTRUMENT = () => {
  window.__sent = [];
  window.__lastSnapshot = null;
  window.Worker = class extends Worker {
    set onmessage(fn) {
      window.__deliver = (data) => fn({ data });
      super.onmessage = (e) => {
        if (e.data?.type === "snapshot") window.__lastSnapshot = e.data;
        fn(e);
      };
    }
    postMessage(cmd) {
      window.__sent.push(cmd);
      super.postMessage(cmd);
    }
  };
};

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};

/**
 * Canvas rectangle and the rectangles of everything drawn over it (legend, control bars,
 * placement panel, merge notice), clipped to the canvas, in page CSS px.
 */
const geometry = (page) =>
  page.evaluate(() => {
    const canvas = document.querySelector(".plate-view canvas").getBoundingClientRect();
    const over = [
      ...document.querySelectorAll(
        ".plate-legend, .plate-dock > *, .plate-place, .viewport-frame .merges",
      ),
    ];
    const covered = [];
    for (const el of over) {
      const r = el.getBoundingClientRect();
      const left = Math.max(r.left, canvas.left);
      const right = Math.min(r.right, canvas.right);
      const top = Math.max(r.top, canvas.top);
      const bottom = Math.min(r.bottom, canvas.bottom);
      if (right > left && bottom > top)
        covered.push({ name: el.className, left, right, top, bottom });
    }
    const c = {
      left: canvas.left,
      top: canvas.top,
      width: canvas.width,
      height: canvas.height,
    };
    return { canvas: c, covered };
  });

/** Metres per CSS px from the scale bar ("0.5 au (74.8 million km)", "20,000 km (...)"). */
const metresPerPx = (page) =>
  page.evaluate((au) => {
    const bar = document.querySelector(".plate-scale .scale-bar");
    const text = document.querySelector(".plate-scale figcaption").textContent;
    const m = /^([\d,.]+) (au|km)/.exec(text);
    const value = Number(m[1].replaceAll(",", "")) * (m[2] === "au" ? au : 1000);
    return value / Number.parseFloat(bar.style.width);
  }, AU);

export async function runLayoutTests({ browser, url, step }) {
  const open = async (viewport, { init = true, context: given } = {}) => {
    const context = given ?? (await browser.newContext({ viewport, reducedMotion: "reduce" }));
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    if (init) await page.addInitScript(INSTRUMENT);
    await page.goto(url);
    await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
    await page.waitForTimeout(300);
    return { context, page };
  };
  const injectMerge = (page) =>
    page.evaluate(() =>
      window.__deliver({
        type: "merged",
        merges: [{ survivor: "Venus", absorbed: "Mercury", timeS: 86_400 * 12.5 }],
      }),
    );

  await step("TASK-0102 H3: merge text names the survivor and the day, never seconds", async () => {
    const { mergeText } = await import("../../apps/web/src/ui/useSim.ts");
    const cases = [
      [
        { survivor: "Sun", absorbed: "Jupiter 1", timeS: 3_708_000 },
        "By day 43.0: Jupiter 1 hit the Sun and merged into it.",
      ],
      [
        { survivor: "Venus", absorbed: "Mercury", timeS: 86_400 * 12.5 },
        "By day 12.5: Mercury hit Venus and merged into it.",
      ],
      // The step end is an upper bound: never rounded down (120 s is day 0.0014).
      [
        { survivor: "Star 3", absorbed: "Star 2", timeS: 120 },
        "By day 0.1: Star 2 hit Star 3 and merged into it.",
      ],
    ];
    for (const [m, want] of cases) {
      const got = mergeText(m);
      assert(got === want, `mergeText: "${got}", want "${want}"`);
    }
  });

  await step(
    "TASK-0102 H3: the merge notice overlays the view; the rule and seconds sit behind Why?",
    async () => {
      const { context, page } = await open({ width: 1440, height: 900 });
      try {
        const before = await geometry(page);
        const playBefore = (await page.locator("#play-button").boundingBox()).y;
        await injectMerge(page);
        const notice = page.getByRole("region", { name: "A merge happened in this run" });
        await notice.waitFor();
        const item = await notice.locator("li").innerText();
        assert(item === "By day 12.5: Mercury hit Venus and merged into it.", item);
        const after = await geometry(page);
        assert(
          Math.abs(after.canvas.height - before.canvas.height) < 0.5 &&
            Math.abs(after.canvas.top - before.canvas.top) < 0.5,
          `the notice moved or shrank the view: ${JSON.stringify(before.canvas)} → ${JSON.stringify(after.canvas)}`,
        );
        const playAfter = (await page.locator("#play-button").boundingBox()).y;
        assert(Math.abs(playAfter - playBefore) < 0.5, `Play moved ${playBefore}→${playAfter}`);
        const box = await notice.boundingBox();
        const frame = await page.locator(".viewport-frame").boundingBox();
        assert(
          box.y >= frame.y - 0.5 &&
            box.y + box.height <= frame.y + frame.height + 0.5 &&
            box.x >= frame.x - 0.5 &&
            box.x + box.width <= frame.x + frame.width + 0.5,
          `notice ${JSON.stringify(box)} outside the view ${JSON.stringify(frame)}`,
        );
        const rule = notice.getByText(/heavier body survives/);
        assert(!(await rule.isVisible()), "the general rule is shown before Why?");
        assert(!/\d s\b/.test(await notice.innerText()), "seconds shown before Why?");
        const why = notice.getByText("Why?", { exact: true });
        await why.click();
        await rule.waitFor();
        assert(/1,080,000 s/.test(await notice.innerText()), "no exact step end in Why?");
        const live = await page.locator(".sr-only[aria-live=polite]").first().innerText();
        assert(/Mercury hit Venus/.test(live), `live region: ${live}`);
        console.log(`  notice ${Math.round(box.width)}x${Math.round(box.height)} over the view`);
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "TASK-0102 M1: at 1280x720 controls cover at most 30 % of the view; Play stays on screen",
    async () => {
      const { context, page } = await open({ width: 1280, height: 720 });
      try {
        const { canvas, covered } = await geometry(page);
        const area = covered.reduce((s, r) => s + (r.right - r.left) * (r.bottom - r.top), 0);
        const share = area / (canvas.width * canvas.height);
        const play = await page.locator("#play-button").boundingBox();
        console.log(
          `  canvas ${Math.round(canvas.width)}x${Math.round(canvas.height)}, covered ${(share * 100).toFixed(0)} %, Play bottom ${Math.round(play.y + play.height)}`,
        );
        assert(canvas.height >= 280, `canvas only ${canvas.height} px tall`);
        assert(share <= 0.3, `controls cover ${(share * 100).toFixed(0)} % of the view`);
        assert(play.y + play.height <= 720, `Play below the fold at ${play.y + play.height}`);
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "TASK-0102 M1: the legend collapses with a toggle, and the choice is remembered",
    async () => {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        reducedMotion: "reduce",
      });
      try {
        const { page } = await open(null, { context });
        const toggle = page.getByRole("button", { name: "Legend", exact: true });
        assert((await toggle.getAttribute("aria-expanded")) === "true", "legend starts collapsed");
        const legend = page.getByRole("list", { name: "View legend" });
        assert(await legend.isVisible(), "legend hidden at first");
        const size = await toggle.boundingBox();
        assert(size.width >= 24 && size.height >= 24, `toggle ${size.width}x${size.height}`);
        await toggle.focus();
        await page.keyboard.press("Enter");
        assert((await toggle.getAttribute("aria-expanded")) === "false", "toggle did not collapse");
        await legend.waitFor({ state: "hidden" });
        await page.reload();
        await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
        const again = page.getByRole("button", { name: "Legend", exact: true });
        assert((await again.getAttribute("aria-expanded")) === "false", "choice not remembered");
        assert(
          !(await page.getByRole("list", { name: "View legend" }).isVisible()),
          "legend shown after reload",
        );
        await again.click();
        await page.getByRole("list", { name: "View legend" }).waitFor();
      } finally {
        await context.close();
      }
    },
  );

  for (const [w, h] of [
    [1280, 720],
    [1440, 900],
  ]) {
    await step(
      `TASK-0102 M1: at ${w}x${h} Fit all and Fit inner leave no body under the controls`,
      async () => {
        const { context, page } = await open({ width: w, height: h });
        try {
          await page.waitForFunction(() => window.__lastSnapshot !== null);
          // Move Mercury straight below the Sun and Mars up and to the left, each at the edge
          // of the fitted radius: the bottom bar and the legend corner of the view.
          const bodies = await page.evaluate(() => {
            const event = structuredClone(window.__lastSnapshot);
            const list = event.snapshot.bodies;
            const sun = list.find((b) => b.name === "Sun").positionM;
            const r = Math.max(...list.map((b) => b.orbitM).filter(Number.isFinite));
            const move = (name, dx, dy) => {
              const b = list.find((x) => x.name === name);
              b.positionM = [sun[0] + dx * r, sun[1] + dy * r, sun[2]];
            };
            move("Mercury", 0, -0.98);
            move("Mars", -0.8, 0.6);
            window.__deliver(event);
            return list.map((b) => ({ name: b.name, p: b.positionM, orbitM: b.orbitM }));
          });
          const sun = bodies.find((b) => b.name === "Sun").p;
          const tilt =
            (Number(/Tilt (\d+)°/.exec(await page.locator(".tilt-state").innerText())[1]) *
              Math.PI) /
            180;
          for (const fit of ["Fit all", "Fit inner"]) {
            await page.getByRole("button", { name: fit, exact: true }).click();
            await page.waitForTimeout(150);
            const { canvas, covered } = await geometry(page);
            const mpp = await metresPerPx(page);
            const hidden = [];
            for (const b of bodies) {
              if (fit === "Fit inner" && !(b.orbitM <= 2.5 * AU)) continue;
              const x = canvas.left + canvas.width / 2 + (b.p[0] - sun[0]) / mpp;
              const y =
                canvas.top +
                canvas.height / 2 -
                ((b.p[1] - sun[1]) * Math.cos(tilt) + (b.p[2] - sun[2]) * Math.sin(tilt)) / mpp;
              const under = covered.find(
                (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom,
              );
              if (under) hidden.push(`${b.name} under ${under.name}`);
            }
            assert(hidden.length === 0, `${fit}: ${hidden.join(", ")}`);
          }
        } finally {
          await context.close();
        }
      },
    );
  }

  await step("TASK-0102 L6: Place here and Cancel are not clipped at 1440x900", async () => {
    const { context, page } = await open({ width: 1440, height: 900 });
    try {
      await page.getByRole("button", { name: "Add a planet, moon or small body…" }).click();
      await page.getByRole("button", { name: "Place in view instead…" }).click();
      const region = page.getByRole("region", { name: /^Place / });
      await region.waitFor();
      const panel = await region.boundingBox();
      for (const name of ["Place here", "Cancel"]) {
        const b = await region.getByRole("button", { name, exact: true }).boundingBox();
        assert(
          b.y >= panel.y - 0.5 && b.y + b.height <= panel.y + panel.height + 0.5,
          `${name} clipped: button ${Math.round(b.y)}-${Math.round(b.y + b.height)}, panel ${Math.round(panel.y)}-${Math.round(panel.y + panel.height)}`,
        );
        const hit = await page.evaluate(
          ([x, y]) => document.elementFromPoint(x, y)?.textContent?.trim(),
          [b.x + b.width / 2, b.y + b.height / 2],
        );
        assert(hit === name, `${name} covered by "${hit}"`);
      }
      await page.keyboard.press("Escape");
    } finally {
      await context.close();
    }
  });

  await step(
    "TASK-0102 L7: a built system has no synthetic-phase wording; a measured template is not Generated",
    async () => {
      const { context, page } = await open({ width: 1440, height: 900 });
      try {
        await page.getByRole("button", { name: "Load Empty space…" }).click();
        await page.getByRole("button", { name: "Load and restart" }).click();
        await page.getByRole("heading", { name: "Start with a star" }).waitFor();
        await page.getByRole("button", { name: "Add a star…" }).first().click();
        await page.getByRole("button", { name: /^Add Sun-like star at these coordinates/ }).click();
        await page.locator("#body-Star-1").waitFor();
        await page.getByRole("button", { name: "Add a planet, moon or small body…" }).click();
        await page.getByLabel("Body", { exact: true }).selectOption({ label: "Earth" });
        await page.getByLabel(/^Circular orbit radius in au/).fill("1");
        await page.getByRole("button", { name: "Place on circular orbit at 1 au" }).click();
        await page.locator("#body-Earth-1").waitFor();
        const date = await page.locator(".clock-date").innerText();
        assert(!/synthetic starting phases/.test(date), `clock: ${date}`);
        assert(/No calendar date/.test(date), `clock: ${date}`);
        const note = (id) => page.locator(`label:has(#${id}) .pick-note`).count();
        assert(
          (await note("body-Earth-1")) === 0,
          "Earth 1 (a measured template) tagged Generated",
        );
        assert((await note("body-Star-1")) === 1, "Star 1 (a zero-age fit) not tagged Generated");
      } finally {
        await context.close();
      }
    },
  );
}
