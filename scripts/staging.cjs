// Exercise the compiled application with a disposable PostgreSQL service only.
const assert = require("node:assert/strict"),
  { spawn } = require("node:child_process"),
  { randomBytes } = require("node:crypto");
const { chromium } = require("playwright-core");
const { encode } = require("next-auth/jwt");
const url = "http://127.0.0.1:3481";
const secret = randomBytes(32).toString("hex");
assert.equal(
  process.env.DATABASE_URL,
  "postgresql://postgres:local_ci_only@localhost:5432/desk_checks",
);
assert.equal(process.env.DESK_TEST_DB, "local_ci");
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3481"],
  {
    stdio: "inherit",
    env: { ...process.env, NEXTAUTH_SECRET: secret, NEXTAUTH_URL: url },
  },
);
(async () => {
  let browser;
  try {
    for (let i = 0; i < 40; i++) {
      if (server.exitCode !== null) throw Error("Staging failed");
      if (
        await fetch(url + "/api/register")
          .then((r) => r.status === 401)
          .catch(() => false)
      )
        break;
      await new Promise((r) => setTimeout(r, 500));
    }
    browser = await chromium.launch(
      process.env.CHROME_BIN
        ? { executablePath: process.env.CHROME_BIN, args: ["--disable-gpu"] }
        : { channel: "chrome" },
    );
    const context = await browser.newContext();
    const username = "staging";
    await context.addCookies([
      {
        url,
        name: "next-auth.session-token",
        value: await encode({
          secret,
          token: { role: "OWNER", username, name: "Sample" },
        }),
      },
    ]);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(url + "/reports/system");
    await page.getByText("Checks for this date").waitFor();
    for (const width of [360, 768, 1024]) {
      await page.setViewportSize({ width, height: 820 });
      for (const tab of ["Daily review", "Access", "Activity"]) {
        await page.getByText(tab, { exact: true }).first().click();
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      }
    }
    await page.goto(url + "/reports/command");
    await page.getByText("Check first", { exact: true }).waitFor();
    for (const width of [360, 768, 1024]) {
      await page.setViewportSize({ width, height: 820 });
      for (const [tab, heading] of Object.entries({
        Review: "Check first",
        Stock: "Stock reconciliation",
        Shifts: "Shift handovers",
        Mill: "Own crushing",
        Buying: "Replenishment",
        Profit: "Operating estimate",
        Credit: "Collections · oldest",
        Tasks: "My follow-ups",
      })) {
        await page
          .locator("main nav button[aria-pressed]")
          .filter({ hasText: new RegExp("^" + tab + "$") })
          .first()
          .click();
        await page
          .locator("main h2")
          .filter({ hasText: heading })
          .first()
          .waitFor();
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          tab + " at " + width,
        );
        if (process.env.CHROME_BIN && width === 360 && tab === "Review")
          await page.screenshot({ path: "../owner43.png" });
      }
    }
    await page.getByLabel("Action", { exact: true }).fill("Test follow-up");
    await page.getByText("＋ Add task", { exact: true }).click();
    await page.getByText("Saved to your tasks").waitFor();
    await page.getByText("✓ Complete", { exact: true }).first().click();
    await page.getByText("Completed", { exact: true }).waitFor();
    const result = await page.evaluate(async (user) => {
      const body = {
        date: "2025-04-10",
        counterUser: user,
        clientId: "cstage" + Date.now(),
        kind: "SALE",
        counterBill: true,
        amountInr: 1000,
        item: "sunflower",
        qty: 10,
        rateInr: 100,
        unit: "kg",
        paymentMode: "CASH",
      };
      const post = async () => {
        const r = await fetch("/api/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        return r.ok ? (await r.json()).data.id : r.status;
      };
      const first = await post(),
        again = await post();
      return { first, again };
    }, username);
    assert.equal(typeof result.first, "string", JSON.stringify(result));
    assert.equal(result.first, result.again);
    const intake = await context.request.post(url + "/api/job-work", {
      data: { customer: "Sample", seedKg: 40, cakeOwnership: "SHOP" },
    });
    assert.equal(intake.status(), 201);
    const row = (await intake.json()).data;
    const ref = "csettle" + row.id.slice(-12);
    const settle = () =>
      context.request.post(url + "/api/job-work/" + row.id + "/settle", {
        data: { clientId: ref },
      });
    const paid = await settle();
    assert.equal((await paid.json()).data.settled, true);
    assert.equal((await (await settle()).json()).duplicate, true);
    console.log(
      "Staging confirmed billing and settlement replay and three owner layouts",
    );
  } finally {
    await browser?.close();
    server.kill();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
