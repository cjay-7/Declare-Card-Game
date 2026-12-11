// Own file => own server => the global guest counter starts at zero.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.js";

let srv;
before(async () => {
  srv = await startServer();
});
after(async () => {
  await srv?.stop();
});

test("global guest-creation ceiling: 500/hour across ALL addresses, then 429 for a brand-new IP", async () => {
  const ok = [];
  // Each request comes from its own IP so only the global cap can trip.
  for (let start = 0; start < 500; start += 50) {
    const batch = await Promise.all(
      Array.from({ length: 50 }, () => srv.api("POST", "/api/auth/guest", { body: {} }))
    );
    ok.push(...batch.map((r) => r.status));
  }
  assert.equal(ok.filter((s) => s === 201).length, 500, "first 500 succeed");
  const over = await srv.api("POST", "/api/auth/guest", { body: {} });
  assert.equal(over.status, 429);
  assert.ok(Number(over.headers.get("retry-after")) > 0);
  assert.equal((await srv.sql("select count(*)::int n from users")).rows[0].n, 500);
});
