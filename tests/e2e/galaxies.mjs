// TASK-0058: "Galaxy collisions" at #/galaxies, in Chrome against the real galaxy worker.
// Called from smoke.mjs with its browser, URL, step() and the axe source. Written against roles
// and labels. Expected behaviour is stated here independently of the app: Toomre & Toomre (1972)
// prograde passages throw out tidal debris and retrograde ones barely do; the Milky Way–Andromeda
// first passage is about 4 Gyr away (van der Marel et al. 2012: 3.87 +0.42/−0.32 Gyr).
import { readNumber } from "./relativity.mjs";

export async function runGalaxyTests({ browser, url, step, axeSource }) {
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const open = async (reducedMotion) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
    const response = await page.goto(`${url}#/galaxies`, { waitUntil: "load" });
    assert(response?.ok(), `HTTP ${response?.status()}`);
    await page.getByRole("heading", { level: 1, name: /galaxy collisions/i }).waitFor();
    return { context, page, errors };
  };
  /** The summary <dd> after the <dt> starting with `label`, once it has a value. */
  const value = async (page, label) => {
    const dd = page
      .getByRole("region", { name: /^the encounter/i })
      .locator("dt", { hasText: new RegExp(`^${label}`) })
      .first()
      .locator("xpath=following-sibling::dd[1]");
    await page.waitForFunction(
      (el) => el && !/^…/.test(el.textContent ?? ""),
      await dd.elementHandle(),
    );
    return (await dd.innerText()).trim();
  };
  const time = async (page) => readNumber(await value(page, "Time since the start"));
  const debris = async (page, disk) => readNumber(await value(page, `Tidal debris, disk ${disk}`));
  /** Waits for a new run to be ready at t = 0 (Step enabled). */
  const fresh = async (page) => {
    await page
      .getByRole("button", { name: "Step 500 Myr" })
      .and(page.locator(":enabled"))
      .waitFor();
    await page.waitForFunction(() =>
      [...document.querySelectorAll("dt")].some(
        (dt) =>
          dt.textContent?.startsWith("Time since the start") &&
          /^0 Myr$/.test(dt.nextElementSibling?.textContent ?? ""),
      ),
    );
  };
  const preset = async (page, name) => {
    const b = page.getByRole("button", { name, exact: true });
    await b.click();
    assert((await b.getAttribute("aria-pressed")) === "true", `${name} not pressed`);
    await fresh(page);
  };
  /** Steps 500 Myr at a time until the run time reaches `t` Myr. */
  const stepTo = async (page, t) => {
    const button = page.getByRole("button", { name: "Step 500 Myr" });
    while ((await time(page)) < t) {
      const before = await time(page);
      await button.click();
      await page.waitForFunction((b) => {
        const dt = [...document.querySelectorAll("dt")].find((d) =>
          d.textContent?.startsWith("Time since the start"),
        );
        const n = Number((dt?.nextElementSibling?.textContent ?? "").replace(/[^\d.]/g, ""));
        return n > b;
      }, before);
    }
  };

  const loaded = await step(
    "TASK-0058: #/galaxies loads; model label visible; nav marks Galaxy collisions",
    async () => {
      const { context, page, errors } = await open("no-preference");
      try {
        assert((await page.title()).includes("Galaxy collisions"), `title ${await page.title()}`);
        const link = page
          .getByRole("navigation", { name: "Labs" })
          .getByRole("link", { name: "Galaxy collisions" });
        assert((await link.getAttribute("aria-current")) === "page", "link is not current");
        const label = page.getByText(/Restricted N-body approximation \(Toomre & Toomre 1972\)/);
        assert(await label.first().isVisible(), "model label not visible");
        await fresh(page);
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );
  if (!loaded) return;

  await step(
    "TASK-0058: prograde preset plays, time advances, debris rises; retrograde stays low",
    async () => {
      const { context, page, errors } = await open("no-preference");
      try {
        await preset(page, "Prograde, in-plane (tidal tails)");
        assert((await debris(page, 1)) < 1, `debris at t = 0: ${await debris(page, 1)}%`);
        assert(/^in /.test(await value(page, "First pericentre")), "pericentre not ahead");
        await page.getByRole("button", { name: "Play", exact: true }).click();
        await page.waitForFunction(
          () =>
            [...document.querySelectorAll("dt")].some(
              (dt) =>
                dt.textContent?.startsWith("Time since the start") &&
                Number((dt.nextElementSibling?.textContent ?? "").replace(/[^\d.]/g, "")) > 50,
            ),
          null,
          { timeout: 20_000 },
        );
        await page.getByRole("button", { name: "Pause", exact: true }).click();
        const paused = await time(page);
        await page.waitForTimeout(300);
        assert((await time(page)) === paused, "time moved while paused");
        const status = await page.locator(".rel-controls [role=status]").innerText();
        assert(/^Paused\. Time/.test(status), `pause announcement: ${status}`);
        // Past the first pericentre the prograde disks shed tidal debris.
        await stepTo(page, 1000);
        assert(/ago/.test(await value(page, "First pericentre")), "pericentre not passed");
        const pro = [await debris(page, 1), await debris(page, 2)];
        assert(pro[0] > 10 && pro[1] > 10, `prograde debris ${pro.join(", ")}%`);
        const closest = readNumber(await value(page, "Closest separation so far"));
        assert(closest < 40, `closest separation ${closest} kpc (pericentre 15 kpc)`);

        await preset(page, "Retrograde (little damage)");
        await stepTo(page, 1000);
        const retro = [await debris(page, 1), await debris(page, 2)];
        assert(
          retro[0] < pro[0] / 2 && retro[1] < pro[1] / 2,
          `retrograde ${retro.join(", ")}% vs prograde ${pro.join(", ")}%`,
        );
        console.log(
          `  galaxies: debris at ≈1 Gyr prograde ${pro.join("/")}%, retrograde ${retro.join("/")}%`,
        );
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "TASK-0058: keyboard camera, disk toggles, reduced motion steps by hand, axe",
    async () => {
      const { context, page, errors } = await open("reduce");
      try {
        await fresh(page);
        assert(
          (await page.getByRole("button", { name: "Play", exact: true }).count()) === 0,
          "Play offered under reduced motion",
        );
        await page.getByText(/asks for reduced motion/).waitFor();
        const view = page.getByRole("application", { name: /galaxy encounter view/i });
        await view.focus();
        await page.keyboard.press("ArrowLeft");
        const turned = await view.getAttribute("data-view");
        await page.keyboard.press("+");
        const zoomed = await view.getAttribute("data-view");
        await page.keyboard.press("Home");
        const home = await view.getAttribute("data-view");
        assert(turned && zoomed && home, "no camera state");
        assert(turned !== zoomed && zoomed !== home && turned !== home, "keys did not move camera");
        assert(
          (await page.evaluate(() => document.activeElement?.getAttribute("role"))) ===
            "application",
          "focus left the view",
        );
        await page.getByRole("button", { name: "Turn right" }).click();
        assert((await view.getAttribute("data-view")) !== home, "Turn right did nothing");

        const toggle = page.getByRole("checkbox", { name: /show disk 2/i });
        await toggle.uncheck();
        assert(!(await toggle.isChecked()), "disk 2 still shown");
        await toggle.check();

        await page.getByRole("button", { name: "Step 50 Myr" }).click();
        await page.waitForFunction(() =>
          /^Time \d/.test(document.querySelector(".rel-controls [role=status]")?.textContent ?? ""),
        );
        assert((await time(page)) > 0, "Step did not advance time");
        const animations = await page.evaluate(() => document.getAnimations().length);
        assert(animations === 0, `${animations} animation(s) under reduced motion`);

        await page.evaluate(() => {
          for (const d of document.querySelectorAll("details")) d.open = true;
        });
        await page.evaluate(axeSource);
        const ids = await page.evaluate(async () =>
          (await window.axe.run(document)).violations.map((v) => `${v.id} (${v.nodes.length})`),
        );
        assert(ids.length === 0, `axe: ${ids.join(", ")}`);
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "TASK-0058: Milky Way – Andromeda preset is schematic, ≈4 Gyr from today, cited",
    async () => {
      const { context, page, errors } = await open("reduce");
      try {
        await preset(page, "Milky Way – Andromeda (schematic)");
        const today = readNumber(await value(page, "Time from today"));
        // The run starts closer than today's separation, so its t = 0 is a few Gyr in the future.
        assert(today > 2 && today < 4.5, `time from today at the start ${today} Gyr`);
        const text = await page.getByRole("region", { name: /^the encounter/i }).innerText();
        const peri = /first pericentre is (-?[\d.]+) Gyr from today/.exec(text);
        assert(peri && Math.abs(Number(peri[1]) - 3.87) < 0.5, `two-body first pericentre ${peri}`);
        for (const s of ["Schematic, not a forecast", "Van der Marel et al. (2012)", "3.87"]) {
          assert(text.includes(s), `missing "${s}"`);
        }
        await page.getByText("Learn more: The Milky Way and Andromeda").click();
        await page.getByRole("link", { name: /M31 Velocity Vector\. III/ }).waitFor();
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "TASK-0104 M5: playback speed and slow motion near pericentre, from the keyboard",
    async () => {
      const { context, page, errors } = await open("no-preference");
      try {
        await fresh(page);
        const speed = page.getByRole("radiogroup", { name: /playback speed/i });
        const normal = speed.getByRole("radio", { name: /^normal/i });
        assert(await normal.isChecked(), "Normal is not the default speed");
        const slowNear = page.getByRole("checkbox", {
          name: /slow down near the first pericentre/i,
        });
        assert(await slowNear.isChecked(), "slow motion near pericentre is off by default");
        const rate = page.locator(".gal-rate");
        const before = readNumber(await rate.innerText());
        await normal.focus();
        await page.keyboard.press("ArrowLeft"); // to Slow, as native radios do
        assert(await speed.getByRole("radio", { name: /^slow/i }).isChecked(), "Slow not chosen");
        const slow = readNumber(await rate.innerText());
        assert(Math.abs(slow / before - 0.25) < 0.01, `slow ${slow} vs normal ${before} Myr/s`);
        // The rate is a playback choice only: the time step of the run does not change.
        const hint = await page.getByText(/^Time step .* Myr \(leapfrog\)/).innerText();
        await speed.getByRole("radio", { name: /^fast/i }).check();
        const fast = readNumber(await rate.innerText());
        assert(Math.abs(fast / before - 2) < 0.01, `fast ${fast} vs normal ${before} Myr/s`);
        assert(
          (await page.getByText(/^Time step .* Myr \(leapfrog\)/).innerText()) === hint,
          "the speed changed the time step",
        );
        // Far from the first pericentre the rate is not slowed; within 200 Myr of it, it is.
        const ahead = async () => {
          const text = await value(page, "First pericentre");
          return /^in /.test(text) ? readNumber(text) : 0;
        };
        if ((await ahead()) > 200) {
          assert(!/slowed/.test(await rate.innerText()), "slowed far from pericentre");
        }
        while ((await ahead()) > 200) {
          const t = await time(page);
          await page.getByRole("button", { name: "Step 50 Myr" }).click();
          await page.waitForFunction(
            (b) =>
              [...document.querySelectorAll("dt")].some(
                (dt) =>
                  dt.textContent?.startsWith("Time since the start") &&
                  Number((dt.nextElementSibling?.textContent ?? "").replace(/[^\d.]/g, "")) > b,
              ),
            t,
          );
        }
        assert(/slowed near the first pericentre/.test(await rate.innerText()), "not slowed");
        await slowNear.uncheck();
        assert(!/slowed/.test(await rate.innerText()), "still slowed with the option off");
        await page.evaluate(axeSource);
        const ids = await page.evaluate(async () =>
          (await window.axe.run(document)).violations.map((v) => `${v.id} (${v.nodes.length})`),
        );
        assert(ids.length === 0, `axe with the speed controls: ${ids.join(", ")}`);
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "TASK-0104 M5: in the Milky Way – Andromeda preset the camera keeps both centres in view",
    async () => {
      const { context, page, errors } = await open("reduce");
      try {
        await preset(page, "Milky Way – Andromeda (schematic)");
        await value(page, "Time from today"); // shown once the new run's first frame is in
        const view = page.getByRole("application", { name: /galaxy encounter view/i });
        const follow = page.getByRole("checkbox", { name: /camera follows the encounter/i });
        assert(await follow.isChecked(), "the camera does not follow by default");
        const startKpc = Number(await view.getAttribute("data-camera-distance"));
        // WALKTHROUGH-0100: Centre 1 had left the frame by 1.1 Gyr; and the end of the run.
        for (const t of [1100, 2000, 2500]) {
          await stepTo(page, t);
          const inView = await view.getAttribute("data-centres-in-view");
          assert(inView === "2", `${inView} centre(s) in view at ${await time(page)} Myr`);
        }
        const wide = Number(await view.getAttribute("data-camera-distance"));
        assert(wide > 1.5 * startKpc, `camera ${wide} kpc vs ${startKpc} kpc at the start`);
        await follow.uncheck();
        const fixed = Number(await view.getAttribute("data-camera-distance"));
        assert(Math.abs(fixed - startKpc) < 0.5, `fixed camera ${fixed} kpc vs ${startKpc}`);
        assert(errors.length === 0, errors.join(" | "));
      } finally {
        await context.close();
      }
    },
  );

  await step("TASK-0058: the Labs link reaches Galaxy collisions and back", async () => {
    const { context, page, errors } = await open("reduce");
    try {
      const nav = page.getByRole("navigation", { name: "Labs" });
      await nav.getByRole("link", { name: "Nearby stars" }).click();
      await page.getByRole("heading", { level: 1, name: /nearby stars/i }).waitFor();
      await nav.getByRole("link", { name: "Galaxy collisions" }).click();
      await page.waitForFunction(
        () =>
          document.activeElement?.tagName === "H1" &&
          /Galaxy collisions/.test(document.activeElement.textContent ?? ""),
      );
      assert(page.url().endsWith("#/galaxies"), page.url());
      await fresh(page);
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });
}
