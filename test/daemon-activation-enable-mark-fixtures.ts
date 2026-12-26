import assert from "node:assert/strict";
import { registerAgent } from "../src/core/workspace.js";
import type { SupervisionRecord } from "../src/core/activation-supervision-types.js";
import {
  registered,
  send,
  workspaceWithThread
} from "./daemon-session-http-fixtures.js";
import {
  cardsOf,
  MINUTE_MS,
  SECOND,
  START_MS,
  startSupervised,
  type Runs,
  type Thread
} from "./daemon-supervision-fixtures.js";
import { removeWorkspace } from "./daemon-session-http-fixtures.js";

/** The text of a mention of an architect, written the way the supervision fixtures write it. */
export function mentionOf(agentId: string): string {
  return `Please review marc://@${agentId} now.`;
}

/**
 * A thread whose policy has never been saved: the daemon is up, the workspace and the second architect are
 * registered, and no policy file exists. The clock is moved past the presence grace window, as the supervised
 * thread fixture does.
 */
export async function disabledThread(t: {
  after(fn: () => unknown): void;
}): Promise<Thread> {
  const clock = { ms: START_MS };
  const runs: Runs = { starts: [] };
  const daemon = await startSupervised(clock, runs);
  t.after(() => daemon.close());
  const ws = await workspaceWithThread();
  t.after(() => removeWorkspace(ws.root));
  await registered(daemon, ws.info);
  await registerAgent(ws.root, {
    id: SECOND,
    role: "architect",
    model: "claude-opus-5-5",
    description: "Second Claude architect for enable mark tests."
  });
  const base = `/api/workspaces/${ws.info.id}/threads/${ws.threadId}/activation`;
  clock.ms = START_MS + 2 * MINUTE_MS;
  return {
    daemon,
    info: ws.info,
    root: ws.root,
    threadId: ws.threadId,
    base,
    clock,
    runs
  };
}

/** Saves the policy switch through the UI route. Each save is a new authorization of the same content. */
export async function savePolicy(
  thread: Thread,
  enabled: boolean
): Promise<void> {
  const reply = await send(
    thread.daemon.baseUrl,
    "PUT",
    `${thread.base}/policy`,
    { enabled, attemptCap: 2, pendingTtlMinutes: 1440 }
  );
  assert.equal(reply.status, 200, reply.text);
}

/** The message ids of every card of the thread, in the order the state file keeps them. */
export async function cardIdsOf(thread: Thread): Promise<string[]> {
  return (await cardsOf(thread)).map((card) => card.messageId);
}

/** The card of one mention for the second architect, or undefined when the thread has none. */
export async function cardOf(
  thread: Thread,
  messageId: string
): Promise<SupervisionRecord | undefined> {
  return (await cardsOf(thread)).find(
    (card) => card.messageId === messageId && card.recipient === SECOND
  );
}
