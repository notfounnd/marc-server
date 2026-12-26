import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { keyOf } from "../src/daemon/codex-app-server-approvals.js";
import type { HostTarget } from "../src/daemon/supervision-permission-store.js";
import { get, send, type Reply } from "./daemon-session-http-fixtures.js";
import { readFakeRecord, waitUntil } from "./codex-host-real-process.js";
import { waitUntil as waitForCondition } from "./wait-until.js";
import {
  hostedThread,
  type HostedThread
} from "./daemon-supervision-hosted-fixtures.js";
import { upgradeClient } from "./daemon-codex-host-tui-client.js";

/** The name the host logs for the daemon's own link, which gives none. Its answers are the panel's. */
export const PANEL = "unnamed";

/** One line a fake TUI received: a response to its request, a server request, or a notification. */
export type TuiLine = {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: unknown;
};

/** One answer the host logged: the request, who answered, whether it was first, and the content sent. */
export type AnswerEntry = {
  requestId: number;
  from: string;
  first: boolean;
  result: unknown;
};

/** An open host request as the thread's activation view lists it, with the profile its slot names. */
export type HostRow = {
  requestId: string;
  host: HostTarget;
  recipient: string | null;
};

/** A fake TUI on the host's endpoint: what it received, and the requests and answers it sends. */
export type FakeTui = {
  lines: TuiLine[];
  request: (
    method: string,
    params: Record<string, unknown>
  ) => Promise<TuiLine>;
  answer: (requestId: number, result: unknown) => void;
  close: () => void;
};

/** The hosted thread of one test, its fake TUI, and the file the host logs its answers to. */
export type SharedThread = {
  thread: HostedThread;
  tui: FakeTui;
  answersFile: string;
};

/** Reads until the state is reached, for up to about twenty seconds. A state still missing fails the test. */
export async function readUntil<T>(
  read: () => T | Promise<T>,
  done: (value: T) => boolean
): Promise<T> {
  let value: T | undefined;
  await waitForCondition(
    async () => {
      value = await read();
      return done(value as T);
    },
    {
      timeoutMs: 20_000,
      intervalMs: 100,
      describe: () => "The expected state"
    }
  );
  return value as T;
}

/** The loopback port of the fake host, from its record and the port file beside its endpoint. */
export async function hostPort(dataDir: string): Promise<number> {
  const record = await readFakeRecord(path.join(dataDir, "fake-host.json"));
  const listen = record.args[record.args.indexOf("--listen") + 1];
  const portFile = `${listen.replace(/^unix:\/\//, "")}.port`;
  assert.equal(await waitUntil(() => fs.existsSync(portFile)), true);
  return Number(fs.readFileSync(portFile, "utf8"));
}

/** Connects a fake TUI to the host's endpoint, as a second client of the same host, and names it. */
export async function connectTui(
  dataDir: string,
  name: string
): Promise<FakeTui> {
  const socket = net.connect(await hostPort(dataDir), "127.0.0.1");
  // A host closed at teardown resets this socket, which is expected.
  socket.on("error", () => undefined);
  await once(socket, "connect");
  const lines: TuiLine[] = [];
  const ws = await upgradeClient(socket, {
    onMessage: (message) => {
      lines.push(message as TuiLine);
    },
    onClose: () => undefined
  });
  let nextId = 1;
  const tui: FakeTui = {
    lines,
    request: async (method, params) => {
      const id = nextId;
      nextId += 1;
      ws.send({ id, method, params });
      const responses = (): TuiLine[] =>
        lines.filter((line) => line.id === id && line.method === undefined);
      await readUntil(responses, (found) => found.length > 0);
      return responses()[0];
    },
    answer: (requestId, result) => {
      ws.send({ id: requestId, result });
    },
    close: () => {
      ws.close();
    }
  };
  await tui.request("fixture/hello", { name });
  return tui;
}

/** A hosted thread whose fake host runs the shared mode, with a fake TUI connected to that same host. */
export async function sharedThread(
  t: TestContext,
  approvalWindowMs: number
): Promise<SharedThread> {
  const logDir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), "marc-shared-approval-")
  );
  t.after(() =>
    fs.promises.rm(logDir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100
    })
  );
  const answersFile = path.join(logDir, "approval.log");
  await fs.promises.writeFile(answersFile, "");
  const thread = await hostedThread(t, {
    hostEnv: { FAKE_APPROVAL_MODE: "shared", FAKE_APPROVAL_LOG: answersFile },
    approvalWindowMs
  });
  const tui = await connectTui(thread.daemon.dataDir, "tui");
  t.after(() => tui.close());
  return { thread, tui, answersFile };
}

/** The open host requests the thread's activation view lists. */
export async function rowsOf(thread: HostedThread): Promise<HostRow[]> {
  const reply = await get(thread.daemon.baseUrl, thread.base);
  assert.equal(reply.status, 200);
  const view = JSON.parse(reply.text) as { hostPermissions: HostRow[] };
  return view.hostPermissions;
}

/** The row of one host request, by the native id the host gave it. */
export function rowOf(rows: HostRow[], nativeId: number): HostRow | undefined {
  return rows.find((row) => row.host.nativeRequestKey === keyOf(nativeId));
}

/** Waits until the panel lists one host request, and returns its row. */
export async function openRow(
  thread: HostedThread,
  nativeId: number
): Promise<HostRow> {
  const rows = await readUntil(
    () => rowsOf(thread),
    (listed) => rowOf(listed, nativeId) !== undefined
  );
  return rowOf(rows, nativeId) as HostRow;
}

/** The panel's decision on one host request, sent with that request's own host target, as the panel sends it. */
export function decideOnPanel(
  thread: HostedThread,
  row: HostRow,
  decision: "allow" | "deny"
): Promise<Reply> {
  const pathname = `${thread.base}/supervision/permissions/${encodeURIComponent(row.requestId)}`;
  return send(thread.daemon.baseUrl, "POST", pathname, {
    decision,
    host: row.host
  });
}

/** Puts one human approval to every client of the host, and returns the native id the host gave it. */
export async function openRequest(
  tui: FakeTui,
  threadId: string
): Promise<number> {
  const reply = await tui.request("fixture/requestApproval", { threadId });
  return (reply.result as { requestId: number }).requestId;
}

/** Puts an automatic denial of a review to every client. It opens no request. */
export async function reviewDenied(
  tui: FakeTui,
  threadId: string
): Promise<void> {
  await tui.request("fixture/autoReviewDenied", { threadId });
}

/** The native ids of the approval requests one client was sent, in order. */
export function requestIdsOf(tui: FakeTui): number[] {
  return tui.lines
    .filter((line) => line.method === "item/commandExecution/requestApproval")
    .map((line) => line.id as number);
}

/** The params of the serverRequest/resolved notices one client received for one request. */
export function resolvedOf(
  tui: FakeTui,
  requestId: number
): Record<string, unknown>[] {
  return tui.lines
    .filter(
      (line) =>
        line.method === "serverRequest/resolved" &&
        line.params?.requestId === requestId
    )
    .map((line) => line.params ?? {});
}

/** The answers the host logged so far, in order. */
export function answersOf(file: string): AnswerEntry[] {
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as AnswerEntry);
}
