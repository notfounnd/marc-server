import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ActivationHostTarget } from "../src/ui/activation-supervision-view.js";
import {
  permissionRequest,
  waitingCountOf,
  waitingItemsOf,
  type PermissionDecision,
  type WaitingItem
} from "../src/ui/thread-activation-waiting-model.js";
import type {
  ActivationHostPermissionView,
  ActivationPermissionView,
  ActivationSupervisionCard,
  Translate
} from "../src/ui/types.js";

/** Components load dynamically, as the other UI tests do, so the typecheck never reaches JSX. */
const rowsUrl = new URL(
  "../src/ui/thread-activation-waiting-rows.tsx",
  import.meta.url
).href;
const blockUrl = new URL(
  "../src/ui/thread-activation-permission-block.tsx",
  import.meta.url
).href;

type Act = {
  kind: "permission";
  requestId: string;
  decision: PermissionDecision;
  host?: ActivationHostTarget;
};

type Context = {
  messages: never[];
  busy: boolean;
  goTo: (href: string) => void;
  onAct: (act: Act) => void;
  t: Translate;
  now: number;
  attemptCap: number | undefined;
};

type BlockProps = {
  request: ActivationPermissionView;
  busy: boolean;
  now: number;
  t: Translate;
  onDecide: (decision: PermissionDecision) => void;
  extra?: React.ReactNode;
};

const rows = (await import(rowsUrl)) as {
  RENDERERS: Record<
    string,
    (item: WaitingItem, context: Context) => React.ReactNode
  >;
};
const block = (await import(blockUrl)) as {
  PermissionBlock: (props: BlockProps) => React.ReactElement;
};

const NOW = Date.parse("2026-11-17T10:00:00.000Z");

/** A translator that fills the {{name}} placeholders, so the test reads the text the panel shows. */
const translate: Translate = (key, variables = {}) =>
  Object.entries(variables).reduce(
    (text, [name, value]) => text.replaceAll(`{{${name}}}`, String(value)),
    key
  );

const RUN_CARD: ActivationSupervisionCard = {
  messageId: "msg_run",
  recipient: "claude-dev",
  stage: "execution",
  status: "running",
  expiresAt: "2026-11-17T12:00:00.000Z",
  attempt: 1,
  permissions: [],
  deadlineAt: "2026-11-17T10:30:00.000Z",
  canContinue: false,
  canRetry: false
};

const RUN_REQUEST: ActivationPermissionView = {
  requestId: "req_run_1",
  toolName: "Bash",
  summary: "pnpm test",
  createdAt: "2026-11-17T09:58:00.000Z",
  expiresAt: "2026-11-17T10:08:00.000Z"
};

const HOST_TARGET: ActivationHostTarget = {
  workspaceKey: "ws_key",
  generation: 2,
  nativeSessionId: "native_1",
  nativeRequestKey: "7"
};

const HOST_REQUEST: ActivationHostPermissionView = {
  requestId: "req_host_1",
  toolName: "shell",
  summary: "pnpm test",
  createdAt: "2026-11-17T09:58:00.000Z",
  expiresAt: "2026-11-17T10:08:00.000Z",
  recipient: "claude-dev",
  host: HOST_TARGET
};

const RUN_ITEM: WaitingItem = {
  kind: "permission",
  key: "permission:run",
  card: RUN_CARD,
  request: RUN_REQUEST
} as WaitingItem;

/** The row of a host request, with the profile the slot names or none. */
function hostItemWith(recipient: string | null): WaitingItem {
  return {
    kind: "host_permission",
    key: "host_permission:req_host_1",
    request: { ...HOST_REQUEST, recipient }
  } as WaitingItem;
}

function contextOf(onAct: (act: Act) => void): Context {
  return {
    messages: [],
    busy: false,
    goTo: () => undefined,
    onAct,
    t: translate,
    now: NOW,
    attemptCap: 3
  };
}

function recorderOf(acts: Act[]): (act: Act) => void {
  return (act) => {
    acts.push(act);
  };
}

/** The child at an index of an element, as the rows and the block lay their children out. */
function childOf(
  element: unknown,
  index: number
): React.ReactElement<Record<string, unknown>> {
  const children = (element as { props: { children: unknown[] } }).props
    .children;
  return children[index] as React.ReactElement<Record<string, unknown>>;
}

/** The onClick of a button, read from the actions of a rendered block. */
function clickOf(shown: unknown, index: number): () => void {
  const actions = childOf(shown, 3);
  return childOf(actions, index).props.onClick as () => void;
}

const GOLDEN_RUN_ROW = fs
  .readFileSync("test/fixtures/ui-run-permission-row.txt", "utf8")
  .trimEnd();

test("the run card's request row keeps its markup after the shared block", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      React.Fragment,
      null,
      rows.RENDERERS.permission(
        RUN_ITEM,
        contextOf(() => undefined)
      )
    )
  );
  assert.equal(html, GOLDEN_RUN_ROW);
});

test("the run card's Allow and Deny keep their act without a host target", () => {
  const acts: Act[] = [];
  const row = rows.RENDERERS.permission(RUN_ITEM, contextOf(recorderOf(acts)));
  const decide = childOf(row, 1).props.onDecide as (
    decision: PermissionDecision
  ) => void;
  decide("allow");
  assert.deepEqual(acts, [
    { kind: "permission", requestId: "req_run_1", decision: "allow" }
  ]);
});

const NAME_CASES = [
  {
    name: "the profile of the slot names the row",
    recipient: "claude-dev",
    shown: "claude-dev"
  },
  {
    name: "no slot names the session, so the row says Codex session",
    recipient: null,
    shown: "Codex session"
  }
];

for (const row of NAME_CASES) {
  test(`host row: ${row.name}`, () => {
    const html = renderToStaticMarkup(
      React.createElement(
        React.Fragment,
        null,
        rows.RENDERERS.host_permission(
          hostItemWith(row.recipient),
          contextOf(() => undefined)
        )
      )
    );
    assert.ok(html.includes(row.shown));
    assert.ok(html.includes("Allow shell?"));
    assert.ok(html.includes("<code>pnpm test</code>"));
  });
}

const DECISION_CASES: Array<{ decision: PermissionDecision; index: number }> = [
  { decision: "allow", index: 0 },
  { decision: "deny", index: 1 }
];

for (const row of DECISION_CASES) {
  test(`host row: the ${row.decision} button sends the host target`, () => {
    const acts: Act[] = [];
    const element = rows.RENDERERS.host_permission(
      hostItemWith("claude-dev"),
      contextOf(recorderOf(acts))
    );
    const shown = block.PermissionBlock(
      childOf(element, 1).props as unknown as BlockProps
    );
    clickOf(shown, row.index)();
    assert.deepEqual(acts, [
      {
        kind: "permission",
        requestId: "req_host_1",
        decision: row.decision,
        host: HOST_TARGET
      }
    ]);
  });
}

test("the host decision is posted to the route with its host target", () => {
  const call = permissionRequest(
    {
      requestId: "req_host_1",
      decision: "deny",
      host: HOST_TARGET
    },
    "ws_1",
    "thr_1"
  );
  assert.deepEqual(call, {
    path: "/api/workspaces/ws_1/threads/thr_1/activation/supervision/permissions/req_host_1",
    body: { decision: "deny", host: HOST_TARGET }
  });
});

test("a run's decision is posted with the decision only", () => {
  const call = permissionRequest(
    { requestId: "req_run_1", decision: "allow" },
    "ws_1",
    "thr_1"
  );
  assert.deepEqual(call.body, { decision: "allow" });
});

test("an open host request is one row of the waiting section and counts on the button", () => {
  const view = { supervision: [], holds: [], hostPermissions: [HOST_REQUEST] };
  assert.deepEqual(
    waitingItemsOf(view).map((item) => item.kind),
    ["host_permission"]
  );
  assert.equal(waitingCountOf(view), 1);
});

test("the en-US catalog holds the fallback name of a host row", () => {
  const catalog: Record<string, string> = JSON.parse(
    fs.readFileSync("public/locales/en_US/translation.json", "utf8")
  );
  assert.equal(catalog["Codex session"], "Codex session");
});
