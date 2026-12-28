import type { DaemonConnection } from "../src/mcp/daemon.js";
import type { PromptInput } from "../src/mcp/permission-tool.js";

export const RUN = "run-7";
export const DAEMON_URL = "http://127.0.0.1:1";
export const TOKEN = "permission-test-token";
export const CONNECTION: DaemonConnection = {
  daemonUrl: DAEMON_URL,
  token: TOKEN
};
export const PROMPT: PromptInput = {
  tool_name: "Write",
  input: { file_path: "a.txt", content: "A" },
  tool_use_id: "toolu_1"
};
export const RUN_ENV = { MARC_SUPERVISOR_RUN_ID: RUN };
export const RUN_PATH = `/api/supervision/runs/${RUN}/permissions`;
export const CREATE_BODY = {
  pid: 4001,
  ppid: 4000,
  toolName: "Write",
  input: { file_path: "a.txt", content: "A" },
  toolUseId: "toolu_1"
};

export type Answer = { kind: "answer"; status: number; body: unknown };
export type Unreachable = { kind: "unreachable" };
export type Scripted = Answer | Unreachable;

export type Call = {
  method: string;
  path: string;
  authorization: string | undefined;
  body: unknown;
};

/** What each scripted reply does, by its kind. A table keeps the fake free of branches. */
export const RESPOND: Record<
  Scripted["kind"],
  (reply: Scripted) => Promise<Response>
> = {
  answer: async (reply) => {
    const answer = reply as Answer;
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { "content-type": "application/json" }
    });
  },
  unreachable: async () => {
    throw new TypeError("fetch failed");
  }
};

/** A fetch that answers the script in order, and records every call it receives. */
export function scriptedFetch(script: Scripted[], calls: Call[]): typeof fetch {
  let next = 0;
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    calls.push({
      method: init?.method ?? "GET",
      path: url.pathname,
      authorization: headers.get("authorization") ?? undefined,
      body: PARSE_BY_BODY_TYPE[typeof init?.body](init?.body)
    });
    const reply = script[next];
    next += 1;
    return RESPOND[reply.kind](reply);
  }) as unknown as typeof fetch;
}

export const PARSE_BY_BODY_TYPE: Record<string, (value: unknown) => unknown> = {
  string: (value) => JSON.parse(value as string),
  undefined: () => undefined
};

/** A fake clock: sleeping advances it, so a deadline is reached without waiting. */
export function fakeClock() {
  const clock = { ms: 0 };
  return {
    now: () => clock.ms,
    sleep: async (ms: number) => {
      clock.ms += ms;
    }
  };
}

export const answer = (httpStatus: number, body: unknown): Answer => ({
  kind: "answer",
  status: httpStatus,
  body
});
export const UNREACHABLE: Unreachable = { kind: "unreachable" };
