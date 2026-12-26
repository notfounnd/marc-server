import assert from "node:assert/strict";
import type http from "node:http";
import test from "node:test";
import type { WorkspaceInfo } from "../src/core/types.js";
import { judgmentChanged } from "../src/daemon/activation-route-io.js";
import {
  ACTIVATION_ROUTES,
  type ActivationRouteContext
} from "../src/daemon/activation-routes.js";
import type { ActivationServices } from "../src/daemon/activation-views.js";
import {
  createSupervisionService,
  type SupervisionHost
} from "../src/daemon/supervision-service.js";
import { judgmentChangeOf } from "../src/daemon/supervision-wiring.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";

const WORKSPACE = {
  id: "ws-judge",
  name: "judge",
  rootPath: "C:/work/judge",
  marcPath: "C:/work/judge/.marc"
} as WorkspaceInfo;
const THREAD = "thread-judge";
const OTHER = "thread-other";
const NEVER_MS = 60_000;
const CLOCK = "2026-11-17T12:00:00.000Z";

type Fixture = {
  services: ActivationServices;
  attempts: () => number;
  listings: () => number;
  paused: () => boolean;
  refuseNext: () => void;
};

/**
 * Passes are counted at their first write, and that write fails so each pass ends there. The ledger's pause flag
 * is the one the route changes, and a refusal answers the next route call with a 409.
 */
function fixtureOf(threadIds: string[]): Fixture {
  let attempts = 0;
  let listings = 0;
  const flag = { paused: false, refused: false };
  const services = {
    threads: {
      scopes: async () => {
        listings += 1;
        return threadIds.map((threadId) => ({
          workspaceId: WORKSPACE.id,
          threadId
        }));
      },
      read: async () => ({
        status: "ready",
        file: {
          supervision: { records: [], floors: {} }
        } as unknown as ThreadFile
      }),
      update: async () => {
        attempts += 1;
        throw new Error("the pass ends here");
      }
    },
    ledger: {
      setPaused: async (_workspaceId: string, value: boolean) => {
        const index = Number(flag.refused);
        flag.paused = [value, flag.paused][index];
        flag.refused = false;
        return [
          { decision: "applied", paused: value },
          { decision: "refused", reason: "workspace_invalid" }
        ][index];
      },
      workspaceState: async () => ({ status: "ready", paused: flag.paused })
    }
  } as unknown as ActivationServices;
  return {
    services,
    attempts: () => attempts,
    listings: () => listings,
    paused: () => flag.paused,
    refuseNext: () => {
      flag.refused = true;
    }
  };
}

function serviceOf(services: ActivationServices) {
  return createSupervisionService({
    services,
    sessions: {},
    options: {
      runner: { start: () => undefined },
      now: () => CLOCK,
      settleMs: 0,
      rejudgeMs: NEVER_MS
    },
    listWorkspaces: async () => [WORKSPACE],
    notify: () => undefined
  } as unknown as SupervisionHost);
}

function routeContextOf(
  services: ActivationServices,
  onJudgmentChange: ActivationRouteContext["onJudgmentChange"]
): ActivationRouteContext {
  return {
    request: {} as http.IncomingMessage,
    response: {
      writeHead: () => undefined,
      end: () => undefined
    } as unknown as http.ServerResponse,
    store: { getWorkspace: async () => WORKSPACE },
    activation: services,
    events: { send: () => undefined },
    sessions: {},
    onJudgmentChange
  } as unknown as ActivationRouteContext;
}

async function post(
  context: ActivationRouteContext,
  action: string
): Promise<void> {
  const path = "/api/workspaces/" + WORKSPACE.id + "/activation/" + action;
  const route = ACTIVATION_ROUTES.find(
    (candidate) => candidate.method === "POST" && candidate.pattern.test(path)
  );
  const match = route?.pattern.exec(path);
  assert.ok(route && match);
  await route.handle(context, match);
}

test("a pause runs no pass, and the resume after a held mention runs the pass that frees it, with no sweep", async () => {
  const fixture = fixtureOf([THREAD]);
  const service = serviceOf(fixture.services);
  const context = routeContextOf(
    fixture.services,
    judgmentChangeOf(service, fixture.services)
  );
  await post(context, "pause");
  await service.idle();
  assert.equal(fixture.attempts(), 0);
  service.onThreadChange(WORKSPACE, THREAD);
  await service.idle();
  assert.equal(fixture.attempts(), 1);
  await post(context, "resume");
  await service.idle();
  assert.deepEqual([fixture.paused(), fixture.attempts()], [false, 2]);
  service.stop();
});

test("a refused resume runs no pass and lists no threads", async () => {
  const fixture = fixtureOf([THREAD]);
  const service = serviceOf(fixture.services);
  const context = routeContextOf(
    fixture.services,
    judgmentChangeOf(service, fixture.services)
  );
  fixture.refuseNext();
  await post(context, "resume");
  await service.idle();
  assert.deepEqual([fixture.attempts(), fixture.listings()], [0, 0]);
  service.stop();
});

test("a workspace-scope route runs one pass over each thread of the workspace", async () => {
  const fixture = fixtureOf([THREAD, OTHER]);
  const service = serviceOf(fixture.services);
  const context = routeContextOf(
    fixture.services,
    judgmentChangeOf(service, fixture.services)
  );
  await post(context, "resume");
  await service.idle();
  assert.deepEqual([fixture.listings(), fixture.attempts()], [1, 2]);
  service.stop();
});

test("a thread-scope change, as the policy and stage routes name it, runs one pass over that thread only", async () => {
  const fixture = fixtureOf([THREAD, OTHER]);
  const service = serviceOf(fixture.services);
  const context = routeContextOf(
    fixture.services,
    judgmentChangeOf(service, fixture.services)
  );
  await judgmentChanged(context, WORKSPACE, THREAD);
  await service.idle();
  assert.deepEqual([fixture.listings(), fixture.attempts()], [0, 1]);
  service.stop();
});
