// Screenshots a render page the way the paperlesspaper cloud does: open it, wait for the
// #website-has-loaded marker (markReady), then capture. Unlike `chrome --screenshot`, this never
// catches a half-loaded page, and unlike `paperless render` it loads the real web fonts.
//
// Usage: node scripts/screenshot.mjs <url> <out.png> [--viewport 1600x1200] [--slow]
//   --slow  throttles the network (400 ms latency, 200 KB/s) to catch font/image races.
// Needs CHROME_BIN (or PUPPETEER_EXECUTABLE_PATH) pointing to Chrome, Edge or Brave.
import puppeteer from "puppeteer-core";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const [url, out] = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--viewport");
if (!url || !out) {
  console.error("Usage: node scripts/screenshot.mjs <url> <out.png> [--viewport 1600x1200] [--slow]");
  process.exit(1);
}

const executablePath = process.env.CHROME_BIN || process.env.PUPPETEER_EXECUTABLE_PATH;
if (!executablePath) {
  console.error("Set CHROME_BIN to a Chrome, Edge or Brave executable.");
  process.exit(1);
}

const [width, height] = option("--viewport", "1600x1200").split("x").map(Number);
const browser = await puppeteer.launch({ executablePath, headless: true });
try {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  await page.setCacheEnabled(false);
  if (flag("--slow")) {
    const cdp = await page.createCDPSession();
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 400,
      downloadThroughput: 200 * 1024,
      uploadThroughput: 100 * 1024
    });
  }
  const started = Date.now();
  await page.goto(url);
  // markReady() and markError() both add #website-has-loaded; the outcome is on <html>.
  await page.waitForSelector("#website-has-loaded", { timeout: 60000 });
  const state = await page.evaluate(() => ({
    status: document.documentElement.dataset.paperlessRenderStatus,
    error: document.documentElement.dataset.paperlessRenderError,
    fonts: document.fonts.status
  }));
  await page.screenshot({ path: out });
  const outcome = state.status === "error" ? `ERROR (${state.error})` : "ready";
  console.log(`${out}: ${outcome} after ${Date.now() - started} ms, fonts ${state.fonts}`);
  if (state.status === "error") process.exitCode = 1;
} finally {
  await browser.close();
}
