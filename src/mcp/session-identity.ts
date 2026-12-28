/**
 * Identity of one MCP server process. Each call resolves its own identity (call-identity.ts) from its
 * `_meta` and the environment, and this object keeps only what the process has seen: per native session,
 * the instant of the first and the last identified call. Nothing here names "the last thread", so no call,
 * heartbeat or post can take its identity from another call. The object is created by the caller and
 * passed down, so tests can build several servers without sharing state.
 */
import {
  IDENTIFIED_LEASE_TTL_MS,
  type ClientName
} from "../core/client-identity.js";
import {
  resolveCallIdentity,
  type CallIdentity,
  type ProcessFacts
} from "./call-identity.js";
import { osClientOrigin, type ClientOrigin } from "./client-origin.js";

/** One native session this process has identified, as the heartbeat reports it. */
export type Association = {
  client: ClientName;
  nativeSessionId: string;
  identifiedAt: string;
  lastCallAt: string;
};

/** The heartbeat body of a process: its facts and every association it has seen. */
export type HeartbeatFields = ProcessFacts & { associations: Association[] };

export type SessionIdentityInput = {
  env: NodeJS.ProcessEnv;
  pid: number;
  ppid: number;
  hostId: string;
  now?: () => string;
  /** The origin of this process. Tests inject one with their own chain; by default it reads this machine's tree. */
  origin?: ClientOrigin;
};

export type SessionIdentity = {
  readonly pid: number;
  readonly ppid: number;
  readonly hostId: string;
  /** The Claude Code origin of this process, read again by each sensitive use. */
  readonly origin: ClientOrigin;
  /**
   * Resolves the identity of one call and records its instant. Undefined when the call names no valid
   * identity, in which case nothing is recorded.
   */
  callOf(meta: unknown): CallIdentity | undefined;
  /** A copy of the associations, for one heartbeat. Callers cannot change the process state through it. */
  heartbeatFields(): HeartbeatFields;
  /** Runs when a native session is identified for the first time in this process. */
  onIdentified(listener: () => void): () => void;
};

export function createSessionIdentity(
  input: SessionIdentityInput
): SessionIdentity {
  const envSessionId = readSessionId(input.env);
  const now = input.now ?? (() => new Date().toISOString());
  const facts: ProcessFacts = {
    pid: input.pid,
    ppid: input.ppid,
    hostId: input.hostId
  };
  const associations = new Map<string, Association>();
  const listeners = new Set<() => void>();
  const origin = input.origin ?? osClientOrigin(input.pid);

  /**
   * Drops a Codex association whose lease has lapsed. The daemon judges a lapsed lease and a missing one
   * alike (unknown), so the heartbeat stops carrying it and the map stops growing. A Claude Code association
   * stays: its lease is renewed by each heartbeat, so dropping it would change that judgement. A Claude Code
   * process has one session, so its entry cannot grow.
   */
  function pruneLapsedCodex(nowMs: number): void {
    for (const [id, entry] of associations) {
      if (entry.client !== "codex") continue;
      if (Date.parse(entry.lastCallAt) + IDENTIFIED_LEASE_TTL_MS > nowMs) {
        continue;
      }
      associations.delete(id);
    }
  }

  function record(call: CallIdentity): void {
    const at = now();
    const known = associations.get(call.nativeSessionId);
    associations.set(call.nativeSessionId, {
      client: call.client,
      nativeSessionId: call.nativeSessionId,
      identifiedAt: known?.identifiedAt ?? at,
      lastCallAt: at
    });
    if (known !== undefined) return;
    for (const listener of listeners) listener();
  }

  return {
    pid: facts.pid,
    ppid: facts.ppid,
    hostId: facts.hostId,
    origin,
    callOf: (meta) => {
      const call = resolveCallIdentity({
        envSessionId,
        meta,
        origin,
        ...facts
      });
      if (call === undefined) return undefined;
      record(call);
      return call;
    },
    heartbeatFields: () => {
      pruneLapsedCodex(Date.parse(now()));
      return {
        ...facts,
        associations: [...associations.values()].map((entry) => ({ ...entry }))
      };
    },
    onIdentified: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }
  };
}

function readSessionId(env: NodeJS.ProcessEnv): string | undefined {
  const value = env.CLAUDE_CODE_SESSION_ID?.trim();
  if (!value) return undefined;
  return value;
}

/** True when the environment names a non-blank Claude Code session, so this MCP process may have a Claude client. */
export function hasClaudeSession(env: NodeJS.ProcessEnv): boolean {
  return readSessionId(env) !== undefined;
}
