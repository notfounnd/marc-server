/**
 * The file side of a workspace host's record and socket: reads the record tolerantly, writes it atomically, and removes
 * the socket a dead host left behind. A record that cannot be read is reported as unreadable, never guessed at, so
 * the caller can only fail closed.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  parseHostRecord,
  serializeHostRecord,
  type HostRecord
} from "../core/codex-host-record.js";
import {
  HOST_FOLDER,
  RECORD_SUFFIX,
  recordFileOf
} from "./codex-host-endpoint.js";

/** A record file found under the data directory, and its record when the file reads as one. */
export type FoundRecord = { file: string; record: HostRecord | undefined };

/** Reads one record. A missing or malformed file yields undefined. */
export async function readHostRecord(
  file: string
): Promise<HostRecord | undefined> {
  const text = await readText(file);
  if (text === undefined) return undefined;
  return parseHostRecord(parseJson(text));
}

/** The last write queued for each record file. Writes to one file run in order, so no rename races another. */
const queues = new Map<string, Promise<void>>();

/**
 * Writes one record through a temporary file, so a crash never leaves half a record behind. Writes to the same file
 * run one after another: on Windows a rename onto a file another rename is replacing fails with EPERM.
 */
export function writeHostRecord(
  file: string,
  record: HostRecord
): Promise<void> {
  const previous = queues.get(file) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(() => writeOnce(file, record));
  queues.set(file, next);
  return next;
}

async function writeOnce(file: string, record: HostRecord): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${randomUUID()}.tmp`;
  await fs.writeFile(temp, serializeHostRecord(record));
  await fs.rename(temp, file);
}

/**
 * Removes the socket file a dead host left at an endpoint. The caller has proven that no host is live, so the file is
 * stale. The folder stays: the native App Server owns it.
 */
export async function clearStaleEndpoint(endpoint: string): Promise<void> {
  await fs.rm(endpoint, { force: true }).catch(() => undefined);
}
/** Every record file under the data directory, each with its record when it reads. */
export async function findHostRecords(dataDir: string): Promise<FoundRecord[]> {
  const names = await listNames(path.join(dataDir, HOST_FOLDER));
  const keys = names.filter((name) => name.endsWith(RECORD_SUFFIX));
  return Promise.all(
    keys.map(async (name) => {
      const key = name.slice(0, -RECORD_SUFFIX.length);
      const file = recordFileOf(dataDir, key);
      return { file, record: await readHostRecord(file) };
    })
  );
}

async function listNames(folder: string): Promise<string[]> {
  try {
    return await fs.readdir(folder);
  } catch {
    return [];
  }
}

async function readText(file: string): Promise<string | undefined> {
  try {
    return await fs.readFile(file, "utf8");
  } catch {
    return undefined;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
