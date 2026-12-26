import assert from "node:assert/strict";
import { test } from "node:test";
import {
  tokenDeltaOf,
  usageFromNotification
} from "../src/daemon/codex-app-server-usage.js";
import type { TokenTotals } from "../src/daemon/codex-app-server-types.js";

const BREAKDOWN = {
  inputTokens: 1000,
  cachedInputTokens: 400,
  outputTokens: 50,
  reasoningOutputTokens: 20,
  totalTokens: 1050
};
const LAST = {
  inputTokens: 600,
  cachedInputTokens: 200,
  outputTokens: 30,
  reasoningOutputTokens: 10,
  totalTokens: 630
};

test("usage maps input, cached input and output, and never adds reasoning or total", () => {
  assert.deepEqual(usageFromNotification({ total: BREAKDOWN, last: LAST }), {
    total: { input: 1000, cachedInput: 400, output: 50 },
    last: { input: 600, cachedInput: 200, output: 30 }
  });
});

const INVALID_USAGE_ROWS: readonly { name: string; value: unknown }[] = [
  { name: "no tokenUsage at all", value: undefined },
  { name: "a breakdown without last", value: { total: BREAKDOWN } },
  {
    name: "a negative count",
    value: { total: { ...BREAKDOWN, inputTokens: -1 }, last: LAST }
  },
  {
    name: "a fractional count",
    value: { total: { ...BREAKDOWN, outputTokens: 1.5 }, last: LAST }
  }
];

for (const row of INVALID_USAGE_ROWS) {
  test(`usage that is missing or invalid is unknown, not zero: ${row.name}`, () => {
    assert.equal(usageFromNotification(row.value), undefined);
  });
}

const PREVIOUS: TokenTotals = { input: 100, cachedInput: 40, output: 10 };
const CURRENT: TokenTotals = { input: 250, cachedInput: 90, output: 30 };

test("the turn delta is the difference per field, and cached input is not summed twice", () => {
  const delta = tokenDeltaOf(PREVIOUS, CURRENT);
  assert.deepEqual(delta, { input: 150, cachedInput: 50, output: 20 });
  assert.notEqual(delta?.input, 150 + 50);
});

test("a delta with no baseline is unknown, not zero", () => {
  assert.equal(tokenDeltaOf(undefined, CURRENT), undefined);
});

test("a delta with no current total is unknown, not zero", () => {
  assert.equal(tokenDeltaOf(PREVIOUS, undefined), undefined);
});

test("a counter that went down gives an unknown delta, not a negative one", () => {
  assert.equal(
    tokenDeltaOf(PREVIOUS, { input: 80, cachedInput: 90, output: 30 }),
    undefined
  );
});

test("the same total on both sides is a known zero delta", () => {
  assert.deepEqual(tokenDeltaOf(CURRENT, CURRENT), {
    input: 0,
    cachedInput: 0,
    output: 0
  });
});
