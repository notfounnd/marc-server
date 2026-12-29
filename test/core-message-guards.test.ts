import assert from "node:assert/strict";
import test from "node:test";
import { validateMessageBody } from "../src/core/guards.js";

/** `count` lines of `length` characters each, joined by a line feed. */
function linesOf(count: number, length: number): string {
  return Array.from({ length: count }, () => "a".repeat(length)).join("\n");
}

test("an empty body is refused with its rule and no numbers", () => {
  assert.deepEqual(validateMessageBody("  \n  "), {
    ok: false,
    rule: "empty",
    reason: "Message body is empty."
  });
});

test("the character limit accepts 2400 characters and refuses 2401 with the observed count", () => {
  assert.deepEqual(validateMessageBody("a".repeat(2400)), { ok: true });
  assert.deepEqual(validateMessageBody("a".repeat(2401)), {
    ok: false,
    rule: "chars",
    value: 2401,
    limit: 2400,
    reason:
      "Message is too long (2401 chars). Keep it under 2400 chars or attach an artifact."
  });
});

test("the character limit counts the trimmed body, as the reason reports it", () => {
  const padded = `   ${"a".repeat(2400)}   `;

  assert.deepEqual(validateMessageBody(padded), { ok: true });
});

test("the line limit accepts 30 lines and refuses 31 with the observed count", () => {
  assert.deepEqual(validateMessageBody(linesOf(30, 1)), { ok: true });
  assert.deepEqual(validateMessageBody(linesOf(31, 1)), {
    ok: false,
    rule: "lines",
    value: 31,
    limit: 30,
    reason:
      "Message has too many lines (31). Keep it under 30 lines or attach an artifact."
  });
});

test("a line of exactly 180 characters is not long", () => {
  assert.deepEqual(validateMessageBody(linesOf(7, 180)), { ok: true });
});

test("the long-line limit accepts 6 lines of 181 characters and refuses 7 with the observed count", () => {
  assert.deepEqual(validateMessageBody(linesOf(6, 181)), { ok: true });
  assert.deepEqual(validateMessageBody(linesOf(7, 181)), {
    ok: false,
    rule: "long_lines",
    value: 7,
    limit: 6,
    threshold: 180,
    reason:
      "Message has 7 lines over 180 chars; the limit is 6. Split them into shorter sentences or attach an artifact."
  });
});
