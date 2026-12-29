import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ActingNote } from "../src/ui/thread-activation-acting.js";
import type { Translate } from "../src/ui/types.js";
import { UNUSABLE_FAILURE } from "./ui-thread-activation-failure-fixtures.js";

const t = ((key: string) => key) as Translate;
const ACTED = "card:m1:agent";

function noteOf(pending: Parameters<typeof ActingNote>[0]["pending"]): string {
  return renderToStaticMarkup(
    React.createElement(ActingNote, { pending, actionKey: ACTED, t })
  );
}

test("the acted card that awaits its read shows Sending… and no failure line", () => {
  const html = noteOf({
    actionKey: ACTED,
    phase: "awaitingRead",
    failure: UNUSABLE_FAILURE
  });

  assert.equal(html, '<span class="activation-note">Sending…</span>');
});

test("the acted card that is refreshing says so and shows the read's generic line", () => {
  const html = noteOf({
    actionKey: ACTED,
    phase: "retrying",
    failure: UNUSABLE_FAILURE
  });

  assert.match(html, /Refreshing the status…/);
  assert.match(html, /The daemon did not give a usable answer/);
});

test("another card shows neither the note nor the failure", () => {
  const html = noteOf({
    actionKey: "card:m2:agent",
    phase: "retrying",
    failure: UNUSABLE_FAILURE
  });

  assert.equal(html, "");
});
