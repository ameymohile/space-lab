// TASK-0109 (WALKTHROUGH-0100 M6, TASK-0102 open items): the lab's first screen speaks plainly
// first. Mode-bar and legend labels start with plain words, and each technical label stays one
// Help click away (the FieldHelp pattern of the inspector). The legend is open on the first
// visit and collapsed afterwards unless the learner chose. At 1440x900 nothing lies over the
// view and the whole transport fits. M☉, kpc and Myr are expanded in visible text on the pages
// that use them. Called from smoke.mjs with its browser, URL, step() and axe source. Each step
// opens a fresh context.

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};

/** Technical terms that may appear only inside an opened Help, never in the visible label. */
const JARGON =
  /T_eff|CIE 1931|Kopparapu|[Ss]ynthetic|[Oo]sculating|[Bb]arycentric|DE441|Newtonian|R_s\b|L1–L5|restricted three-body|Idealized circular/;

export async function runPlainLabelTests({ browser, url, step, axeSource }) {
  const open = async (
    viewport = { width: 1280, height: 720 },
    { context: given, hash = "" } = {},
  ) => {
    const context = given ?? (await browser.newContext({ viewport, reducedMotion: "reduce" }));
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(`${url}${hash}`);
    if (hash === "") await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
    return { context, page };
  };
  const axeClean = async (page, where) => {
    await page.evaluate(axeSource);
    const ids = await page.evaluate(async () =>
      (await window.axe.run(document)).violations.map((v) => `${v.id} (${v.nodes.length})`),
    );
    assert(ids.length === 0, `axe in ${where}: ${ids.join(", ")}`);
  };
  const modes = (page) => page.getByRole("list", { name: "Model and view labels" });
  const legend = (page) => page.getByRole("list", { name: "View legend" });
  /** The labels' own visible text, without any Help sentence (open or closed). */
  const visible = (loc) =>
    loc.evaluate((el) => {
      const copy = el.cloneNode(true);
      for (const h of copy.querySelectorAll(".field-help")) h.remove();
      document.body.append(copy);
      const text = copy.innerText;
      copy.remove();
      return text;
    });
  /** Opens the Help named "Help about <about>" and returns its sentence. */
  const help = async (page, about) => {
    const named = page.getByRole("button", { name: `Help about ${about}`, exact: true });
    const id = await named.getAttribute("aria-controls");
    // Its name becomes "Hide help about …" once open, so keep hold of it by what it controls.
    const toggle = page.locator(`button[aria-controls="${id}"]`);
    await toggle.click();
    assert((await toggle.getAttribute("aria-expanded")) === "true", `${about}: not expanded`);
    const text = page.locator(`[id="${id}"]`);
    await text.waitFor();
    return text.innerText();
  };

  await step(
    "TASK-0109 M6: the mode bar starts in plain words; Help keeps the technical label",
    async () => {
      const { context, page } = await open();
      try {
        const text = await visible(modes(page));
        assert(/Planets start on perfect circles, at made-up places on them/.test(text), text);
        assert(!JARGON.test(text), `jargon in the mode bar: ${text}`);
        const said = await help(page, "how the planets start");
        assert(/idealized circular orbits with synthetic starting phases/.test(said), said);
        assert(/golden angle/.test(said), said);
        const clock = await page.locator(".clock-date").innerText();
        assert(clock === "No calendar date (planets start at made-up places)", `clock: ${clock}`);
        // The size mode is labelled on its own control at every width.
        const size = page.getByRole("group", { name: /Body size/ });
        assert(
          await size.getByText("Visual exaggeration").isVisible(),
          "size tag not on Body size",
        );
        await axeClean(page, "mode bar with Help open");
      } finally {
        await context.close();
      }
    },
  );

  await step("TASK-0109 M6: legend labels start in plain words; Help keeps citations", async () => {
    const { context, page } = await open();
    try {
      const text = await visible(legend(page));
      for (const want of [
        "Bodies drawn much bigger than real; distances are to scale",
        "Star colour from its temperature (approximate); the glow is art",
        "Green band: where an Earth-like planet could have liquid water (estimate): Sun 0.95",
        "Trails: where bodies have been in this run (simulated)",
      ]) {
        assert(text.includes(want), `legend lacks "${want}": ${text}`);
      }
      assert(!JARGON.test(text), `jargon in the legend: ${text}`);
      const hz = await help(page, "the green band");
      assert(
        hz.includes("Kopparapu et al. 2014 conservative habitable zone (estimate)") &&
          /schematic/.test(hz) &&
          /not a sign of life/.test(hz),
        hz,
      );
      const colour = await help(page, "star colours");
      assert(/T_eff/.test(colour) && /blackbody/.test(colour) && /CIE 1931/.test(colour), colour);
      // Overlays and true scale: still plain, with the contract labels in Help.
      const overlays = page.getByRole("group", { name: "Overlays", exact: true });
      await overlays.getByRole("checkbox", { name: "Roche limit", exact: true }).check();
      await overlays.getByRole("checkbox", { name: "Lagrange points", exact: true }).check();
      await page.getByRole("radio", { name: "True scale" }).check();
      await page.waitForFunction(() =>
        document.querySelector('[aria-label="View legend"]')?.textContent?.includes("Real sizes"),
      );
      const more = await visible(legend(page));
      assert(!JARGON.test(more), `jargon in the legend with overlays: ${more}`);
      assert(
        /Dashed ring: closer in, the host's tides would pull a fluid body apart/.test(more),
        more,
      );
      assert(/Lagrange points, where a small object could keep pace/.test(more), more);
      const roche = await help(page, "the dashed ring");
      assert(roche.includes("Fluid Roche limit (approximation)"), roche);
      const l = await help(page, "Lagrange points");
      assert(
        l.includes("L1–L5, circular restricted three-body approximation at the current separation"),
        l,
      );
      const scale = await help(page, "body sizes");
      assert(/true scale/.test(scale) && /locator dot/.test(scale), scale);
      await axeClean(page, "legend with every Help open");
    } finally {
      await context.close();
    }
  });

  await step(
    "TASK-0109 M6: the JPL system is described plainly; DE441 and TDB are in Help",
    async () => {
      const { context, page } = await open();
      try {
        await page.getByRole("button", { name: /^Load Solar System/ }).click();
        await page.getByRole("button", { name: "Load and restart" }).click();
        await page.locator("#body-Pluto").waitFor();
        const text = await visible(modes(page));
        assert(/Starts where NASA JPL's data put every body on 2026-01-01/.test(text), text);
        assert(/After that, Newton's gravity moves them/.test(text), text);
        assert(!JARGON.test(text), `jargon in the mode bar: ${text}`);
        const start = await help(page, "the starting positions");
        assert(/JPL Horizons DE441 vectors at 2026-01-01 TDB/.test(start), start);
        const motion = await help(page, "how the bodies move");
        assert(/Newtonian point masses/.test(motion), motion);
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "TASK-0109: the legend is open on the first visit and collapsed after it",
    async () => {
      const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        reducedMotion: "reduce",
      });
      try {
        const { page } = await open(null, { context });
        const toggle = () => page.getByRole("button", { name: "Legend", exact: true });
        assert((await toggle().getAttribute("aria-expanded")) === "true", "closed on first visit");
        assert(await legend(page).isVisible(), "legend hidden on first visit");
        // A new system later in the same visit keeps it open.
        await page.getByRole("button", { name: "Load Empty space…" }).click();
        await page.getByRole("button", { name: "Load and restart" }).click();
        await page.getByRole("button", { name: "Load Inner System (idealized)…" }).click();
        await page.getByRole("button", { name: "Load and restart" }).click();
        await page.locator("#body-Mars").waitFor();
        assert(
          (await toggle().getAttribute("aria-expanded")) === "true",
          "closed in the same visit",
        );
        await page.reload();
        await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
        assert(
          (await toggle().getAttribute("aria-expanded")) === "false",
          "open on the second visit",
        );
        assert(!(await legend(page).isVisible()), "legend shown on the second visit");
        // An explicit choice wins over the default.
        await toggle().click();
        await legend(page).waitFor();
        await page.reload();
        await page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
        assert((await toggle().getAttribute("aria-expanded")) === "true", "chosen open not kept");
      } finally {
        await context.close();
      }
    },
  );

  await step("TASK-0109: at 1440x900 nothing covers the view and the transport fits", async () => {
    const { context, page } = await open({ width: 1440, height: 900 });
    try {
      const g = await page.evaluate(() => {
        const c = document.querySelector(".plate-view canvas").getBoundingClientRect();
        let area = 0;
        for (const el of document.querySelectorAll(".plate-legend, .plate-dock > *")) {
          const r = el.getBoundingClientRect();
          const x = Math.min(r.right, c.right) - Math.max(r.left, c.left);
          const y = Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top);
          if (x > 0 && y > 0) area += x * y;
        }
        const reset = [...document.querySelectorAll("button")].find((b) =>
          /^Reset to the starting system/.test(b.textContent.trim()),
        );
        return {
          share: area / (c.width * c.height),
          height: c.height,
          width: c.width,
          play: document.querySelector("#play-button").getBoundingClientRect().bottom,
          reset: reset.getBoundingClientRect().bottom,
        };
      });
      console.log(
        `  canvas ${Math.round(g.width)}x${Math.round(g.height)}, covered ${(g.share * 100).toFixed(0)} %, Play ${Math.round(g.play)}, Reset ${Math.round(g.reset)}`,
      );
      assert(g.share === 0, `controls cover ${(g.share * 100).toFixed(0)} % of the view`);
      assert(g.height >= 360, `canvas only ${g.height} px tall`);
      assert(g.play <= 900 && g.reset <= 900, `transport below the fold: ${g.play}, ${g.reset}`);
      const scroll = await page.evaluate(() => document.documentElement.scrollHeight);
      assert(scroll <= 900, `the page scrolls: ${scroll} px`);
    } finally {
      await context.close();
    }
  });

  await step(
    "TASK-0109 M6: M☉, kpc and Myr are expanded in visible text before first use",
    async () => {
      const pages = [
        ["#/stars-life", /life of a star/i, ["M☉"], /solar masses \(M☉\)/],
        ["#/galaxies", /galaxy collisions/i, ["Myr", "kpc", "M☉"], /Myr is a million years/],
        ["#/stars", /nearby stars/i, ["M☉"], /solar masses \(M☉\)/],
      ];
      for (const [hash, name, symbols, expansion] of pages) {
        const { context, page } = await open(undefined, { hash });
        try {
          await page.getByRole("heading", { level: 1, name }).waitFor();
          await page.waitForTimeout(800);
          const text = await page.locator("main").innerText();
          const m = expansion.exec(text);
          assert(m, `${hash}: no expansion ${expansion}`);
          for (const s of symbols) {
            const first = text.indexOf(s);
            assert(first >= 0, `${hash}: ${s} not used`);
            // The expansion sentence itself is the first use, or comes before it.
            const explained = text.slice(0, first + 80);
            const words = {
              "M☉": /solar mass/,
              kpc: /kiloparsec/,
              Myr: /million years/,
            }[s];
            assert(words.test(explained), `${hash}: ${s} at ${first} before it is explained`);
          }
        } finally {
          await context.close();
        }
      }
    },
  );
}
