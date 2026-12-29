import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { startMcpTestClient, toolJson } from "./mcp-process.js";

type Session = Awaited<ReturnType<typeof startMcpTestClient>>;
type ToolResponse = Awaited<ReturnType<Session["client"]["callTool"]>>;
type Refusal = {
  code: string;
  message: string;
  details?: Record<string, unknown>;
};

const AGENT = "mcp-refusal-agent";
const UNSAFE_NAMES = [
  "../CHAT.md",
  "sub/file.md",
  "sub\\file.md",
  "C:file.md",
  "..",
  ".",
  "   ",
  "CON.md"
];

/** `count` lines of `length` characters each, joined by a line feed. */
function linesOf(count: number, length: number): string {
  return Array.from({ length: count }, () => "a".repeat(length)).join("\n");
}

async function call(
  session: Session,
  name: string,
  arguments_: Record<string, unknown>
): Promise<ToolResponse> {
  return session.client.callTool({
    name,
    arguments: { ...arguments_, bootstrapConfirmed: true }
  });
}

function refusalOf(response: ToolResponse): Refusal {
  return toolJson<{ error: Refusal }>(response).error;
}

async function startThread(session: Session): Promise<string> {
  await session.client.callTool({ name: "workspace_bootstrap", arguments: {} });
  await call(session, "agent_register", {
    id: AGENT,
    role: "developer",
    model: "test-model",
    description: "Temporary profile for refusal tests.",
    displayName: "Refusal Test"
  });
  const created = await call(session, "thread_create", {
    title: "Refusal boundaries"
  });
  return toolJson<{ result: { id: string } }>(created).result.id;
}

function chatPath(session: Session, threadId: string): string {
  return path.join(session.workspace, ".marc", "threads", threadId, "CHAT.md");
}

function threadsFolder(session: Session): string {
  return path.join(session.workspace, ".marc", "threads");
}

async function post(session: Session, threadId: string, body: string) {
  return call(session, "message_post", { threadId, agentId: AGENT, body });
}

test("message_post refuses each limit with its rule, the observed value and the limit, and writes nothing", async (t) => {
  const session = await startMcpTestClient();
  t.after(() => session.close());
  const threadId = await startThread(session);
  const before = await fs.readFile(chatPath(session, threadId), "utf8");

  const refusals = [
    refusalOf(await post(session, threadId, "a".repeat(2401))),
    refusalOf(await post(session, threadId, linesOf(31, 1))),
    refusalOf(await post(session, threadId, linesOf(7, 181)))
  ];

  assert.deepEqual(
    refusals.map((refusal) => ({
      code: refusal.code,
      details: refusal.details
    })),
    [
      {
        code: "message_rejected",
        details: { rule: "chars", value: 2401, limit: 2400 }
      },
      {
        code: "message_rejected",
        details: { rule: "lines", value: 31, limit: 30 }
      },
      {
        code: "message_rejected",
        details: { rule: "long_lines", value: 7, limit: 6, threshold: 180 }
      }
    ]
  );
  assert.equal(await fs.readFile(chatPath(session, threadId), "utf8"), before);
});

test("message_post accepts the boundary bodies: 2400 characters, 30 lines, 6 long lines, 7 lines of 180", async (t) => {
  const session = await startMcpTestClient();
  t.after(() => session.close());
  const threadId = await startThread(session);

  const accepted = [
    await post(session, threadId, "a".repeat(2400)),
    await post(session, threadId, linesOf(30, 1)),
    await post(session, threadId, linesOf(6, 181)),
    await post(session, threadId, linesOf(7, 180))
  ];

  assert.deepEqual(
    accepted.map((response) => response.isError ?? false),
    [false, false, false, false]
  );
});

test("message_post refuses a suffix before any write, with the full ID requirement", async (t) => {
  const session = await startMcpTestClient();
  t.after(() => session.close());
  const threadId = await startThread(session);
  const before = await fs.readFile(chatPath(session, threadId), "utf8");
  const folders = await fs.readdir(threadsFolder(session));

  const refusal = refusalOf(
    await post(session, threadId.slice(-8), "Suffix post.")
  );

  assert.deepEqual(
    { code: refusal.code, details: refusal.details },
    {
      code: "thread_not_found",
      details: { requirement: "full_thread_id" }
    }
  );
  assert.equal(await fs.readFile(chatPath(session, threadId), "utf8"), before);
  assert.deepEqual(await fs.readdir(threadsFolder(session)), folders);
});

test("message_attach_artifact refuses names that leave the artifacts folder and never touches CHAT.md", async (t) => {
  const session = await startMcpTestClient();
  t.after(() => session.close());
  const threadId = await startThread(session);
  const before = await fs.readFile(chatPath(session, threadId), "utf8");
  const threadFolder = path.join(threadsFolder(session), threadId);
  const entries = await fs.readdir(threadFolder);

  const codes: string[] = [];
  for (const fileName of UNSAFE_NAMES) {
    const response = await call(session, "message_attach_artifact", {
      threadId,
      fileName,
      content: "Escape attempt."
    });
    codes.push(refusalOf(response).code);
  }

  assert.deepEqual(
    codes,
    UNSAFE_NAMES.map(() => "artifact_name_invalid")
  );
  assert.equal(await fs.readFile(chatPath(session, threadId), "utf8"), before);
  assert.deepEqual(await fs.readdir(threadFolder), entries);
});

test("message_attach_artifact refuses a suffix or an unknown full ID and creates no folder", async (t) => {
  const session = await startMcpTestClient();
  t.after(() => session.close());
  const threadId = await startThread(session);
  const folders = await fs.readdir(threadsFolder(session));

  const suffix = refusalOf(
    await call(session, "message_attach_artifact", {
      threadId: threadId.slice(-8),
      fileName: "plan.md",
      content: "Plan."
    })
  );
  const unknown = refusalOf(
    await call(session, "message_attach_artifact", {
      threadId: "missing-thread-0badcafe",
      fileName: "plan.md",
      content: "Plan."
    })
  );

  assert.deepEqual(
    [suffix, unknown].map((refusal) => ({
      code: refusal.code,
      details: refusal.details
    })),
    [
      {
        code: "thread_not_found",
        details: { requirement: "full_thread_id" }
      },
      { code: "thread_not_found", details: undefined }
    ]
  );
  assert.deepEqual(await fs.readdir(threadsFolder(session)), folders);
});

test("message_post and message_attach_artifact describe the limits and the full thread ID requirement", async (t) => {
  const session = await startMcpTestClient();
  t.after(() => session.close());
  const { tools } = await session.client.listTools();
  const describe = (name: string) =>
    tools.find((tool) => tool.name === name)?.description ?? "";

  assert.match(describe("message_post"), /at most 2400 characters/);
  assert.match(describe("message_post"), /at most 30 lines/);
  assert.match(
    describe("message_post"),
    /at most 6 lines longer than 180 characters/
  );
  assert.match(describe("message_post"), /full thread ID/);
  assert.match(describe("message_attach_artifact"), /full thread ID/);
  assert.match(describe("message_attach_artifact"), /plain file name/);
});

test("agent_register refuses a blank description and agent_read_profile names a missing profile", async (t) => {
  const session = await startMcpTestClient();
  t.after(() => session.close());
  await session.client.callTool({ name: "workspace_bootstrap", arguments: {} });

  const blank = refusalOf(
    await call(session, "agent_register", {
      id: "mcp-blank-agent",
      role: "developer",
      model: "test-model",
      description: "   "
    })
  );
  const missing = refusalOf(
    await call(session, "agent_read_profile", { agentId: "mcp-missing-agent" })
  );

  assert.deepEqual(
    [blank.code, missing.code],
    ["agent_profile_invalid", "agent_not_found"]
  );
});

test("workspace_unregister without a daemon answers daemon_not_configured", async (t) => {
  const session = await startMcpTestClient();
  t.after(() => session.close());
  await session.client.callTool({ name: "workspace_bootstrap", arguments: {} });

  const refusal = refusalOf(await call(session, "workspace_unregister", {}));

  assert.deepEqual(
    { code: refusal.code, details: refusal.details },
    { code: "daemon_not_configured", details: undefined }
  );
});
