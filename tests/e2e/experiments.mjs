// TASK-0044: the four "What if?" experiments end to end in Chrome. Called from smoke.mjs with its
// browser, URL and step(). Keyboard-first: each card is opened, predicted and run from the
// keyboard. Observable checks:
// - black hole: loadPreset 1 + replaceStar(Sun, 5); Earth's T_eq shows "no luminous star"; after
//   N simulated days Earth's semi-major axis equals an unreplaced run of the same length, computed
//   here in Node with the same lab.wasm (tolerance 1e-9; the Rust tests find it bit-identical);
// - double Jupiter: setMass with exactly twice the mass; the card reads the doubled mass;
// - remove Jupiter: confirm (the run is customized), removeBody; Reset brings Jupiter back;
// - rogue planet: addBody + setState; its speed exceeds the escape speed at the start and after
//   the flyby, and the run never halts;
// - the black-hole run saves and replays from the library (loadPreset, replaceStar), and axe-core
//   finds no serious or critical violations with a result open.
// - TASK-0104 (WALKTHROUGH-0100 M4): the verdict and the explanation are held back at day 0. They
//   appear once the run covers the experiment's stated span (one Earth orbit for the black hole;
//   the rogue planet's closest approach) or when "Compare with my prediction" is pressed, which
//   moves focus to the verdict.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import "./ts-hooks.mjs";

const axeSource = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);
const wasmPath = fileURLToPath(new URL("../../apps/web/public/lab.wasm", import.meta.url));

/** Records commands sent to the worker and the newest snapshot it posted, at full precision. */
const RECORD = () => {
  window.__sent = [];
  window.__snapshot = null;
  window.Worker = class extends Worker {
    constructor(...args) {
      super(...args);
      this.addEventListener("message", (e) => {
        if (e.data?.type === "snapshot") window.__snapshot = e.data.snapshot;
      });
    }
    postMessage(cmd) {
      window.__sent.push(cmd);
      super.postMessage(cmd);
    }
  };
};

/** Earth's semi-major axis after `hours` steps of the unreplaced Horizons preset, in Node. */
async function referenceEarthA(hours) {
  const { asLabExports, createLab } = await import("../../apps/web/src/sim/abi.ts");
  const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {});
  const lab = createLab(asLabExports(instance.exports));
  lab.reset();
  lab.loadPreset(1);
  let left = hours;
  while (left > 0) {
    const { outcome, taken } = lab.step(Math.min(left, 20_000));
    if (!outcome.ok) throw new Error(outcome.message);
    left -= taken;
  }
  return lab.snapshot().bodies.find((b) => b.name === "Earth").derived.semiMajorAxisM;
}

export async function runExperimentTests({ browser, url, step }) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
  await page.addInitScript(RECORD);
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const button = (name) => page.getByRole("button", { name });
  const ready = () => page.locator("#play-button:enabled").waitFor({ timeout: 15_000 });
  const section = () => page.locator('section[aria-labelledby="experiments-h"]');
  const card = (question) => section().locator("details.experiment", { hasText: question });
  const sent = (type) => page.evaluate((t) => window.__sent.filter((c) => c.type === t), type);
  const snapshot = () => page.evaluate(() => window.__snapshot);
  const observation = (c, id) => c.locator(`[data-observation="${id}"]`);
  const value = async (c, id) => {
    const raw = await observation(c, id).getAttribute("data-value");
    return raw === "" || raw === null ? null : Number(raw);
  };
  const bodyNames = async () => (await snapshot()).bodies.map((b) => b.name);
  /** Opens a card, picks prediction `choice` (0-based) and runs it, all from the keyboard. */
  const runByKeyboard = async (question, choice) => {
    const c = card(question);
    await c.locator("summary").focus();
    await page.keyboard.press("Enter");
    await c.getByRole("group", { name: "What do you think will happen?" }).waitFor();
    await page.keyboard.press("Tab"); // the first radio of the group
    for (let i = 0; i < choice; i++) await page.keyboard.press("ArrowDown");
    if (choice === 0) await page.keyboard.press("Space");
    await page.keyboard.press("Tab");
    const run = c.getByRole("button", { name: "Run experiment" });
    assert(await run.evaluate((el) => el === document.activeElement), "Tab did not reach Run");
    await page.keyboard.press("Enter");
    return c;
  };
  const resultFocused = async (c) => {
    try {
      await c.getByRole("heading", { name: "What happened" }).and(page.locator(":focus")).waitFor();
    } catch (e) {
      const info = await page.evaluate(() => [
        document.activeElement?.outerHTML.slice(0, 200),
        document.querySelector(".sr-only[aria-live]")?.textContent,
        !!document.querySelector(".experiment-result"),
      ]);
      throw new Error(`${e.message.split("\n")[0]} ${JSON.stringify(info)}`);
    }
  };
  const VERDICT = /Your prediction matches the physics|You predicted:|You skipped the prediction/;
  /** M4: at day 0 the card names the span and offers the early compare, but gives no verdict. */
  const heldBack = async (c, span) => {
    assert((await c.getByText(VERDICT).count()) === 0, "the verdict is shown before the run");
    assert((await c.locator(".experiment-science").count()) === 0, "the explanation is shown");
    const pending = await c.locator(".experiment-pending").innerText();
    assert(span.test(pending), `the span is not stated: ${pending}`);
    assert(
      await c.getByRole("button", { name: "Compare with my prediction" }).isVisible(),
      "no Compare button",
    );
  };
  const play = async (ms) => {
    await page.locator("#play-button").click();
    await button(/^\W*pause$/i).waitFor();
    await page.waitForTimeout(ms);
    await button(/^\W*pause$/i).click();
    await button(/^\W*play$/i).waitFor();
  };

  try {
    let ok = await step("experiments: black hole swap keeps Earth's orbit, heat gone", async () => {
      await page.goto(url);
      await ready();
      const c = await runByKeyboard("Replace the Sun with a black hole", 1);
      await resultFocused(c);
      const loads = await sent("loadPreset");
      const swaps = await sent("replaceStar");
      assert(loads.at(-1)?.preset === 1, `loadPreset ${JSON.stringify(loads)}`);
      assert(swaps.length === 1 && swaps[0].index === 0 && swaps[0].kind === 5, "replaceStar");
      await heldBack(c, /one Earth orbit \(365 days\)/);
      assert(
        /None: no luminous star/.test(await observation(c, "earth-teq").innerText()),
        "T_eq still shown on the card",
      );
      assert((await value(c, "earth-teq")) === null, "T_eq has a value");
      assert((await bodyNames())[0] === "Sun (black hole)", "the Sun was not renamed");
      // Earth is selected and its own readout agrees.
      assert(await page.locator("#body-Earth").isChecked(), "Earth is not selected");
      await page
        .locator('section[aria-labelledby="derived-climate-h"]')
        .getByText("No luminous star in this system.")
        .first()
        .waitFor();
      await page.locator('input[name="rate"][value="60"]').check();
      await play(1500);
      // Still short of one Earth orbit: no verdict yet.
      assert((await snapshot()).elapsedS < 365 * 86_400, "ran a year already");
      assert((await c.getByText(VERDICT).count()) === 0, "verdict before one Earth orbit");
      await page.locator('input[name="rate"][value="365.25"]').check();
      while ((await snapshot()).elapsedS < 366 * 86_400) await play(800);
      // One Earth orbit covered: the verdict and the explanation appear by themselves.
      await c.getByText("Your prediction matches the physics").waitFor();
      await c.locator(".experiment-science").waitFor();
      const s = await snapshot();
      const hours = Math.round(s.elapsedS / 3600);
      assert(hours * 3600 === s.elapsedS && hours >= 24 * 365, `ran ${s.elapsedS / 86400} days`);
      const a = s.bodies.find((b) => b.name === "Earth").derived.semiMajorAxisM;
      const ref = await referenceEarthA(hours);
      const rel = Math.abs(a / ref - 1);
      assert(rel < 1e-9, `Earth a ${a} vs unreplaced ${ref} (rel ${rel})`);
      assert((await value(c, "earth-a")) === a, "the card shows a different value");
      assert(s.bodies.find((b) => b.name === "Earth").derived.equilibriumK === null, "T_eq back");
      console.log(
        `  after ${(hours / 24).toFixed(1)} days Earth a = ${(a / 1.495978707e11).toFixed(9)} au; unreplaced run: rel. difference ${rel}`,
      );
    });

    ok &&= await step("experiments: the black-hole run saves and replays", async () => {
      await page.getByLabel(/Scenario name/).fill("Black hole Sun");
      await button("Save current experiment").click();
      await page
        .getByText(/Saved “Black hole Sun”/)
        .first()
        .waitFor();
      await page.reload();
      await ready();
      const row = page
        .getByRole("list", { name: "Saved scenarios" })
        .getByRole("listitem")
        .filter({ hasText: "Black hole Sun" });
      await row.getByRole("button", { name: "Load Black hole Sun" }).click();
      await page
        .getByText(/Loaded “Black hole Sun”/)
        .first()
        .waitFor();
      const types = (await page.evaluate(() => window.__sent.map((c) => c.type))).filter((t) =>
        ["loadPreset", "replaceStar"].includes(t),
      );
      assert(types.join(",") === "loadPreset,replaceStar", `replay sent ${types.join(",")}`);
      assert((await bodyNames())[0] === "Sun (black hole)", "replay did not swap the Sun");
    });

    ok &&= await step("experiments: double Jupiter's mass", async () => {
      // The replayed run is customized, so the card asks before replacing it.
      const c = await runByKeyboard("Double Jupiter’s mass", 0);
      await page.getByRole("dialog", { name: "Replace the current run?" }).waitFor();
      await button("Run experiment").last().click();
      await resultFocused(c);
      const edits = await sent("setMass");
      const s = await snapshot();
      const jupiter = s.bodies.find((b) => b.name === "Jupiter");
      assert(edits.at(-1)?.massKg === jupiter.massKg, "setMass does not match the snapshot");
      assert(jupiter.massKg === 2 * jupiter.catalogMassKg, `Jupiter ${jupiter.massKg} kg`);
      assert((await value(c, "jupiter-mass")) === jupiter.massKg, "card mass");
      await heldBack(c, /12 years, about one orbit of Jupiter/);
      // Comparing early reveals the verdict at once and moves focus to it.
      await c.getByRole("button", { name: "Compare with my prediction" }).click();
      await c.getByText(/You predicted: The inner planets are flung out/).waitFor();
      assert(
        await c.locator(".experiment-verdict").evaluate((el) => el === document.activeElement),
        "focus did not move to the verdict",
      );
      await c.locator(".experiment-science").waitFor();
      await play(800);
      assert(!(await page.getByText(/Run halted/).count()), "the run halted");
    });

    ok &&= await step("experiments: remove Jupiter, then Reset brings it back", async () => {
      const c = await runByKeyboard("Remove Jupiter", 0);
      await page.getByRole("dialog", { name: "Replace the current run?" }).waitFor();
      await button("Run experiment").last().click();
      await resultFocused(c);
      assert((await sent("removeBody")).length === 1, "removeBody not sent once");
      assert(!(await bodyNames()).includes("Jupiter"), "Jupiter still present");
      assert(/Removed/.test(await observation(c, "jupiter").innerText()), "card says present");
      assert(await page.locator("#body-Saturn").isChecked(), "Saturn is not selected");
      await button("Reset to the starting system…").click();
      await button("Reset and restart").click();
      await page.locator("#body-Jupiter").waitFor();
      assert((await snapshot()).elapsedS === 0, "Reset did not restart at day 0");
    });

    ok &&= await step("experiments: a rogue planet passes on a hyperbolic path", async () => {
      const c = await runByKeyboard("Send a rogue planet", 1);
      if (await page.getByRole("dialog", { name: "Replace the current run?" }).count()) {
        await button("Run experiment").last().click();
      }
      await resultFocused(c);
      assert((await sent("loadPreset")).at(-1)?.preset === 0, "not the Inner System");
      const placed = (await sent("setState")).at(-1);
      assert(placed?.velocityMS[0] > 29_000, `setState ${JSON.stringify(placed)}`);
      const start = await value(c, "rogue-speed");
      assert(start > 1.6 && start < 1.7, `speed / escape at start ${start}`);
      assert(await page.locator("#body-Jupiter-1").isChecked(), "the rogue is not selected");
      await heldBack(c, /closest approach/);
      await page.locator('input[name="rate"][value="60"]').check();
      await play(4000);
      const mid = await value(c, "rogue-distance");
      await play(4000);
      assert(!(await page.getByText(/Run halted/).count()), "the run halted");
      const s = await snapshot();
      const end = await value(c, "rogue-speed");
      const r = await value(c, "rogue-distance");
      assert(r > mid && r > 2 * 1.495978707e11, `not receding: ${mid} m then ${r} m`);
      assert(end > 1, `bound after ${s.elapsedS / 86400} days (v / v_esc ${end})`);
      assert(s.bodies.length === 6, "a merge happened");
      // Past closest approach: the verdict appears by itself.
      await c.getByText("Your prediction matches the physics").waitFor();
      console.log(
        `  after ${(s.elapsedS / 86400).toFixed(0)} days the rogue is ${(r / 1.495978707e11).toFixed(2)} au out, v / v_esc = ${end.toFixed(2)}`,
      );
    });

    await step("experiments: axe-core clean with a result open", async () => {
      if (!ok) throw new Error("skipped: an earlier experiments step failed");
      await card("Send a rogue planet").getByText("The science and its limits").click();
      await page.evaluate(axeSource);
      const result = await page.evaluate(async () => {
        const r = await window.axe.run(document);
        return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
      });
      for (const v of result) console.log(`  axe ${v.impact}: ${v.id} (${v.nodes} nodes)`);
      const blocking = result.filter((v) => v.impact === "serious" || v.impact === "critical");
      assert(blocking.length === 0, `${blocking.length} serious/critical violation(s)`);
    });

    await step("experiments: no console errors", async () => {
      assert(errors.length === 0, errors.join(" | "));
    });
  } finally {
    await context.close();
  }
}
