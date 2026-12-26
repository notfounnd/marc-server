/**
 * A JSON-RPC link from the daemon to a workspace host, through the native proxy. The proxy only forwards bytes, and the
 * socket behind it speaks WebSocket, so the link opens it with the WebSocket client. A link that cannot initialize is
 * closed and never returned.
 */
import type { ChildProcess } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import type {
  AppServerClient,
  ServerRequest,
  ServerRequestReply,
  TransportEnd
} from "./codex-app-server-client.js";
import { openHostClient } from "./codex-host-websocket.js";
import { posixPathOf } from "./codex-host-endpoint.js";
import {
  PROBE_REQUEST_MS,
  stopOwnedProcess,
  withTimeout,
  type CodexHostLaunch,
  type HostProcessPorts
} from "./codex-host-process.js";
import { turnSpawnOptionsFor } from "../core/process-tree-kill.js";

export type HostLink = {
  client: AppServerClient;
  /** Resolves once, with the reason the link ended. */
  closed: Promise<TransportEnd>;
  /** Closes the client and stops the proxy's tree. It is safe to call more than once. */
  close(): Promise<void>;
};

export type LinkHandlers = {
  onNotification: (method: string, params: unknown) => void;
  /**
   * Answers a server request, or resolves undefined to leave it to another client. Absent means no reply, so
   * a request the host does not handle is never answered by mARC.
   */
  answer?: (request: ServerRequest) => Promise<ServerRequestReply | undefined>;
};

const INITIALIZE = {
  clientInfo: { name: "marc-host-link", version: "0" },
  capabilities: { experimentalApi: true }
};

const NO_REPLY = async (): Promise<undefined> => undefined;

/** Opens a link to the host and proves it with `initialize`. A failed proof closes the link and returns undefined. */
export async function openLink(
  ports: HostProcessPorts,
  launch: CodexHostLaunch,
  endpoint: string,
  handlers: LinkHandlers
): Promise<HostLink | undefined> {
  const child = spawnProxy(ports, launch, endpoint);
  const streams = streamsOf(child);
  if (streams === undefined) {
    await stopOwnedProcess(ports, child);
    return undefined;
  }
  const client = await openHostClient(
    streams,
    {
      onNotification: handlers.onNotification,
      onServerRequest: handlers.answer ?? NO_REPLY
    },
    { timeoutMs: PROBE_REQUEST_MS }
  ).catch(() => undefined);
  if (client === undefined) {
    await stopOwnedProcess(ports, child);
    return undefined;
  }
  const link: HostLink = {
    client,
    closed: client.closed,
    close: async () => {
      client.close();
      await stopOwnedProcess(ports, child);
    }
  };
  const initialized = await withTimeout(
    client.request("initialize", INITIALIZE),
    PROBE_REQUEST_MS
  ).then(
    () => true,
    () => false
  );
  if (initialized) return link;
  await link.close();
  return undefined;
}

function spawnProxy(
  ports: HostProcessPorts,
  launch: CodexHostLaunch,
  endpoint: string
): ChildProcess {
  const child = ports.spawn(
    launch.command,
    [...launch.leading, "app-server", "proxy", "--sock", posixPathOf(endpoint)],
    {
      ...turnSpawnOptionsFor(ports.platform),
      cwd: launch.cwd,
      env: { ...launch.env },
      stdio: ["pipe", "pipe", "ignore"]
    }
  );
  child.on("error", () => undefined);
  return child;
}

function streamsOf(
  child: ChildProcess
): { input: Readable; output: Writable } | undefined {
  const { stdin, stdout } = child;
  if (stdin === null || stdout === null) return undefined;
  return { input: stdout, output: stdin };
}
