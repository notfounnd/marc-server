import { useEffect, useRef, useState } from "react";
import type { ApiGet, ThreadSessionsView } from "./types.js";

export type ThreadSessionsStatus = "loading" | "ready" | "error";

/** The state belongs to one workspace and thread key; a different key reads as loading. */
export type ThreadSessionsState = {
  key: string;
  status: ThreadSessionsStatus;
  view?: ThreadSessionsView;
  reason?: string;
};

const LOADING: ThreadSessionsState = { key: "", status: "loading" };

/**
 * While the menu is open, its view is read again this often. The daemon keeps its process readings for about two
 * seconds, so a shorter interval would read the same table; a longer one shows a change of listening late.
 */
export const SESSIONS_REFRESH_MS = 5_000;

/** The timer port of the open refresh: the browser's in the app, a fake clock in the tests. */
export type RefreshClock = {
  setInterval(run: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
};

const BROWSER_CLOCK: RefreshClock = {
  setInterval: (run, ms) => globalThis.setInterval(run, ms),
  clearInterval: (handle) =>
    globalThis.clearInterval(handle as ReturnType<typeof setInterval>)
};

export function threadSessionsPath(
  workspaceId: string,
  threadId: string
): string {
  return `/api/workspaces/${encodeURIComponent(workspaceId)}/threads/${encodeURIComponent(threadId)}/sessions`;
}

/** A failed request keeps its reason so the menu can say why the sessions are unavailable. */
export async function loadThreadSessions(
  api: ApiGet,
  key: string,
  path: string
): Promise<ThreadSessionsState> {
  try {
    const view = await api<ThreadSessionsView>(path);
    return { key, status: "ready", view };
  } catch (error) {
    return { key, status: "error", reason: errorText(error) };
  }
}

export function visibleSessions(
  state: ThreadSessionsState,
  key: string
): ThreadSessionsState {
  if (state.key === key) return state;
  return { ...LOADING, key };
}

/**
 * What an effect of the hook does: an open menu refreshes on an interval, a closed one loads once on selection or on a
 * refresh mark, and the render that closes the menu loads nothing.
 */
export function sessionsEffectOf(
  open: boolean,
  closing: boolean
): "refresh" | "load" | "none" {
  if (open) return "refresh";
  return closing ? "none" : "load";
}

/**
 * Loads the view at once, then every SESSIONS_REFRESH_MS, until stopped. A response that arrives after the stop, or
 * after a later request has started, is not applied: the menu never shows an older view over a newer one.
 */
export function startOpenRefresh(input: {
  load(): Promise<ThreadSessionsState>;
  apply(state: ThreadSessionsState): void;
  clock: RefreshClock;
}): () => void {
  let active = true;
  let latest = 0;
  const refresh = (): void => {
    latest += 1;
    const request = latest;
    void input.load().then((next) => {
      if (active && request === latest) input.apply(next);
    });
  };
  refresh();
  const handle = input.clock.setInterval(refresh, SESSIONS_REFRESH_MS);
  return () => {
    active = false;
    input.clock.clearInterval(handle);
  };
}

/**
 * Fetches the thread sessions on selection, on a refresh mark, and while the menu is open, on the interval.
 * Closing the menu stops the interval, and a response that arrives after the close or a thread switch is dropped.
 */
export function useThreadSessions({
  api,
  workspaceId,
  threadId,
  syncMark,
  open
}: {
  api: ApiGet;
  workspaceId: string;
  threadId: string;
  syncMark: Date | undefined;
  open: boolean;
}): ThreadSessionsState {
  const key = `${workspaceId}:${threadId}`;
  const path = threadSessionsPath(workspaceId, threadId);
  const [state, setState] = useState<ThreadSessionsState>(LOADING);
  const wasOpen = useRef(false);

  useEffect(() => {
    const closing = wasOpen.current && !open;
    wasOpen.current = open;
    const action = sessionsEffectOf(open, closing);
    if (action === "refresh") {
      return startOpenRefresh({
        load: () => loadThreadSessions(api, key, path),
        apply: setState,
        clock: BROWSER_CLOCK
      });
    }
    if (action === "none") return undefined;
    let current = true;
    void loadThreadSessions(api, key, path).then((next) => {
      if (current) setState(next);
    });
    return () => {
      current = false;
    };
  }, [api, key, path, syncMark, open]);

  return visibleSessions(state, key);
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
