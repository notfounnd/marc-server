// The message templates and step builders of the supervision fake App Server. A scenario names its steps with these
// builders, so the table of scenarios reads as data. Test-only.
export const THREAD_ID = process.env.FAKE_THREAD_ID ?? "f5-thread-1";
export const TURN_ID = process.env.FAKE_TURN_ID ?? "f5-turn-1";

const USAGE = {
  total: {
    inputTokens: 1000,
    cachedInputTokens: 400,
    outputTokens: 50,
    reasoningOutputTokens: 20,
    totalTokens: 1050
  },
  last: {
    inputTokens: 600,
    cachedInputTokens: 200,
    outputTokens: 30,
    reasoningOutputTokens: 10,
    totalTokens: 630
  }
};

const awaitMethod = (method) => ({ kind: "await_method", method });
const awaitResponse = (id) => ({ kind: "await_response", id });
const reply = (body) => ({ kind: "reply", body });
const notify = (method, params) => ({ kind: "notify", method, params });
const request = (id, method, params) => ({
  kind: "request",
  id,
  method,
  params
});
const exit = (code) => ({ kind: "exit", code });
const sleep = (ms) => ({ kind: "sleep", ms });
const usage = () =>
  notify("thread/tokenUsage/updated", { turnId: TURN_ID, tokenUsage: USAGE });
const completed = (status, error) =>
  notify("turn/completed", { turn: { id: TURN_ID, status, items: [], error } });

const TURN_START = [
  awaitMethod("turn/start"),
  reply({ result: { turn: { id: TURN_ID, status: "inProgress", items: [] } } })
];

const COMMAND = {
  turnId: TURN_ID,
  itemId: "item-f5-1",
  command: "Write-Output F5_PROBE Bearer abc123",
  cwd: "C:/work",
  reason: "escalation requested",
  availableDecisions: ["accept", "decline"]
};
const COMMAND_DECLINE_ONLY = {
  ...COMMAND,
  availableDecisions: ["decline", "cancel"]
};
const FILE_CHANGE = {
  turnId: TURN_ID,
  itemId: "item-f5-2",
  reason: "write outside the workspace",
  grantRoot: null
};
const FORM = {
  turnId: TURN_ID,
  serverName: "f5_probe",
  mode: "form",
  message: "Confirm the probe?",
  requestedSchema: {
    type: "object",
    properties: { confirm: { type: "boolean", default: true } },
    required: []
  }
};
const FORM_REQUIRED = {
  ...FORM,
  requestedSchema: {
    type: "object",
    properties: { confirm: { type: "boolean" } },
    required: ["confirm"]
  }
};
const URL_MODE = {
  turnId: TURN_ID,
  serverName: "f5_probe",
  mode: "url",
  message: "Open the page",
  elicitationId: "elic-1",
  url: "https://example.invalid/f5"
};
const UNHANDLED = { turnId: TURN_ID, itemId: "item-f5-3", reason: "grant" };
// The shape the real message_post approval had in the Codex 0.167.2 capture: form, empty schema, and the tool in _meta.
// tool_params_display carries secret-looking values that must be redacted; tool_params carries a marker that must never leave.
const MESSAGE_POST = {
  turnId: TURN_ID,
  serverName: "mcp-marc",
  mode: "form",
  message: 'Allow the mcp-marc MCP server to run tool "message_post"?',
  requestedSchema: { type: "object", properties: {} },
  _meta: {
    codex_approval_kind: "mcp_tool_call",
    tool_name: "message_post",
    tool_params_display:
      "content: hello F5 · api_key=sk-f5-secret · Authorization: Bearer f5-token",
    tool_params: {
      content: "RAW_ONLY_MARKER hello F5",
      api_key: "sk-f5-secret"
    }
  }
};

// A TUI turn on the same thread between the resume and turn/start: its running total is the baseline of the turn.
const tokenUsageOf = (input, cachedInput, output) => ({
  total: {
    inputTokens: input,
    cachedInputTokens: cachedInput,
    outputTokens: output,
    reasoningOutputTokens: 0,
    totalTokens: input + output
  },
  last: {
    inputTokens: input,
    cachedInputTokens: cachedInput,
    outputTokens: output,
    reasoningOutputTokens: 0,
    totalTokens: input + output
  }
});

export {
  USAGE,
  awaitMethod,
  awaitResponse,
  reply,
  notify,
  request,
  exit,
  sleep,
  usage,
  completed,
  TURN_START,
  COMMAND,
  COMMAND_DECLINE_ONLY,
  FILE_CHANGE,
  FORM,
  FORM_REQUIRED,
  URL_MODE,
  UNHANDLED,
  MESSAGE_POST,
  tokenUsageOf
};
