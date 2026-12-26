import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { waitingItemsOf } from "../src/ui/thread-activation-waiting-model.js";
import type {
  ActivationSupervisionCard,
  ActivationSupervisionStatus,
  Message,
  Translate
} from "../src/ui/types.js";

const T0 = "2026-11-10T12:00:00.000Z";
const CATALOG: Record<string, string> = JSON.parse(
  fs.readFileSync("public/locales/en_US/translation.json", "utf8")
);
/** The no-break space the token phrase uses between its words. */
const NBSP = String.fromCharCode(160);

type RowItem = ReturnType<typeof waitingItemsOf>[number];
type RowContext = {
  messages: Message[];
  busy: boolean;
  goTo: (href: string) => void;
  onAct: (act: unknown) => void;
  t: Translate;
  now: number;
  attemptCap: number | undefined;
};

/** Components load dynamically, as the other UI tests do, so the typecheck never reaches JSX. */
const rowsUrl = new URL(
  "../src/ui/thread-activation-waiting-rows.tsx",
  import.meta.url
).href;
const rows = (await import(rowsUrl)) as {
  RENDERERS: Record<
    string,
    (item: RowItem, context: RowContext) => React.ReactNode
  >;
  tokenCountText: (count: number) => string;
};

/** A translator that fills the {{name}} placeholders, so the test reads the text the panel shows. */
const translate: Translate = (key, variables = {}) =>
  Object.entries(variables).reduce(
    (text, [name, value]) => text.replaceAll(`{{${name}}}`, String(value)),
    key
  );

function failedCard(
  overrides: Partial<ActivationSupervisionCard> & {
    status?: ActivationSupervisionStatus;
  }
): ActivationSupervisionCard {
  return {
    messageId: "msg_failed",
    recipient: "codex-software-architect",
    stage: "planning",
    status: "failed",
    reason: "timeout",
    expiresAt: T0,
    attempt: 1,
    permissions: [],
    canRetry: true,
    canContinue: false,
    ...overrides
  };
}

function contextOf(): RowContext {
  return {
    messages: [],
    busy: false,
    goTo: () => undefined,
    onAct: () => undefined,
    t: translate,
    now: Date.parse(T0),
    attemptCap: 2
  };
}

/** The markup of every row the card produces, as the panel renders them. */
function rowMarkupOf(card: ActivationSupervisionCard): string {
  return waitingItemsOf({ supervision: [card], holds: [] })
    .map((item) =>
      renderToStaticMarkup(
        React.createElement(
          React.Fragment,
          null,
          rows.RENDERERS[item.kind](item, contextOf())
        )
      )
    )
    .join("");
}

const COUNT_TEXT_CASES: Array<[number, string]> = [
  [0, "0"],
  [999, "999"],
  [1000, "1.0k"],
  [19400, "19.4k"],
  [17500, "17.5k"]
];

for (const [count, text] of COUNT_TEXT_CASES) {
  test(`tokenCountText writes ${count} as ${text}`, () => {
    assert.equal(rows.tokenCountText(count), text);
  });
}

test("a failed Codex card shows its tokens with the cached part, in the cost's style", () => {
  const markup = rowMarkupOf(
    failedCard({ tokens: { total: 19400, cached: 17500 } })
  );
  assert.match(markup, /19\.4k\stokens\s\(17\.5k\scached\)/);
});

test("the token phrase joins its words with no-break spaces, so it stays on one line", () => {
  const markup = rowMarkupOf(
    failedCard({ tokens: { total: 19400, cached: 17500 } })
  );
  assert.ok(markup.includes(`19.4k${NBSP}tokens${NBSP}(17.5k${NBSP}cached)`));
  assert.doesNotMatch(markup, /\(17\.5k cached\)/);
});

test("a failed card without a counted turn shows no token text at all", () => {
  const markup = rowMarkupOf(failedCard({}));
  assert.doesNotMatch(markup, /tokens/);
});

test("a counted zero shows as a zero, because it is a count and not an absence", () => {
  const markup = rowMarkupOf(failedCard({ tokens: { total: 0, cached: 0 } }));
  assert.ok(markup.includes(`0${NBSP}tokens${NBSP}(0${NBSP}cached)`));
});

test("a Claude card shows its dollar cost and no token text", () => {
  const markup = rowMarkupOf(failedCard({ costUsd: 0.012 }));
  assert.match(markup, /\$0\.012 estimated/);
  assert.doesNotMatch(markup, /tokens/);
});

test("the token text key is in the en-US catalog", () => {
  assert.equal(
    CATALOG["{{total}} tokens ({{cached}} cached)"],
    "{{total}} tokens ({{cached}} cached)"
  );
});
