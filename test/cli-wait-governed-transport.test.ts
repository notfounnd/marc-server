import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  createGovernedPort,
  type GovernedConfig
} from "../src/cli-wait-governed.js";
import { reservationKey } from "../src/core/activation-reservation-records.js";
import type {
  PortCheck,
  PortFailure,
  PortReplies
} from "../src/core/thread-wait.js";
import { daemonStatePath } from "../src/daemon/runtime-state-file.js";

type Lane = "status" | "reservation";
type Answer = (init: RequestInit | undefined) => Promise<Response>;
type Call = { lane: Lane; authorization: string };

const LANES: ReadonlyArray<{ pattern: RegExp; lane: Lane }> = [
  { pattern: /\/activation\/reservations$/, lane: "reservation" }
];

/** The lane of a request: the reservation route, or else the status probe. */
function laneOf(url: string): Lane {
  return LANES.find((entry) => entry.pattern.test(url))?.lane ?? "status";
}

/** A fake network. Each request is answered by its lane, and every request is recorded. */
function networkOf(answers: Record<Lane, Answer>, calls: Call[]): typeof fetch {
  return async (input, init) => {
    const headers = init?.headers as Record<string, string> | undefined;
    const lane = laneOf(String(input));
    calls.push({ lane, authorization: headers?.authorization ?? "" });
    return answers[lane](init);
  };
}

const answered =
  (status: number, body = "{}"): Answer =>
  () =>
    Promise.resolve(new Response(body, { status }));

const rejected =
  (error: unknown): Answer =>
  () =>
    Promise.reject(error);

/** A request that never answers: only the request timeout, which aborts the signal, ends it. */
const NEVER_ANSWERS: Answer = (init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () =>
      reject(new DOMException("The operation timed out.", "TimeoutError"))
    );
  });

const OK_STATUS = answered(200);
const GRANT_BODY = JSON.stringify({
  decision: "granted",
  stage: "planning",
  cycle: 1
});
const MESSAGE = "msg-1";
const RECIPIENT = "claude-dev";

/** A directory that is never created, so no token file and no state file are found there. */
const NO_STATE_DIR = path.join(os.tmpdir(), "marc-wait-transport-no-state");

function configOf(
  fetcher: typeof fetch,
  dataDir = NO_STATE_DIR,
  env: NodeJS.ProcessEnv = { MARC_TOKEN: "token-env" }
): GovernedConfig {
  return {
    workspaceRoot: "/unused",
    workspaceId: "ws-1",
    threadId: "thread-1",
    mention: RECIPIENT,
    holder: "session-1",
    runId: "run-1",
    dataDir,
    daemonUrl: "http://daemon.test",
    env,
    fetcher
  };
}

const failureOf = (reason: string): PortFailure => ({
  ok: false,
  status: "daemon_unavailable",
  reason
});

const transientOf = (reason: string): PortFailure => ({
  ...failureOf(reason),
  transient: true
});

/** The probe cases: the answer of GET /api/status, and the expected check. */
const PROBE_CASES: Array<[string, Answer, PortCheck]> = [
  ["a 503 is transient", answered(503), transientOf("daemon_error")],
  ["a 500 is transient", answered(500), transientOf("daemon_error")],
  [
    "a 401 is a refused token, which is final",
    answered(401),
    failureOf("token_rejected")
  ],
  ["a 404 is final", answered(404), failureOf("daemon_error")],
  ["a 400 is final", answered(400), failureOf("daemon_error")],
  [
    "a refused connection is transient",
    rejected(new TypeError("fetch failed")),
    transientOf("daemon_unreachable")
  ]
];

/** The reservation cases: the answer of the reservation route, after a successful probe. */
const RESERVE_CASES: Array<[string, Answer, PortReplies]> = [
  [
    "a granted reply is accepted",
    answered(200, GRANT_BODY),
    {
      ok: true,
      replies: [
        {
          messageId: MESSAGE,
          decision: "granted",
          stage: "planning",
          cycle: 1,
          reason: undefined,
          reservation: reservationKey({
            messageId: MESSAGE,
            recipient: RECIPIENT
          })
        }
      ]
    }
  ],
  [
    "an unreadable 200 body is transient",
    answered(200, "not json"),
    transientOf("daemon_request_failed")
  ],
  [
    "a 200 body without a decision is transient",
    answered(200, "{}"),
    transientOf("reservation_reply_invalid")
  ],
  ["a 503 is transient", answered(503), transientOf("reservation_http_503")],
  ["a 500 is transient", answered(500), transientOf("reservation_http_500")],
  [
    "a refused connection is transient",
    rejected(new TypeError("fetch failed")),
    transientOf("daemon_request_failed")
  ],
  ["a 401 is final", answered(401), failureOf("reservation_http_401")],
  ["a 403 is final", answered(403), failureOf("reservation_http_403")],
  ["a 404 is final", answered(404), failureOf("reservation_http_404")],
  ["a 400 is final", answered(400), failureOf("reservation_http_400")]
];

for (const [name, answer, expected] of PROBE_CASES) {
  test(`probe: ${name}`, async () => {
    const port = createGovernedPort(
      configOf(networkOf({ status: answer, reservation: OK_STATUS }, []))
    );

    assert.deepEqual(await port.check(), expected);
  });
}

for (const [name, answer, expected] of RESERVE_CASES) {
  test(`reservation: ${name}`, async () => {
    const port = createGovernedPort(
      configOf(networkOf({ status: OK_STATUS, reservation: answer }, []))
    );

    assert.deepEqual(await port.check(), { ok: true });
    assert.deepEqual(await port.reserve([MESSAGE]), expected);
  });
}

test("probe: a request that never answers is cut at the request timeout, and is transient", async () => {
  const port = createGovernedPort(
    configOf(networkOf({ status: NEVER_ANSWERS, reservation: OK_STATUS }, []))
  );

  assert.deepEqual(await port.check(), transientOf("daemon_unreachable"));
});

test("probe: a missing token is transient, as a restarting daemon shows it", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "marc-wait-no-token-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const port = createGovernedPort(
    configOf(
      networkOf({ status: OK_STATUS, reservation: OK_STATUS }, []),
      dir,
      {}
    )
  );

  assert.deepEqual(await port.check(), transientOf("token_missing"));
});

test("probe: a state file that cannot be read is transient, and a readable one passes again", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "marc-wait-state-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(daemonStatePath(dir), "{ not json");
  const port = createGovernedPort(
    configOf(networkOf({ status: OK_STATUS, reservation: OK_STATUS }, []), dir)
  );

  assert.deepEqual(await port.check(), transientOf("daemon_state_unreadable"));
  await fs.rm(daemonStatePath(dir));
  assert.deepEqual(await port.check(), { ok: true });
});

test("reservation: after a probe fails, no access is kept and no reservation is sent", async () => {
  const calls: Call[] = [];
  const port = createGovernedPort(
    configOf(
      networkOf({ status: answered(503), reservation: OK_STATUS }, calls)
    )
  );

  assert.deepEqual(await port.check(), transientOf("daemon_error"));
  assert.deepEqual(
    await port.reserve([MESSAGE]),
    transientOf("daemon_not_probed")
  );
  assert.deepEqual(
    calls.filter((call) => call.lane === "reservation"),
    []
  );
});

test("reservation: a restarted daemon's new token is read by the probe, and the reservation of the same tick uses it", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "marc-wait-token-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, "token"), "token-before\n");
  const calls: Call[] = [];
  const granted = answered(200, GRANT_BODY);
  const port = createGovernedPort(
    configOf(networkOf({ status: OK_STATUS, reservation: granted }, calls), dir)
  );

  assert.deepEqual(await port.check(), { ok: true });
  await fs.writeFile(path.join(dir, "token"), "token-after\n");
  assert.deepEqual(await port.check(), { ok: true });
  assert.deepEqual(await port.reserve([MESSAGE]), {
    ok: true,
    replies: [
      {
        messageId: MESSAGE,
        decision: "granted",
        stage: "planning",
        cycle: 1,
        reason: undefined,
        reservation: reservationKey({
          messageId: MESSAGE,
          recipient: RECIPIENT
        })
      }
    ]
  });
  assert.deepEqual(
    calls.map((call) => [call.lane, call.authorization]),
    [
      ["status", "Bearer token-before"],
      ["status", "Bearer token-after"],
      ["reservation", "Bearer token-after"]
    ]
  );
});
