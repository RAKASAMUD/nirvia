// Serves public/ on localhost, opens it in headless Chromium, reads the S2 result.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "public");
const types = { ".html": "text/html", ".js": "text/javascript" };
const server = http.createServer((req, res) => {
  const p = path.join(root, req.url === "/" ? "index.html" : req.url.split("?")[0]);
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": types[path.extname(p)] || "application/octet-stream" });
    res.end(data);
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

// Reuse the Chromium already installed under ms-playwright (1223); Playwright 1.52 expects 1169.
const exe = process.env.CHROME_EXE || "C:/Users/hp5cd/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe";
const browser = await chromium.launch({ headless: true, executablePath: exe });
const page = await browser.newPage();
const consoleErrors = [];
page.on("pageerror", (e) => consoleErrors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push("console: " + m.text()); });
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.S2_DONE === true, null, { timeout: 60000 });
const result = await page.evaluate(() => window.S2_RESULT);
const browserVersion = browser.version();
await browser.close();
server.close();

const { vector, ...summary } = result;
const out = { browserVersion, consoleErrors, ...summary };
console.log(JSON.stringify(out, null, 2));
fs.writeFileSync(path.resolve(here, "..", "s2-vector.json"), JSON.stringify(vector, null, 2));
fs.writeFileSync(path.resolve(here, "..", "s2-result.json"), JSON.stringify(out, null, 2));
