import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { validateDisplayName, sanitizeDisplayName } from "../src/displayName.js";
import { ipBlock } from "../src/rateLimit.js";

describe("validateDisplayName", () => {
  test("trims and accepts normal names", () => {
    assert.deepEqual(validateDisplayName("  Bob the Great  "), { name: "Bob the Great" });
  });
  test("rejects non-strings, empty, and too long", () => {
    for (const v of [5, null, undefined, {}, [], "", "   "]) assert.ok(validateDisplayName(v).error, String(v));
    assert.ok(validateDisplayName("x".repeat(31)).error);
    assert.ok(validateDisplayName("x".repeat(31), 50).name);
  });
  test("rejects control, zero-width and bidi-override characters", () => {
    for (const bad of ["a\u0007b", "a\u0000b", "‮evil", "a​b", "a﻿b", "a⁦b", "a b", "a\u0085b"]) {
      assert.ok(validateDisplayName(bad).error, JSON.stringify(bad));
    }
  });
  test("allows ordinary unicode and emoji", () => {
    assert.ok(validateDisplayName("Zoë 🦦 日本").name);
  });
});

describe("sanitizeDisplayName", () => {
  test("strips bad characters, trims, caps length", () => {
    assert.equal(sanitizeDisplayName("‮ Ann\u0007 ", "x"), "Ann");
    assert.equal(sanitizeDisplayName("y".repeat(400), "x").length, 30);
  });
  test("falls back for non-strings and empty results", () => {
    assert.equal(sanitizeDisplayName(undefined, "fb"), "fb");
    assert.equal(sanitizeDisplayName("​​", "fb"), "fb");
    assert.equal(sanitizeDisplayName({ a: 1 }, "fb"), "fb");
  });
});

describe("ipBlock (/48)", () => {
  test("groups IPv6 /64s inside one /48 and ignores IPv4", () => {
    assert.equal(ipBlock("2001:db8:1:2::1"), ipBlock("2001:db8:1:ffff::9"));
    assert.notEqual(ipBlock("2001:db8:1:2::1"), ipBlock("2001:db8:2:2::1"));
    assert.equal(ipBlock("1.2.3.4"), null);
  });
});
