// TASK-0048: "Life of a star" at #/stars-life, in Chrome against the real lab.wasm worker.
// Called from smoke.mjs with its browser, URL and step(). Written against roles and labels.
// Expected values are stated here independently of the app: t_MS(1 M☉) ≈ 11.0 Gyr and the Sun at
// 4.57 Gyr (TASK-0034's recorded values), the literature ranges (ASTRO_MODELS.md "End states"),
// and t_KH = GM²/(RL) recomputed from the page's own zero-age readouts.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { readNumber } from "./relativity.mjs";

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const G = 6.6743e-11;
const MSUN = 1.327_124_400_412_794_2e20 / G;
const LSUN = 3.828e26;
const RSUN = 6.957e8;
const YEAR = 365.25 * 86_400;

export async function runStellarTests({ browser, url, step }) {
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const near = (actual, expected, rel, what) =>
    assert(
      Math.abs(actual - expected) <= rel * Math.abs(expected),
      `${what}: ${actual} vs ${expected} (rel tol ${rel})`,
    );
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));

  const section = (name) => page.getByRole("region", { name });
  const choose = () => section(/^choose a star/i);
  const birth = () => section(/^birth/i);
  const main = () => section(/^main sequence/i);
  const after = () => section(/^after the main sequence/i);
  /** The <dd> after the <dt> whose text starts with `label`, once it has a value. */
  const value = async (scope, label) => {
    const dd = scope
      .locator("dt", { hasText: new RegExp(`^${label}`) })
      .first()
      .locator("xpath=following-sibling::dd[1]");
    await page.waitForFunction(
      (el) => el && !/^…/.test(el.textContent ?? ""),
      await dd.elementHandle(),
    );
    return (await dd.innerText()).trim();
  };
  /** Waits until `label`'s readout in `scope` satisfies `ok`. */
  const until = async (scope, label, ok, what) => {
    for (let i = 0; i < 100; i += 1) {
      const text = await value(scope, label);
      if (ok(text)) return text;
      await page.waitForTimeout(50);
    }
    throw new Error(`${what}: "${await value(scope, label)}"`);
  };
  const years = (text) => {
    const n = readNumber(text);
    if (/trillion/.test(text)) return n * 1e12;
    if (/billion/.test(text)) return n * 1e9;
    if (/million/.test(text)) return n * 1e6;
    return n;
  };
  const preset = async (label) => {
    const b = choose().getByRole("button", { name: label, exact: true });
    await b.click();
    assert((await b.getAttribute("aria-pressed")) === "true", `${label} not pressed`);
  };

  try {
    const loaded = await step("TASK-0048: #/stars-life loads the Life of a star page", async () => {
      const response = await page.goto(`${url}#/stars-life`, { waitUntil: "load" });
      assert(response?.ok(), `HTTP ${response?.status()}`);
      await page.getByRole("heading", { level: 1, name: /life of a star/i }).waitFor();
      const current = page
        .getByRole("navigation", { name: "Labs" })
        .getByRole("link", { name: "Life of a star" });
      assert((await current.getAttribute("aria-current")) === "page", "link is not current");
      await main().waitFor();
      assert((await page.title()).includes("Life of a star"), `title ${await page.title()}`);
    });
    if (!loaded) return;

    await step("TASK-0048: 1 M☉ lives ≈ 11.0 Gyr and ends as a white dwarf", async () => {
      const life = await value(choose(), "Main-sequence lifetime");
      near(years(life), 11.0e9, 0.01, "t_MS(1 M☉)");
      assert((await value(choose(), "Likely remnant")) === "white dwarf", "remnant");
      const tag = await choose()
        .locator("dt", { hasText: /^Main-sequence lifetime/ })
        .innerText();
      assert(tag.includes("Hurley et al. 2000"), `lifetime label: ${tag}`);
    });

    await step("TASK-0048: the Sun at 4.57 Gyr (L 0.956, R 0.985 L☉/R☉, 5752 K)", async () => {
      const M = main();
      const box = M.getByRole("textbox", { name: /age, exact/i });
      await box.fill("4570");
      await box.blur();
      await until(M, "Age", (t) => Math.abs(years(t) - 4.57e9) < 1e6, "age");
      near(readNumber(await value(M, "Luminosity")), 0.955962, 2e-4, "L");
      near(readNumber(await value(M, "Radius")), 0.984707, 2e-4, "R");
      near(readNumber(await value(M, "Surface temperature")), 5751.5, 2e-4, "T_eff");
      near(readNumber(await value(M, "Fraction of the main-sequence")), 0.415, 3e-3, "tau");
      // The preset gives the same age.
      await box.fill("0");
      await box.blur();
      await until(M, "Age", (t) => readNumber(t) === 0, "age reset");
      await M.getByRole("button", { name: /sun’s age/i }).click();
      await until(M, "Age", (t) => Math.abs(years(t) - 4.57e9) < 1e6, "Sun's age preset");
      const label = await M.locator("dt", { hasText: /^Luminosity/ }).innerText();
      assert(label.includes("Empirical fit"), `classification: ${label}`);
    });

    await step("TASK-0048: birth gives t_KH = GM²/(RL) as an order of magnitude", async () => {
      const B = birth();
      const L = readNumber(await value(B, "Zero-age luminosity")) * LSUN;
      const R = readNumber(await value(B, "Zero-age radius")) * RSUN;
      near(L / LSUN, 0.698, 2e-3, "ZAMS L");
      const expected = (G * MSUN * MSUN) / (R * L) / YEAR; // ≈ 5.1e7 yr
      const shown = await value(B, "Kelvin–Helmholtz time");
      near(years(shown), expected, 0.25, "t_KH");
      const text = await B.innerText();
      for (const s of ["Order of magnitude", "Descriptive — not computed in this lab"]) {
        assert(text.includes(s), `missing "${s}"`);
      }
    });

    await step("TASK-0048: the HR diagram and its table alternatives", async () => {
      const M = main();
      await M.getByRole("img", { name: /hertzsprung–russell diagram/i }).waitFor();
      const desc = await M.locator("svg desc").textContent();
      assert(/track runs from/.test(desc ?? ""), `desc: ${desc}`);
      for (const kind of ["zams", "track", "start", "end", "now", "sun"]) {
        assert((await M.locator(`svg[role="img"] .star-${kind}`).count()) === 1, `mark ${kind}`);
      }
      await M.getByText("The track as a table").click();
      await M.getByText("The zero-age main sequence as a table").click();
      const tables = M.getByRole("table");
      assert((await tables.nth(0).locator("tbody tr").count()) === 11, "track rows");
      assert((await tables.nth(1).locator("tbody tr").count()) === 4, "ZAMS rows");
      const firstRow = await tables.nth(0).locator("tbody tr").first().innerText();
      assert(firstRow.startsWith("0"), `first row ${firstRow}`);
      // Zoom to this star: the frame fits the 1 M☉ track (5465–5829 K), so 50k leaves the axis.
      const ticks = () => M.locator("svg[role=img] .rel-axis text").allTextContents();
      assert((await ticks()).includes("50k"), "whole frame lacks the 50k tick");
      await M.getByRole("radio", { name: "Zoom to this star" }).check();
      await M.getByRole("img", { name: /zoomed to this star/i }).waitFor();
      const zoomed = await ticks();
      assert(!zoomed.includes("50k") && zoomed.includes("5,500"), `zoomed ticks ${zoomed}`);
      await M.getByRole("radio", { name: /all stars/i }).check();
    });

    await step("TASK-0048: 8 M☉ says “white dwarf or neutron star”, with 7–10 M☉", async () => {
      await preset("8 M☉");
      const A = after();
      await A.getByText(/expected to end as a white dwarf or neutron star/).waitFor();
      await A.getByText(/7–10 M☉ may form either a white dwarf or a neutron star/).waitFor();
      const text = await A.innerText();
      assert(text.includes("Descriptive — not computed in this lab"), "descriptive label");
      for (const s of ["Super-AGB", "Heger", "Smartt", "Doherty", "Sukhbold", "Hurley"]) {
        assert(text.includes(s), `missing "${s}"`);
      }
      const life = years(await value(choose(), "Main-sequence lifetime"));
      near(life, 3.715e7, 0.01, "t_MS(8 M☉)");
    });

    await step("TASK-0048: 30 M☉ and 3 M☉ timelines", async () => {
      await preset("30 M☉");
      const A = after();
      await A.getByText(/expected to end as a neutron star or black hole/).waitFor();
      await A.getByText(/between 15 and 25 M☉/).waitFor();
      await preset("3 M☉");
      await A.getByText(/expected to end as a white dwarf\./).waitFor();
      assert((await A.getByText(/^Uncertain/).count()) === 0, "uncertainty shown for 3 M☉");
      await A.getByText("Planetary nebula and white dwarf.").waitFor();
    });

    await step(
      "TASK-0048: keyboard — Home/End on the mass slider, invalid entry kept",
      async () => {
        const slider = choose().getByRole("slider", { name: /initial mass/i });
        await slider.focus();
        await page.keyboard.press("End");
        assert((await slider.getAttribute("aria-valuetext")) === "100 M☉", "End is not 100 M☉");
        await until(choose(), "Likely remnant", (t) => t === "neutron star or black hole", "100");
        await page.keyboard.press("Home");
        assert((await slider.getAttribute("aria-valuetext")) === "0.1 M☉", "Home is not 0.1 M☉");
        await until(choose(), "Likely remnant", (t) => t === "white dwarf", "0.1");
        await choose()
          .getByText(/longer than the age of the universe/)
          .waitFor();
        const box = choose().getByRole("textbox", { name: /initial mass, exact/i });
        await box.fill("200");
        assert((await box.getAttribute("aria-invalid")) === "true", "200 M☉ accepted");
        await choose()
          .getByText(/Use a value from 0.1 to 100/)
          .waitFor();
        assert((await slider.getAttribute("aria-valuetext")) === "0.1 M☉", "invalid changed mass");
        await box.fill("1");
        await box.blur();
        await until(choose(), "Main-sequence lifetime", (t) => /billion/.test(t), "back to 1");
      },
    );

    await step(
      "CLAUDE-0093 L4: a kept invalid age follows the range when the mass changes it",
      async () => {
        const M = main();
        const age = M.getByRole("textbox", { name: /age, exact/i });
        const mass = choose().getByRole("textbox", { name: /initial mass, exact/i });
        const error = () =>
          age.evaluate((el) => el.closest("label")?.querySelector(".field-error")?.textContent);
        const range = async () => {
          const t = await M.locator("legend", { hasText: /^Age/ }).innerText();
          return /, (0 to [\d,.]+)/.exec(t)?.[1];
        };
        const setMass = async (m) => {
          const before = await range();
          await mass.fill(String(m));
          await mass.blur();
          for (let i = 0; i < 100 && (await range()) === before; i += 1) {
            await page.waitForTimeout(50);
          }
          assert((await range()) !== before, `age range did not change at ${m} M☉`);
        };
        assert((await mass.inputValue()) === "1", `mass ${await mass.inputValue()}`);
        await age.fill("0");
        await age.blur();
        await until(M, "Age", (t) => readNumber(t) === 0, "age 0");
        await age.fill("20000");
        await age.blur();
        const r1 = await range();
        assert(
          (await error()) === `Not applied, still 0. Use a value from ${r1}.`,
          `at 1 M☉: ${await error()}`,
        );
        // 2 M☉ lives shorter: still invalid, and the error names the new range, not the old one.
        await setMass(2);
        const r2 = await range();
        assert(r2 !== r1, `range ${r2}`);
        assert(
          (await error()) === `Not applied, still 0. Use a value from ${r2}.`,
          `at 2 M☉ (range ${r2}): ${await error()}`,
        );
        assert((await age.getAttribute("aria-invalid")) === "true", "valid at 2 M☉");
        // 0.8 M☉ lives longer than 20,000 million years: the kept error would be false, so the
        // field drops it and shows the applied value again.
        await setMass(0.8);
        assert((await error()) === "", `at 0.8 M☉ (range ${await range()}): ${await error()}`);
        assert((await age.getAttribute("aria-invalid")) === "false", "still invalid at 0.8 M☉");
        assert((await age.inputValue()) === "0", `draft ${await age.inputValue()}`);
        await setMass(1);
      },
    );

    await step("TASK-0048: section links focus their heading; nothing animates", async () => {
      await page
        .getByRole("navigation", { name: "On this page" })
        .getByRole("link", { name: "After the main sequence" })
        .click();
      await page.waitForFunction(() => document.activeElement?.id === "star-after");
      assert(page.url().endsWith("#/stars-life/after"), page.url());
      const animations = await page.evaluate(() => document.getAnimations().length);
      assert(animations === 0, `${animations} animation(s) under reduced motion`);
    });

    await step("TASK-0048: axe-core on #/stars-life (tables and details open)", async () => {
      await page.evaluate(() => {
        for (const d of document.querySelectorAll("details")) d.open = true;
      });
      await page.evaluate(axeSource);
      const result = await page.evaluate(async () => {
        const r = await window.axe.run(document);
        return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
      });
      for (const v of result) console.log(`  axe ${v.impact}: ${v.id} (${v.nodes} nodes)`);
      assert(result.length === 0, `${result.length} axe violation(s)`);
    });

    await step("TASK-0048: the lab link goes to the App and back", async () => {
      // TASK-0104 (WALKTHROUGH-0100 M9): the link returns to the current run and says so; the
      // mass is not carried over, and the text must not promise a fresh inner-system lab.
      const link = choose().getByRole("link", { name: "Back to the lab (your current run)" });
      assert((await link.getAttribute("href")) === "#/", "build link href");
      const note = await choose().locator(".star-build").innerText();
      assert(!/Opens the inner solar system/.test(note), `link note: ${note}`);
      assert(/not carried over/.test(note), `link note: ${note}`);
      await link.click();
      await page.getByRole("button", { name: /^\W*play$/i }).waitFor({ state: "visible" });
      assert(!(await page.title()).includes("Life of a star"), "title not restored");
      await page.evaluate(() => {
        window.location.hash = "#/stars-life";
      });
      await main().waitFor();
      await page.evaluate(() => {
        window.location.hash = "#/relativity";
      });
      await page.getByRole("heading", { level: 1, name: /black hole up close/i }).waitFor();
      assert((await main().count()) === 0, "stellar page still shown on #/relativity");
    });

    await step("HCI-0080 M4: at 320 px Shift+Tab never leaves a control hidden", async () => {
      // WCAG 2.4.11/2.4.12: walk focus backwards from the last control; each focused control
      // must be at least 90% visible (sampled on a 5×3 grid with elementFromPoint), so the
      // section-links bar may not cover it.
      const narrow = await browser.newContext({ viewport: { width: 320, height: 640 } });
      const p = await narrow.newPage();
      try {
        await p.goto(`${url}#/stars-life`);
        await p.getByRole("region", { name: /^main sequence/i }).waitFor();
        await p.evaluate(() => {
          const all = document.querySelectorAll("main a[href], main button, main input");
          all[all.length - 1]?.focus();
        });
        const hidden = [];
        let n = 0;
        for (; n < 80; n += 1) {
          await p.keyboard.press("Shift+Tab");
          const r = await p.evaluate(() => {
            const el = document.activeElement;
            if (!el?.closest("main")) return null;
            // A visually hidden radio in a segmented control shows its focus on its label.
            const box = el.closest("label") ?? el;
            const b = box.getBoundingClientRect();
            let seen = 0;
            for (let i = 0; i < 5; i += 1) {
              for (let j = 0; j < 3; j += 1) {
                const x = b.left + ((i + 0.5) * b.width) / 5;
                const y = b.top + ((j + 0.5) * b.height) / 3;
                const hit = document.elementFromPoint(x, y);
                if (hit && (box.contains(hit) || hit.contains(box))) seen += 1;
              }
            }
            const name = el.getAttribute("aria-label") ?? box.textContent?.trim().slice(0, 30);
            return { name: `${el.tagName} ${name}`, frac: seen / 15 };
          });
          if (r === null) break;
          if (r.frac < 0.9) hidden.push(`${r.name} (${Math.round(100 * r.frac)}%)`);
        }
        assert(n > 10, `only ${n} controls reached`);
        assert(hidden.length === 0, `controls hidden when focused: ${hidden.join("; ")}`);
        console.log(`  ${n} controls focused with Shift+Tab, each ≥ 90% visible`);
      } finally {
        await narrow.close();
      }
    });

    await step("TASK-0048: no console errors on the Life of a star page", async () => {
      assert(errors.length === 0, errors.join(" | "));
    });
  } finally {
    await context.close();
  }
}
