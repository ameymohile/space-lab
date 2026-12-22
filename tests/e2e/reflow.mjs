// WCAG 2.2 SC 1.4.10 (Reflow): at a 320 CSS px viewport no page may scroll sideways. Tables may
// scroll inside their own box. Regression for the orchestrator fixes after TASK-0076 (relativity
// canvas min-height, galaxy card grid minimum, stars table caption escaping its scroll box).
import "./ts-hooks.mjs";

const routes = await import("../../apps/web/src/routes.ts");
const ROUTE_HASHES = routes.LABS.map((lab) => lab.hash);

const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

export async function runReflowTests({ browser, url, step }) {
  await step("WCAG 1.4.10: no page scrolls sideways at 320 px", async () => {
    const context = await browser.newContext({ viewport: { width: 320, height: 800 } });
    const page = await context.newPage();
    const wide = [];
    try {
      for (const hash of ROUTE_HASHES) {
        await page.goto(`${url}${hash}`);
        await page.waitForSelector("h1", { state: "attached" });
        await page.waitForTimeout(800);
        const w = await page.evaluate(() => document.documentElement.scrollWidth);
        if (w > 320) wide.push(`${hash} ${w}px`);
      }
    } finally {
      await context.close();
    }
    assert(wide.length === 0, `pages wider than 320 px: ${wide.join(", ")}`);
    console.log(`  ${ROUTE_HASHES.length} pages fit 320 px`);
  });
}
