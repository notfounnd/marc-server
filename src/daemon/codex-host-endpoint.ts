/**
 * The stable place of a workspace's Codex host: its socket, its folder under the per-user socket base, and its record
 * file under the data directory. The socket path depends on the data directory and the workspace only, never on the
 * generation, so a copied command keeps pointing at the same endpoint after the host restarts. The socket lives in a
 * short per-user base outside the workspace, because the AF_UNIX path limit is small. The copied command carries no
 * secret: the native `--listen` and `--remote` forms protect the folder themselves.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * The longest socket path the host accepts, in bytes. Windows AF_UNIX paths are limited to 108 bytes including
 * the terminating NUL, so this keeps a margin.
 */
export const ENDPOINT_PATH_LIMIT = 100;

/** The folder under the data directory that holds every workspace's record file. */
export const HOST_FOLDER = "codex-host";

const SOCKET_NAME = "app.sock";

/** The leaf of the per-user socket base. Short on purpose: the whole socket path must fit the limit. */
const SOCKET_BASE_LEAF = "h";

/** A record file is named after its workspace key, so the reconciliation finds it without reading every folder. */
export const RECORD_SUFFIX = ".host.json";

/** Characters the copied line cannot carry inside its double quotes: the shells would expand or end them. */
const UNSAFE_IN_COPIED_LINE = /["$`%]/;

/** The inputs of the socket base, injected so tests never touch the real user folders. */
export type SocketBaseInput = {
  env: NodeJS.ProcessEnv;
  home: string;
  isDirectory: (folder: string) => boolean;
};

/**
 * Resolves a path the way the file system reads it: the root is resolved and its separators are unified, and on
 * Windows the case is folded, because the file system ignores case there.
 */
function foldedPathOf(target: string, platform: NodeJS.Platform): string {
  const resolved = path.resolve(target).replace(/\\/g, "/");
  return platform === "win32" ? resolved.toLowerCase() : resolved;
}

function digestOf(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/**
 * A short, stable key for a workspace. The key holds no path, so it is safe in file names.
 */
export function workspaceKeyOf(
  workspaceRoot: string,
  platform: NodeJS.Platform
): string {
  return digestOf(foldedPathOf(workspaceRoot, platform));
}

/**
 * A short key for one workspace's socket. It covers the data directory as well as the root, so two daemons with
 * different data directories never share a socket in the common base.
 */
export function socketKeyOf(
  dataDir: string,
  workspaceRoot: string,
  platform: NodeJS.Platform
): string {
  const dataPart = foldedPathOf(dataDir, platform);
  const rootPart = foldedPathOf(workspaceRoot, platform);
  return digestOf(`${dataPart}\n${rootPart}`);
}

function windowsBaseOf(input: SocketBaseInput): string {
  const local =
    input.env.LOCALAPPDATA ?? path.win32.join(input.home, "AppData", "Local");
  return path.win32.join(local, "marc", SOCKET_BASE_LEAF);
}

function posixBaseOf(input: SocketBaseInput): string {
  const runtime = input.env.XDG_RUNTIME_DIR;
  if (runtime === undefined || !input.isDirectory(runtime)) {
    return path.posix.join(input.home, ".marc", SOCKET_BASE_LEAF);
  }
  return path.posix.join(runtime, "marc", SOCKET_BASE_LEAF);
}

/** The per-user base of the sockets. Windows and POSIX differ, so the choice is a dispatch table. */
const SOCKET_BASE_BY_PLATFORM: Partial<
  Record<NodeJS.Platform, (input: SocketBaseInput) => string>
> = {
  win32: windowsBaseOf
};

/** The socket base of a platform, from the injected inputs. Anything but Windows uses the POSIX rule. */
export function socketBaseOf(
  platform: NodeJS.Platform,
  input: SocketBaseInput
): string {
  const base = SOCKET_BASE_BY_PLATFORM[platform] ?? posixBaseOf;
  return base(input);
}

function isFolder(folder: string): boolean {
  try {
    return fs.statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

/** The socket base of this process, read from its real environment. */
export function defaultSocketBase(
  platform: NodeJS.Platform = process.platform
): string {
  return socketBaseOf(platform, {
    env: process.env,
    home: os.homedir(),
    isDirectory: isFolder
  });
}

/** The record file of one workspace's host, beside the record files of the other workspaces. */
export function recordFileOf(dataDir: string, workspaceKey: string): string {
  return path.join(dataDir, HOST_FOLDER, `${workspaceKey}${RECORD_SUFFIX}`);
}

/**
 * The socket of one workspace's host, under the socket base. The native App Server creates its folder with its own
 * private permissions, so the daemon never creates that folder: only the base above it.
 */
export function endpointOf(socketBase: string, socketKey: string): string {
  return path.join(socketBase, socketKey, SOCKET_NAME);
}

export type EndpointCheck =
  | { status: "ok"; endpoint: string }
  | {
      status: "refused";
      reason:
        | "endpoint_path_too_long"
        | "endpoint_path_unsafe"
        | "host_not_started";
    };

/** The socket of one workspace: the per-user base, the platform, and the data directory that tells daemons apart. */
export function socketEndpointOf(
  socket: { base: string; platform: NodeJS.Platform },
  dataDir: string,
  workspaceRoot: string
): string {
  const key = socketKeyOf(dataDir, workspaceRoot, socket.platform);
  return endpointOf(socket.base, key);
}

/** Creates a folder and its parents. The daemon passes the real one; a test injects its own to see the arguments. */
export type MakeFolder = (
  folder: string,
  options: { recursive: true; mode: number }
) => Promise<unknown>;

/** The private mode of the socket base: only the user reaches the sockets. Windows ignores it. */
export const SOCKET_BASE_MODE = 0o700;

/**
 * Checks the endpoint, then creates the per-user base with the private mode. A base that already exists keeps its mode:
 * a recursive mkdir never changes an existing folder. The native App Server creates the workspace's folder beneath it,
 * with its own privacy check. A path that is too long, or a base that cannot be made, refuses the start before any
 * process starts.
 */
export async function checkSocketOf(
  socketBase: string,
  endpoint: string,
  makeFolder: MakeFolder = (folder, options) =>
    fs.promises.mkdir(folder, options)
): Promise<EndpointCheck> {
  const checked = checkEndpoint(endpoint);
  if (checked.status === "refused") return checked;
  const made = await makeFolder(socketBase, {
    recursive: true,
    mode: SOCKET_BASE_MODE
  }).then(
    () => true,
    () => false
  );
  if (!made) return { status: "refused", reason: "host_not_started" };
  return checked;
}

/**
 * Accepts an endpoint whose path fits the socket limit and that the copied line can quote. A path that fails either
 * check is refused before any process starts.
 */
export function checkEndpoint(endpoint: string): EndpointCheck {
  if (Buffer.byteLength(endpoint) > ENDPOINT_PATH_LIMIT) {
    return { status: "refused", reason: "endpoint_path_too_long" };
  }
  if (UNSAFE_IN_COPIED_LINE.test(endpoint)) {
    return { status: "refused", reason: "endpoint_path_unsafe" };
  }
  return { status: "ok", endpoint };
}

/** The path with forward slashes, the form the native unix URL was proven with on Windows. */
export function posixPathOf(endpoint: string): string {
  return endpoint.replace(/\\/g, "/");
}

/** The `--listen` value that makes the native App Server bind this endpoint. */
export function listenUrlOf(endpoint: string): string {
  return `unix://${posixPathOf(endpoint)}`;
}
