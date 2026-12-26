/**
 * Counts the Codex clients attached to a workspace host from the operating system's table. The App Server reports no
 * list of its connected clients, so a client is a process whose command line names the host's endpoint and is not
 * the host or its proxy. The command line is matched where it is read and is never returned, stored or printed: the
 * reader yields only the pid and the start instant of each match. An unreadable table counts as one client, so a
 * host is never stopped while a terminal may still be attached to it.
 */
import { execFile } from "node:child_process";
import { posixPathOf } from "./codex-host-endpoint.js";

export type ClientsReading =
  | { status: "available"; count: number }
  | { status: "unavailable"; reason: string };

/** Counts the clients of one endpoint. Tests inject a fake; production reads the operating system. */
export type ClientsReader = (endpoint: string) => Promise<ClientsReading>;

/** The longest the listing may take before the table counts as unreadable. */
const LISTING_TIMEOUT_MS = 15_000;

/**
 * The one exception to the rule that no command line is read: a client is recognized by the endpoint on its command
 * line, and that is the only thing matched. The match happens inside this module, and only a pid and a start instant
 * leave it. The command line itself is never returned, stored, logged, or printed. The process-table reader keeps its rule.
 */
/** A marker in a command line that names the host itself or one of its proxies. Those are never clients. */
const HOST_MARKER = "app-server";

/** The output of a listing: one `pid startedAt` line per matching process. Nothing else leaves the reader. */
export const OS_CLIENTS_READER: ClientsReader = (endpoint) =>
  readClients(endpoint, process.platform);

export async function readClients(
  endpoint: string,
  platform: NodeJS.Platform
): Promise<ClientsReading> {
  const needle = posixPathOf(endpoint);
  const output = await listingOf(needle, platform);
  if (output === undefined) {
    return { status: "unavailable", reason: "clients_unreadable" };
  }
  return { status: "available", count: countOf(output) };
}

function countOf(output: string): number {
  const pids = output
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/)[0])
    .filter((pid) => pid !== undefined && /^\d+$/.test(pid));
  return new Set(pids).size;
}

function listingOf(
  needle: string,
  platform: NodeJS.Platform
): Promise<string | undefined> {
  if (platform === "win32") return windowsListing(needle);
  return posixListing(needle);
}

/** The CIM listing matches inside PowerShell and prints only the pid and the start instant of each match. */
function windowsListing(needle: string): Promise<string | undefined> {
  const quoted = needle.replace(/'/g, "''");
  const script = [
    `$needle = '${quoted}'`,
    "Get-CimInstance -ClassName Win32_Process -Property ProcessId,CreationDate,CommandLine |",
    "ForEach-Object {",
    "  $line = [string]$_.CommandLine",
    `  if ($line.Contains($needle) -and -not $line.Contains('${HOST_MARKER}')) {`,
    "    [string]$_.ProcessId + ' ' + ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds()",
    "  }",
    "}"
  ].join("\n");
  return run("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    script
  ]);
}

/** The `ps` listing is matched here, and only the pid of each match is kept. */
async function posixListing(needle: string): Promise<string | undefined> {
  const listing = await run("ps", ["-A", "-o", "pid=", "-o", "args="], "C");
  if (listing === undefined) return undefined;
  const matches = listing
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.includes(needle) && !line.includes(HOST_MARKER))
    .map((line) => line.split(/\s+/)[0]);
  return matches.join("\n");
}

function run(
  command: string,
  args: string[],
  locale?: string
): Promise<string | undefined> {
  const env =
    locale === undefined ? process.env : { ...process.env, LC_ALL: locale };
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      {
        env,
        timeout: LISTING_TIMEOUT_MS,
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024
      },
      (error, stdout) => resolve(error === null ? stdout : undefined)
    );
  });
}
