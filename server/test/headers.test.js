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

// Nginx strips it in production too; this covers a request that reaches Node directly.
test("API responses do not advertise the framework (no X-Powered-By)", async () => {
  for (const [method, path] of [
    ["GET", "/"],
    ["GET", "/api/auth/providers"],
    ["GET", "/api/auth/me"],
  ]) {
    const r = await srv.api(method, path);
    assert.equal(r.headers.get("x-powered-by"), null, `${method} ${path} sent X-Powered-By`);
  }
});
