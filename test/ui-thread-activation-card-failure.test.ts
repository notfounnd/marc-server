import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActingNote } from "../src/ui/thread-activation-acting.js";
import {
  failureLinesOf,
  serverFailureOf
} from "../src/ui/thread-activation-failures.js";
import type { Translate } from "../src/ui/types.js";

const t = ((key: string) => key) as Translate;
const ACTED = "card:m1:agent";
const NOT_AWAITING_LINE =
  "This card is no longer waiting for approval. The panel shows its current state.";
const UNUSABLE_LINE =
  "The daemon did not give a usable answer. Try again in a moment.";
const PLAIN_TEXT = "Timed out acquiring write lock for thread-index.";
const SERVER_TEXT = "Internal server error while reading the thread.";

test("a 409 refusal with a reason the panel knows shows its line in the footer", () => {
  const error = new Error(
    '{"decision":"refused","reason":"not_awaiting","status":"declined"}'
  );

  assert.deepEqual(failureLinesOf(serverFailureOf(error), t), [
    NOT_AWAITING_LINE
  ]);
});

test("a 409 refusal with a code the panel does not know shows the code, as before", () => {
  const error = new Error('{"decision":"refused","reason":"some_new_reason"}');

  assert.deepEqual(failureLinesOf(serverFailureOf(error), t), [
    "some_new_reason"
  ]);
});

test("an unknown JSON body shows the generic line, never the JSON", () => {
  const error = new Error('{"message":"Something odd happened"}');

  assert.deepEqual(failureLinesOf(serverFailureOf(error), t), [UNUSABLE_LINE]);
});

test("an action that fails with plain text shows its text in the footer", () => {
  const error = new Error(PLAIN_TEXT);

  assert.deepEqual(failureLinesOf(serverFailureOf(error), t), [PLAIN_TEXT]);
});

test("a network error shows its text in the footer, as before", () => {
  const error = new TypeError("Failed to fetch");

  assert.deepEqual(failureLinesOf(serverFailureOf(error), t), [
    "Failed to fetch"
  ]);
});

test("a read that fails with plain text shows its text beside Refreshing the status…", () => {
  const html = renderToStaticMarkup(
    React.createElement(ActingNote, {
      pending: {
        actionKey: ACTED,
        phase: "retrying",
        failure: serverFailureOf(new Error(SERVER_TEXT))
      },
      actionKey: ACTED,
      t
    })
  );

  assert.equal(html.includes("Refreshing the status…"), true);
  assert.equal(html.includes(SERVER_TEXT), true);
});

test("the acted card shows only its progress note while the answer awaits its read", () => {
  const html = renderToStaticMarkup(
    React.createElement(ActingNote, {
      pending: { actionKey: ACTED, phase: "awaitingRead" },
      actionKey: ACTED,
      t
    })
  );

  assert.equal(html, '<span class="activation-note">Sending…</span>');
});

test("the generic line is in the en_US catalog", () => {
  const catalog = JSON.parse(
    fs.readFileSync("public/locales/en_US/translation.json", "utf8")
  ) as Record<string, string>;

  assert.equal(catalog[UNUSABLE_LINE], UNUSABLE_LINE);
});

test("the menu's error block shows the failure lines, not the stored text", () => {
  const menu = fs.readFileSync("src/ui/thread-activation-menu.tsx", "utf8");

  assert.doesNotMatch(menu, /state\.reason/);
  assert.match(menu, /failureLinesOf\(state\.failure/);
});
