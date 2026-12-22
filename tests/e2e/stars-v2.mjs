// TASK-0084: the 25 pc catalogue view on #/stars (docs/contracts/catalog-v2.md, view half), plus
// HCI-0080 H1 (page title after leaving #/stars) and L9 (map labels follow text zoom). Called
// from smoke.mjs with its browser and URL.
//
// Three data modes, chosen per test by request interception:
// - "fixture": the generated fixture (tests/e2e/fixtures/stars-v2/generate.mjs, fake
//   "FIXTURE-" source_ids, ~5000 rows) is served in place of data/stars-v2/*. The app and dist/
//   never contain it.
// - "absent": data/stars-v2/index.json answers 404, as in a build without the catalogue.
// - "real": no interception; the build's own files from TASK-0083 (skipped if not present).
// Set STARS_V2_SHOT=<dir> to also save screenshots there.
import "./ts-hooks.mjs";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateFixture } from "./fixtures/stars-v2/generate.mjs";

const { LABS, ROUTES } = await import("../../apps/web/src/routes.ts");
const REAL_INDEX = fileURLToPath(new URL("../../dist/data/stars-v2/index.json", import.meta.url));

/**
 * TASK-0094 (CLAUDE-0092 L2): a name-only match is never "verified", so the fixture's index rows
 * get the real Gaia source_ids of the verified index rows (the other rows stay name-only matches).
 * The tile sha256s in index.json are recomputed. Still served only by request interception.
 */
function withVerifiedIds(fixture) {
  const nearby = JSON.parse(
    readFileSync(new URL("../../apps/web/public/data/nearby-stars.json", import.meta.url), "utf8"),
  );
  const ids = new Map(
    nearby.rows
      .filter((r) => r.verification.status === "verified")
      .map((r) => [r.name, r.verification.gaiaDr3SourceId]),
  );
  const files = new Map(fixture.files);
  const index = JSON.parse(files.get("index.json"));
  const at = index.columns.indexOf("source_id");
  const nameAt = index.columns.indexOf("name");
  for (const t of index.tiles) {
    const tile = JSON.parse(files.get(t.file));
    for (const row of tile.rows) if (ids.has(row[nameAt])) row[at] = ids.get(row[nameAt]);
    const text = JSON.stringify(tile);
    files.set(t.file, text);
    t.sha256 = createHash("sha256").update(text).digest("hex");
  }
  files.set("index.json", JSON.stringify(index));
  return { ...fixture, files };
}

const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

export async function runStarsV2Tests({ browser, url, step, axeSource }) {
  const fixture = withVerifiedIds(generateFixture({ count: 5000 }));
  const total = fixture.rows;
  const totalText = total.toLocaleString("en");
  const shotDir = process.env.STARS_V2_SHOT ?? null;

  const open = async ({ mode = "fixture", tileDelayMs = 0, viewport, log = [] } = {}) => {
    const context = await browser.newContext({
      viewport: viewport ?? { width: 1440, height: 1000 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    if (mode !== "real")
      await page.route("**/data/stars-v2/*", async (route) => {
        const name = new URL(route.request().url()).pathname.split("/").pop();
        log.push(name);
        if (mode === "netfail") return route.abort("internetdisconnected");
        const body = mode === "fixture" ? fixture.files.get(name) : undefined;
        if (body === undefined) return route.fulfill({ status: 404, body: "not found" });
        if (name !== "index.json" && tileDelayMs > 0)
          await new Promise((r) => setTimeout(r, tileDelayMs));
        return route.fulfill({ status: 200, contentType: "application/json", body });
      });
    await page.goto(`${url}#/stars`);
    await page.getByRole("heading", { level: 1, name: "Nearby stars" }).waitFor();
    return { context, page, errors, log };
  };
  const status = (page) => page.locator(".stars-v2-status [role=status]");
  const loaded = (page, n = totalText) =>
    status(page)
      .filter({ hasText: `Loaded ${n} of ${n} stars` })
      .waitFor();
  const indexTable = (page) => page.getByRole("table", { name: /star systems within 5 parsecs/i });
  const gaiaTable = (page) => page.getByRole("table", { name: /Gaia DR3 stars within 25 parsecs/ });
  const canvas = (page) => page.locator(".stars-canvas");
  const selected = (page) => canvas(page).getAttribute("data-selected");
  const rowCount = async (page) => Number(await gaiaTable(page).getAttribute("aria-rowcount")) - 1;

  await step("stars v2: without index.json the 53-row view stays, with a notice", async () => {
    const { context, page, errors } = await open({ mode: "absent" });
    try {
      await status(page)
        .filter({ hasText: /not installed in this build/ })
        .waitFor();
      const rows = await indexTable(page).locator("tbody tr").count();
      assert(rows >= 50 && rows <= 60, `${rows} index rows`);
      assert((await gaiaTable(page).count()) === 0, "Gaia table shown without data");
      assert((await page.getByRole("alert").count()) === 0, "absent data raised an alert");
      assert(errors.filter((e) => !/404/.test(e)).length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("stars v2: tiles load nearest-first with progressive status", async () => {
    const log = [];
    const { context, page } = await open({ tileDelayMs: 250, log });
    try {
      const seen = new Set();
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        const t = await status(page).innerText();
        const m = /Loaded ([\d,]+) of/.exec(t);
        if (m) seen.add(m[1]);
        if (m && m[1] === totalText) break;
        await page.waitForTimeout(40);
      }
      assert(seen.has(totalText), `never fully loaded; saw ${[...seen]}`);
      assert(seen.size >= 3, `status did not progress through tiles: ${[...seen]}`);
      const want = ["index.json", "shell-0-5.json", "shell-5-10.json", "shell-10-15.json"];
      assert(log.slice(0, 4).join() === want.join(), `request order ${log.join()}`);
      // The 53-row index stays the default table, with its verified labels.
      const first = await indexTable(page)
        .locator("tbody th[scope=row] button")
        .first()
        .innerText();
      assert(first === "Proxima Centauri", `index table first row ${first}`);
    } finally {
      await context.close();
    }
  });

  await step(
    "stars v2: virtualised table sorts, filters and keeps its accessible name",
    async () => {
      const { context, page } = await open();
      try {
        await loaded(page);
        const table = gaiaTable(page);
        assert((await rowCount(page)) === total, `aria-rowcount ${await rowCount(page)}`);
        const domRows = await table.locator("tbody tr[aria-rowindex]").count();
        assert(domRows > 5 && domRows < 60, `${domRows} rows in the DOM (not virtualised?)`);
        // Keyboard sort: Enter on the distance header reverses it to descending.
        await table.getByRole("button", { name: /^Distance/ }).focus();
        await page.keyboard.press("Enter");
        const sortState = await table.locator("thead th").nth(1).getAttribute("aria-sort");
        assert(sortState === "descending", `aria-sort ${sortState}`);
        const farPc = await table.locator("tbody tr[aria-rowindex] td").first().innerText();
        assert(Number.parseFloat(farPc) >= 24, `farthest row ${farPc}`);
        // Scrolling far down renders rows from deep in the list, still few in the DOM.
        await page.locator(".stars-vscroll").evaluate((el) => {
          el.scrollTop = el.scrollHeight / 2;
        });
        await page.waitForFunction(() => {
          const r = document.querySelector(".stars-gaia-table tbody tr[aria-rowindex]");
          return Number(r?.getAttribute("aria-rowindex")) > 1000;
        });
        assert((await table.locator("tbody tr[aria-rowindex]").count()) < 60, "rows piled up");
        // Filters: verified index systems only; Gaia only; then drop the outer shell.
        await page.getByRole("radio", { name: "Verified index systems" }).check();
        const verified = await rowCount(page);
        assert(verified > 0 && verified < 60, `${verified} verified rows`);
        const labels = await table.locator("tbody tr[aria-rowindex] td:last-child").allInnerTexts();
        assert(
          labels.every((l) => l === "Verified index system"),
          `labels ${[...new Set(labels)]}`,
        );
        await page.getByRole("radio", { name: "Gaia only" }).check();
        const gaiaOnly = await rowCount(page);
        assert(gaiaOnly > 4500 && gaiaOnly < total, `${gaiaOnly} Gaia-only rows`);
        await page.getByRole("checkbox", { name: /^20–25 pc/ }).uncheck();
        const fewer = await rowCount(page);
        assert(fewer < gaiaOnly * 0.75, `shell filter ${gaiaOnly} → ${fewer}`);
        const mapPoints = Number(await canvas(page).getAttribute("data-points"));
        assert(mapPoints === fewer, `map shows ${mapPoints} points, table ${fewer}`);
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "stars v2: a Gaia point is picked on the map; details label derived values",
    async () => {
      const { context, page } = await open();
      try {
        await loaded(page);
        const table = gaiaTable(page);
        await page.getByRole("radio", { name: "Gaia only" }).check();
        // The intrinsically brightest Gaia-only star: never culled by the LOD.
        await table.getByRole("button", { name: /^Abs\. G/ }).click();
        await table.locator("tbody th[scope=row] button").first().click();
        const id = await selected(page);
        assert(id?.startsWith("gaia:FIXTURE-"), `selected ${id}`);
        const details = await page.locator(".stars-details").innerText();
        assert(/derived from Gaia parallax \(1\/ϖ, no bias correction\)/.test(details), details);
        // Zoom out until the point is well inside the map, then click it after selecting another.
        const size = await canvas(page).boundingBox();
        const at = async () => [
          Number(await canvas(page).getAttribute("data-selected-x")),
          Number(await canvas(page).getAttribute("data-selected-y")),
        ];
        const inside = ([px, py]) =>
          px > 20 && py > 20 && px < size.width - 20 && py < size.height - 20;
        for (let i = 0; i < 12 && !inside(await at()); i++) {
          await page.getByRole("button", { name: "Zoom out" }).click();
          await page.waitForTimeout(50);
        }
        const [x, y] = await at();
        assert(inside([x, y]), `selected point never came into view (${x}, ${y})`);
        await indexTable(page).getByRole("button", { name: "Tau Ceti", exact: true }).click();
        await page.waitForFunction(
          () =>
            document.querySelector(".stars-canvas")?.getAttribute("data-selected") === "tau-ceti",
        );
        await canvas(page).click({ position: { x, y } });
        await page.waitForFunction(() =>
          document
            .querySelector(".stars-canvas")
            ?.getAttribute("data-selected")
            ?.startsWith("gaia:"),
        );
        // The reticle position updates one render after the selection: wait for it to settle.
        await page
          .waitForFunction(
            ([cx, cy]) => {
              const el = document.querySelector(".stars-canvas");
              const dx = Number(el?.getAttribute("data-selected-x")) - cx;
              const dy = Number(el?.getAttribute("data-selected-y")) - cy;
              return Math.hypot(dx, dy) <= 1.5;
            },
            [x, y],
            { timeout: 3000 },
          )
          .catch(() => {});
        const px = Number(await canvas(page).getAttribute("data-selected-x"));
        const py = Number(await canvas(page).getAttribute("data-selected-y"));
        assert(
          Math.hypot(px - x, py - y) <= 1.5,
          `picked a point at ${px},${py}, clicked ${x},${y}`,
        );
        const drawn = Number(await canvas(page).getAttribute("data-points-drawn"));
        const all = Number(await canvas(page).getAttribute("data-points"));
        assert(drawn > 0 && drawn <= all, `drawn ${drawn} of ${all}`);
      } finally {
        await context.close();
      }
    },
  );

  const frameTime = async (page, what) => {
    const map = page.getByRole("application", { name: /star map/i });
    await map.focus();
    for (let i = 0; i < 12; i++) await page.keyboard.press("-"); // widest view: all 25 pc
    const result = await page.evaluate(async () => {
      const el = document.querySelector(".stars-canvas");
      const frames = [];
      const handler = [];
      let last = performance.now();
      await new Promise((done) => {
        const t0 = performance.now();
        const tick = (now) => {
          frames.push(now - last);
          last = now;
          const a = performance.now();
          el.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
          handler.push(performance.now() - a);
          if (now - t0 < 3000) requestAnimationFrame(tick);
          else done();
        };
        requestAnimationFrame(tick);
      });
      return {
        frames: frames.slice(5),
        handler: handler.slice(5),
        points: Number(el.getAttribute("data-points")),
        drawn: Number(el.getAttribute("data-points-drawn")),
      };
    });
    const f95 = pct(result.frames, 95);
    console.log(
      `  ${what}: ${result.points} points (${result.drawn} drawn after LOD), frame p50 ${pct(result.frames, 50).toFixed(1)} ms, p95 ${f95.toFixed(1)} ms; draw handler p50 ${pct(result.handler, 50).toFixed(2)} ms, p95 ${pct(result.handler, 95).toFixed(2)} ms; ${result.frames.length} frames`,
    );
    // Generous bound for a shared, headless machine: the point is that it does not collapse.
    assert(f95 < 100, `frame p95 ${f95.toFixed(1)} ms`);
    return result;
  };

  await step("stars v2: frame time with ~5000 points (rotate every frame)", async () => {
    const { context, page } = await open();
    try {
      await loaded(page);
      const r = await frameTime(page, "fixture");
      assert(r.points > 4500, `${r.points} points`);
      if (shotDir) await page.screenshot({ path: join(shotDir, "stars-v2-fixture-1440.png") });
    } finally {
      await context.close();
    }
  });

  await step("stars v2: the build's real Gaia files load, match the index and render", async () => {
    if (!existsSync(REAL_INDEX)) {
      console.log("  no dist/data/stars-v2/index.json in this build: skipped");
      return;
    }
    const { context, page, errors } = await open({ mode: "real" });
    try {
      await status(page)
        .filter({ hasText: /Loaded ([\d,]+) of \1 stars/ })
        .waitFor()
        .catch(() => {});
      const t = await status(page).innerText();
      const m = /Loaded ([\d,]+) of ([\d,]+) stars \(5 of 5/.exec(t);
      assert(m && m[1] === m[2], `status: ${t}`);
      assert((await page.getByRole("alert").count()) === 0, "real data raised an alert");
      const r = await frameTime(page, `real (${m[1]} rows)`);
      assert(r.points > 5000, `${r.points} real points`);
      if (shotDir) await page.screenshot({ path: join(shotDir, "stars-v2-real-1440.png") });
      await page.getByRole("radio", { name: "Verified index systems" }).check();
      const verified = await rowCount(page);
      assert(verified === 39, `${verified} verified index systems`);
      // TASK-0094 (CLAUDE-0092 M1): no Gaia row is called Sirius A, 61 Cygni A or GJ 1245 A.
      for (const name of ["Sirius A", "61 Cygni A", "GJ 1245 A"]) {
        const n = await gaiaTable(page).getByRole("button", { name, exact: true }).count();
        assert(n === 0, `${name} still names a Gaia row`);
      }
      // L3: members of index systems are labelled and filtered as members, not "Gaia only".
      await page.getByRole("radio", { name: "Other members of index systems" }).check();
      const members = await rowCount(page);
      assert(members === 11, `${members} member rows`);
      const memberText = await gaiaTable(page).locator("tbody").innerText();
      assert(/Member of the 61 Cygni system \(61 Cygni A\)/.test(memberText), memberText);
      assert(/Gliese 65 system/.test(memberText), "Gliese 65 members not labelled");
      await page.getByRole("radio", { name: "Gaia only" }).check();
      const onlyText = await gaiaTable(page).locator("tbody").innerText();
      assert(!/5140693571158946048|5140693571158739840/.test(onlyText), "Gliese 65 in Gaia only");
      // L6: the credit and licence are visible without opening the details.
      const credit = page.locator(".stars-gaia-credit").first();
      assert(await credit.isVisible(), "Gaia credit not visible");
      const creditText = await credit.innerText();
      assert(/Credit: ESA, Gaia DPAC \(CC BY-NC 3\.0 IGO\)/.test(creditText), creditText);
      await page.getByRole("radio", { name: "Verified index systems" }).check();
      // A verified match selects the index row (shared id) and keeps the index details.
      await gaiaTable(page).getByRole("button", { name: "Proxima Centauri", exact: true }).click();
      assert((await selected(page)) === "proxima-centauri", `selected ${await selected(page)}`);
      const prov = page.locator(".stars-gaia .stars-provenance");
      await prov.locator("summary").click();
      const provText = await prov.innerText();
      assert(/CC BY-NC 3\.0 IGO/.test(provText), `licence: ${provText.slice(0, 200)}`);
      assert(/ESA, Gaia DPAC/.test(provText), "credit line missing");
      // (frame time measured above, before the filters change)
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
  });

  await step("stars v2: name sort puts unnamed rows last (CLAUDE-0092 L1)", async () => {
    const { context, page } = await open();
    try {
      await loaded(page);
      const table = gaiaTable(page);
      const firstName = () => table.locator("tbody th[scope=row] button").first().innerText();
      await table.getByRole("button", { name: /^Name or source_id/ }).click();
      const up = await firstName();
      assert(!/^Gaia DR3 /.test(up), `Name ▲ starts with ${up}`);
      await table.getByRole("button", { name: /^Name or source_id/ }).click();
      const down = await firstName();
      assert(!/^Gaia DR3 /.test(down), `Name ▼ starts with ${down}`);
    } finally {
      await context.close();
    }
  });

  await step(
    "stars v2: a focused row keeps focus when scrolled away (CLAUDE-0092 L4)",
    async () => {
      const { context, page } = await open();
      try {
        await loaded(page);
        const row = gaiaTable(page).getByRole("button", { name: "Lalande 21185", exact: true });
        await row.focus();
        await page.locator(".stars-vscroll").evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        await page.waitForFunction(() => {
          const r = [...document.querySelectorAll(".stars-gaia-table tbody tr[aria-rowindex]")];
          return r.some((x) => Number(x.getAttribute("aria-rowindex")) > 4000);
        });
        await page.waitForTimeout(100);
        const active = await page.evaluate(() => ({
          tag: document.activeElement?.tagName,
          text: document.activeElement?.textContent,
        }));
        assert(active.text === "Lalande 21185", `focus went to ${active.tag} "${active.text}"`);
        // The kept row still carries its own place in the table.
        const kept = await page.evaluate(
          () => document.activeElement?.closest("tr")?.getAttribute("aria-rowindex") ?? null,
        );
        assert(Number(kept) > 1 && Number(kept) < 100, `kept row aria-rowindex ${kept}`);
      } finally {
        await context.close();
      }
    },
  );

  await step("stars v2: a failed index.json request raises an alert (CLAUDE-0092 L5)", async () => {
    const { context, page } = await open({ mode: "netfail" });
    try {
      await status(page)
        .filter({ hasText: /could not be loaded/ })
        .waitFor();
      const text = await status(page).innerText();
      assert(!/not installed/.test(text), text);
      const alert = await page.locator(".stars-v2-status [role=alert]").innerText();
      assert(/index\.json could not be requested/.test(alert), `alert: ${alert}`);
      const rows = await indexTable(page).locator("tbody tr").count();
      assert(rows >= 50 && rows <= 60, `${rows} index rows`);
    } finally {
      await context.close();
    }
  });

  await step(
    "stars v2: the Gaia credit is visible without expanding (CLAUDE-0092 L6)",
    async () => {
      const { context, page } = await open();
      try {
        await loaded(page);
        const credit = page.locator(".stars-gaia-credit");
        assert(
          (await credit.count()) > 0 && (await credit.first().isVisible()),
          "no visible credit",
        );
        // The fixture's licence text is its own; the real build's is checked in the real-data step.
        for (const c of await credit.all()) {
          const t = await c.innerText();
          assert(/Gaia DR3 data: Credit: ESA, Gaia DPAC \(.+\)/.test(t), t);
        }
      } finally {
        await context.close();
      }
    },
  );

  await step(
    "stars v2: masthead and Home view cover 25 pc with Gaia (CLAUDE-0092 L8)",
    async () => {
      const { context, page } = await open();
      try {
        await loaded(page);
        const masthead = await page.locator(".stars-masthead .stars-sub").innerText();
        assert(/25 parsecs/.test(masthead), `masthead: ${masthead}`);
        const home = Number(await canvas(page).getAttribute("data-view-distance"));
        assert(home >= 60 && home <= 70, `Home distance with Gaia ${home}`);
        await page.getByRole("button", { name: "Zoom in" }).click();
        await page.getByRole("button", { name: "Reset view" }).click();
        const reset = Number(await canvas(page).getAttribute("data-view-distance"));
        assert(reset === home, `Reset view gave ${reset}, Home ${home}`);
      } finally {
        await context.close();
      }
      const absent = await open({ mode: "absent" });
      try {
        await status(absent.page)
          .filter({ hasText: /not installed/ })
          .waitFor();
        const d = Number(await canvas(absent.page).getAttribute("data-view-distance"));
        assert(d === 13, `index-only Home distance ${d}`);
        const masthead = await absent.page.locator(".stars-masthead .stars-sub").innerText();
        assert(!/25 parsecs/.test(masthead), `masthead without Gaia: ${masthead}`);
      } finally {
        await absent.context.close();
      }
    },
  );

  await step("stars v2: axe clean with the catalogue loaded; fits 320 px", async () => {
    const { context, page, errors } = await open();
    try {
      await loaded(page);
      await gaiaTable(page).locator("tbody th[scope=row] button").nth(3).click();
      await page.evaluate(axeSource);
      const result = await page.evaluate(async () => {
        const r = await window.axe.run(document);
        return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
      });
      for (const v of result) console.log(`  axe ${v.impact}: ${v.id} (${v.nodes} nodes)`);
      const blocking = result.filter((v) => v.impact === "serious" || v.impact === "critical");
      assert(blocking.length === 0, `${blocking.length} serious/critical violation(s)`);
      if (result.length === 0) console.log("  axe: 0 violations");
      assert(errors.length === 0, errors.join(" | "));
    } finally {
      await context.close();
    }
    const narrow = await open({ viewport: { width: 320, height: 800 } });
    try {
      await loaded(narrow.page);
      const w = await narrow.page.evaluate(() => document.documentElement.scrollWidth);
      assert(w <= 320, `page is ${w}px wide at 320 px`);
      if (shotDir) await narrow.page.screenshot({ path: join(shotDir, "stars-v2-320.png") });
    } finally {
      await narrow.context.close();
    }
  });

  await step("stars v2: map labels scale with 200% text (HCI-0080 L9)", async () => {
    const { context, page } = await open({ mode: "absent" });
    try {
      await indexTable(page).getByRole("button", { name: "Sirius A", exact: true }).click();
      // Label backings are opaque boxes of one height; the most common vertical run of opaque
      // overlay pixels (sampled every 8 px across the map) is that height, in CSS px.
      const labelHeight = () =>
        page.evaluate(() => {
          const c = document.querySelector(".stars-overlay");
          const ratio = c.width / c.clientWidth;
          const data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
          const counts = new Map();
          for (let x = 0; x < c.width; x += Math.round(8 * ratio)) {
            let run = 0;
            for (let y = 0; y <= c.height; y++) {
              const a = y < c.height ? data[(y * c.width + x) * 4 + 3] : 0;
              if (a > 100) run++;
              else {
                if (run >= 10 * ratio) counts.set(run, (counts.get(run) ?? 0) + 1);
                run = 0;
              }
            }
          }
          const [mode] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [0];
          return mode / ratio;
        });
      const redraw = async () => {
        await page.getByRole("button", { name: "Turn left" }).click();
        await page.getByRole("button", { name: "Turn right" }).click();
      };
      await redraw();
      const normal = await labelHeight();
      await page.addStyleTag({ content: "html { font-size: 32px !important; }" });
      await redraw();
      const zoomed = await labelHeight();
      console.log(`  selected label ${normal} px tall at 100% text, ${zoomed} px at 200%`);
      assert(normal >= 15 && zoomed >= normal * 1.8, `label ${normal} → ${zoomed} px`);
      if (shotDir) await page.screenshot({ path: join(shotDir, "stars-text200.png") });
    } finally {
      await context.close();
    }
  });

  await step("HCI-0080 H1: the title follows the route after leaving #/stars", async () => {
    const { context, page } = await open({ mode: "absent" });
    try {
      const html = await (await page.request.get(url)).text();
      const appTitle = /<title>([^<]*)<\/title>/.exec(html)?.[1];
      const titleOf = (lab) => ROUTES.find((r) => r.id === lab.id)?.title ?? appTitle;
      const wrong = [];
      for (const lab of LABS.filter((l) => l.id !== "stars")) {
        await page.goto(`${url}#/stars`);
        await page.getByRole("heading", { level: 1, name: "Nearby stars" }).waitFor();
        await page.getByRole("link", { name: lab.label, exact: true }).first().click();
        await page.waitForFunction((h) => window.location.hash === h, lab.hash);
        // The bug restored the old title ~400 ms after the new route had set its own.
        await page.waitForTimeout(1200);
        const got = await page.title();
        if (got !== titleOf(lab)) wrong.push(`${lab.hash}: "${got}"`);
      }
      assert(wrong.length === 0, `wrong titles after leaving #/stars: ${wrong.join(", ")}`);
      console.log(`  ${LABS.length - 1} routes keep their own title after #/stars`);
    } finally {
      await context.close();
    }
  });
}
