import assert from "node:assert/strict";
import test from "node:test";
import { codexFailureReason } from "../src/core/codex-adapter.js";
import { listenUrlOf } from "../src/daemon/codex-host-endpoint.js";
import {
  hostArgsOf,
  type CodexHostLaunch
} from "../src/daemon/codex-host-process.js";
import { RpcError } from "../src/daemon/codex-app-server-client.js";
import {
  awaitMarcReady,
  createReadinessWatch,
  ReadinessRefusal,
  STARTUP_METHOD,
  type ReadinessInput
} from "../src/daemon/codex-mcp-readiness.js";
import { runAppServerTurn } from "../src/daemon/codex-turn-executor.js";
import { readLog } from "./daemon-codex-app-server-fixtures.js";
import {
  cardOf,
  harnessOf,
  methodsOf
} from "./daemon-supervision-codex-harness.js";

const ENDPOINT = "C:/state/codex-host/0123456789abcdef/app.sock";
const APP_SERVER_ARGS = ["app-server", "--listen", "stdio://"];
const LIST = "mcpServerStatus/list";
const SHORT_WAIT_MS = 1500;
const CONNECTED = { name: "mcp-marc", runtimeStatus: "connected" };

const isRefusal = (outcome: string) => (error: unknown) =>
  error instanceof ReadinessRefusal && error.outcome === outcome;

function gateOf(
  response: () => unknown,
  overrides: Partial<ReadinessInput> = {}
): ReadinessInput {
  return {
    request: async () => response(),
    watch: createReadinessWatch(),
    threadId: "thread-1",
    since: 0,
    deadlineAt: Date.now() + 200,
    now: () => Date.now(),
    ...overrides
  };
}

test("the turn's App Server starts without any config override", async (t) => {
  const harness = harnessOf(t, {});
  await runAppServerTurn(harness.context);
  assert.deepEqual(
    harness.run.spawnArgs.filter((args) => args.includes("app-server")),
    [APP_SERVER_ARGS]
  );
});

test("the version probe is started without any config override", async (t) => {
  const harness = harnessOf(t, {});
  await runAppServerTurn(harness.context);
  assert.deepEqual(
    harness.run.spawnArgs.filter((args) => args.includes("--version")),
    [["--version"]]
  );
});

test("the shared App Server starts after its launcher and before app-server, with no override", () => {
  const launch = {
    command: "codex",
    leading: ["launcher.js"],
    cwd: "C:/state",
    env: {}
  } as unknown as CodexHostLaunch;
  assert.deepEqual(hostArgsOf(launch, ENDPOINT), [
    "launcher.js",
    "app-server",
    "--listen",
    listenUrlOf(ENDPOINT)
  ]);
});

const RELEASED_CASES = [
  ["connected", "the list says connected before any notification"],
  ["event-first", "ready arrives before the opening answer"],
  ["late-ready", "ready arrives after the opening answer"]
] as const;

for (const [mcpState, title] of RELEASED_CASES) {
  test(`a turn starts after mcp-marc is confirmed, when ${title}`, async (t) => {
    const harness = harnessOf(t, { mcpState });
    await runAppServerTurn(harness.context);
    const methods = methodsOf(readLog(harness.run.logFile));
    assert.ok(methods.indexOf("thread/start") < methods.indexOf(LIST));
    assert.ok(methods.indexOf(LIST) < methods.indexOf("turn/start"));
    assert.equal(cardOf(harness.state)?.outcome?.failure, undefined);
  });
}

const REFUSED_CASES = [
  ["failed", "the startup failed and the list says failed"],
  ["tools-error", "the list says connected with a tool catalog error"],
  ["never", "no ready ever comes before the deadline"],
  ["other-thread", "ready comes for another thread only"]
] as const;

for (const [mcpState, title] of REFUSED_CASES) {
  test(`no turn starts when ${title}, and the card ends with codex_required_mcp_failed`, async (t) => {
    const harness = harnessOf(t, {
      mcpState,
      deadlineMs: Date.now() + SHORT_WAIT_MS
    });
    await runAppServerTurn(harness.context);
    const methods = methodsOf(readLog(harness.run.logFile));
    assert.equal(methods.includes("turn/start"), false);
    assert.equal(
      cardOf(harness.state)?.outcome?.failure,
      "codex_required_mcp_failed"
    );
  });
}

test("a refused turn keeps only the fixed refusal text on its card", async (t) => {
  const harness = harnessOf(t, {
    mcpState: "never",
    deadlineMs: Date.now() + SHORT_WAIT_MS
  });
  await runAppServerTurn(harness.context);
  assert.equal(
    cardOf(harness.state)?.outcome?.detail,
    "mcp-marc did not become ready before the wait ended"
  );
});

test("an App Server without the MCP status list fails as codex_capability_missing, and no turn starts", async (t) => {
  const harness = harnessOf(t, { missingMethod: LIST });
  await runAppServerTurn(harness.context);
  const methods = methodsOf(readLog(harness.run.logFile));
  assert.equal(methods.includes("turn/start"), false);
  assert.equal(
    cardOf(harness.state)?.outcome?.failure,
    "codex_capability_missing"
  );
});

test("the refusals map to their card reasons for a new session and for a resumed one", () => {
  const reasons = [
    ["required_mcp_failed", "codex_required_mcp_failed"],
    ["capability_missing", "codex_capability_missing"]
  ] as const;
  for (const [outcome, reason] of reasons) {
    for (const mode of ["new", "resume"] as const) {
      assert.equal(
        codexFailureReason({ outcome, mode, timedOut: false }),
        reason
      );
    }
  }
});

test("a startup notification counts only after the mark, and only for mcp-marc in its thread", () => {
  const watch = createReadinessWatch();
  watch.observe(STARTUP_METHOD, {
    threadId: "thread-1",
    name: "mcp-marc",
    status: "ready"
  });
  const since = watch.mark();
  assert.equal(watch.startupOf("thread-1", since), undefined);
  watch.observe(STARTUP_METHOD, {
    threadId: "thread-1",
    name: "mcp-marc",
    status: "failed"
  });
  assert.equal(watch.startupOf("thread-1", since), "failed");
  assert.equal(watch.startupOf("thread-2", 0), undefined);
});

const IGNORED_NOTIFICATIONS = [
  { threadId: null, name: "mcp-marc", status: "ready" },
  { threadId: "thread-1", name: "other-server", status: "ready" },
  { threadId: "thread-1", name: "mcp-marc", status: "unknown" }
];

test("a startup notification with no thread, of another server, or with an unknown status is ignored", () => {
  const watch = createReadinessWatch();
  IGNORED_NOTIFICATIONS.forEach((params) =>
    watch.observe(STARTUP_METHOD, params)
  );
  assert.equal(watch.startupOf("thread-1", 0), undefined);
});

test("the list answers as an array or as an object with data, and only the mcp-marc entry releases", async () => {
  const shapes = [[CONNECTED], { data: [CONNECTED] }];
  for (const shape of shapes) {
    await awaitMarcReady(gateOf(() => shape));
  }
  const foreign = gateOf(() => ({
    data: [{ name: "other-server", runtimeStatus: "connected" }]
  }));
  await assert.rejects(
    awaitMarcReady(foreign),
    isRefusal("required_mcp_failed")
  );
});

test("a null, missing or foreign answer never releases the turn", async () => {
  const silent = [
    () => null,
    () => ({}),
    () => ({ data: [] }),
    () => ({ data: [{ name: "other-server", runtimeStatus: "connected" }] })
  ];
  for (const response of silent) {
    await assert.rejects(
      awaitMarcReady(gateOf(response)),
      isRefusal("required_mcp_failed")
    );
  }
});

test("a list entry with a tool catalog error or a refused runtime is refused at once", async () => {
  const refused = [
    { name: "mcp-marc", runtimeStatus: "connected", toolsError: "broken" },
    { name: "mcp-marc", runtimeStatus: "failed", toolsError: null },
    { name: "mcp-marc", runtimeStatus: "disabled", toolsError: null },
    { name: "mcp-marc", runtimeStatus: "authenticationRequired" }
  ];
  for (const entry of refused) {
    await assert.rejects(
      awaitMarcReady(gateOf(() => ({ data: [entry] }))),
      isRefusal("required_mcp_failed")
    );
  }
});

test("a method missing from the App Server is a capability refusal", async () => {
  const missing = gateOf(() => {
    throw new RpcError(-32601, "Method not found", null);
  });
  await assert.rejects(
    awaitMarcReady(missing),
    isRefusal("capability_missing")
  );
});

test("a ready notification during the wait releases the turn", async () => {
  const watch = createReadinessWatch();
  const pending = awaitMarcReady(
    gateOf(
      () => {
        // The ready notification lands during the first list read; the next round takes it and releases.
        watch.observe(STARTUP_METHOD, {
          threadId: "thread-1",
          name: "mcp-marc",
          status: "ready"
        });
        return { data: [{ name: "mcp-marc", runtimeStatus: "starting" }] };
      },
      {
        watch,
        deadlineAt: Date.now() + SHORT_WAIT_MS
      }
    )
  );
  await pending;
});

test("an ended turn does not keep the wait open", async () => {
  const controller = new AbortController();
  controller.abort();
  const ended = gateOf(() => ({ data: [] }), {
    deadlineAt: Date.now() + SHORT_WAIT_MS,
    signal: controller.signal
  });
  await assert.rejects(awaitMarcReady(ended), isRefusal("required_mcp_failed"));
});
