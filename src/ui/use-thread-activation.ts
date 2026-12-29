import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useState
} from "react";
import type {
  ActivationStageId,
  ApiGet,
  ApiWrite,
  ThreadActivationView,
  WorkspaceActivationView
} from "./types.js";
import type { LeadBody } from "./thread-activation-people.js";
import {
  serverFailureOf,
  type ServerFailure
} from "./thread-activation-failures.js";
import {
  ThreadActivationStore,
  isBlocked,
  retryDelayMs,
  type ActionPhase,
  type ActivationEvent,
  type ActivationModel,
  type ActivationStatus
} from "./thread-activation-sync.js";

export type { ActivationStatus };

/**
 * The state belongs to one workspace and thread key. `actionKey` names the card whose action is in
 * flight, and `phase` says how far it is; both are absent when nothing is blocked.
 */
export type ThreadActivationState = {
  key: string;
  status: ActivationStatus;
  view?: ThreadActivationView;
  failure?: ServerFailure;
  actionFailure?: ServerFailure;
  actionKey?: string;
  phase?: ActionPhase;
};

export type WorkspaceActivationState = {
  key: string;
  status: ActivationStatus;
  view?: WorkspaceActivationView;
  reason?: string;
};

const LOADING_KEY = "";

export function threadActivationPath(
  workspaceId: string,
  threadId: string
): string {
  return `/api/workspaces/${encodeURIComponent(workspaceId)}/threads/${encodeURIComponent(threadId)}/activation`;
}

export function threadPolicyPath(
  workspaceId: string,
  threadId: string
): string {
  return `${threadActivationPath(workspaceId, threadId)}/policy`;
}

export function threadLeadPath(workspaceId: string, threadId: string): string {
  return `${threadActivationPath(workspaceId, threadId)}/lead`;
}

export type StageActionName = "extend" | "advance";

export function threadStageActionPath(
  workspaceId: string,
  threadId: string,
  action: StageActionName
): string {
  return `${threadActivationPath(workspaceId, threadId)}/${action}`;
}

export function workspaceActivationPath(workspaceId: string): string {
  return `/api/workspaces/${encodeURIComponent(workspaceId)}/activation`;
}

/** Dispatch table: the pause state to its daemon action. */
const PAUSE_ACTIONS: Record<string, string> = {
  true: "pause",
  false: "resume"
};

export function pauseActionPath(workspaceId: string, paused: boolean): string {
  return `${workspaceActivationPath(workspaceId)}/${PAUSE_ACTIONS[String(paused)]}`;
}

export function recoverPath(workspaceId: string): string {
  return `${workspaceActivationPath(workspaceId)}/recover`;
}

/**
 * Reads the thread activation view of the selected thread. The app loads it once per selection and
 * refreshes it whenever the app sync mark changes, so the panel and the message stamps share it.
 */
export function useThreadActivation({
  api,
  workspaceId,
  threadId,
  syncMark,
  enabled
}: {
  api: ApiGet;
  workspaceId: string;
  threadId: string;
  syncMark: Date | undefined;
  enabled: boolean;
}): {
  state: ThreadActivationState;
  replace: (view: ThreadActivationView) => void;
  reload: () => void;
  clearActionFailure: () => void;
  act: (actionKey: string, call: () => Promise<unknown>) => Promise<void>;
} {
  const key = `${workspaceId}:${threadId}`;
  const path = threadActivationPath(workspaceId, threadId);
  const [store] = useState(() => new ThreadActivationStore());
  const [, render] = useReducer((count: number) => count + 1, 0);
  const [revision, setRevision] = useState(0);
  // The visible model is derived at render: a thread that is not the current visit shows no old view, so
  // no commit carries one. The layout effect marks the visit before any read of it starts.
  const model = store.visible(key);
  const { phase, failures } = model;

  const dispatch = useCallback(
    (eventKey: string, event: ActivationEvent): ActivationModel => {
      const next = store.dispatch(eventKey, event);
      render();
      return next;
    },
    [store]
  );
  const reload = useCallback(() => setRevision((count) => count + 1), []);

  const clearActionFailure = useCallback(() => {
    dispatch(key, { type: "actionFailureCleared" });
  }, [dispatch, key]);

  useLayoutEffect(() => {
    store.open(key);
    render();
  }, [store, key]);

  useEffect(() => {
    if (!enabled) return;
    const seq = store.nextSeq();
    void api<ThreadActivationView>(path).then(
      (view) => dispatch(key, { type: "viewLoaded", seq, view }),
      (error: unknown) =>
        dispatch(key, {
          type: "readFailed",
          seq,
          failure: serverFailureOf(error)
        })
    );
  }, [api, key, path, syncMark, enabled, revision, store, dispatch]);

  useEffect(() => {
    if (!enabled || phase !== "retrying") return;
    const timer = setTimeout(reload, retryDelayMs(failures));
    return () => clearTimeout(timer);
  }, [enabled, phase, failures, key, reload]);

  // A written view never clears a block. While one is blocked, a new read starts; it is numbered after the
  // write, so it is the read that may clear the block.
  const replace = useCallback(
    (view: ThreadActivationView) => {
      const next = dispatch(key, {
        type: "viewWritten",
        seq: store.nextSeq(),
        view
      });
      if (isBlocked(next)) reload();
    },
    [dispatch, key, reload, store]
  );

  const act = useCallback(
    async (actionKey: string, call: () => Promise<unknown>): Promise<void> => {
      if (isBlocked(store.model(key))) return;
      dispatch(key, { type: "actionStarted", actionKey });
      try {
        await call();
        dispatch(key, { type: "actionAnswered", issued: store.issued() });
      } catch (error) {
        dispatch(key, {
          type: "actionAnswered",
          issued: store.issued(),
          actionFailure: serverFailureOf(error)
        });
      }
      reload();
    },
    [dispatch, key, reload, store]
  );

  return {
    state: {
      key,
      status: model.status,
      view: model.view,
      failure: model.failure,
      actionFailure: model.actionFailure,
      actionKey: model.actionKey,
      phase: model.phase
    },
    replace,
    reload,
    clearActionFailure,
    act
  };
}

/** Reads the workspace pause, for the workspace view that has no thread to read it from. */
export function useWorkspaceActivation({
  api,
  workspaceId,
  syncMark
}: {
  api: ApiGet;
  workspaceId: string;
  syncMark: Date | undefined;
}): {
  state: WorkspaceActivationState;
  replace: (view: WorkspaceActivationView) => void;
} {
  const path = workspaceActivationPath(workspaceId);
  const [state, setState] = useState<WorkspaceActivationState>({
    key: LOADING_KEY,
    status: "loading"
  });

  useEffect(() => {
    let current = true;
    void loadWorkspaceActivation(api, workspaceId, path).then((next) => {
      if (current) setState(next);
    });
    return () => {
      current = false;
    };
  }, [api, workspaceId, path, syncMark]);

  return {
    state: visibleWorkspaceState(state, workspaceId),
    replace: (view) => setState({ key: workspaceId, status: "ready", view })
  };
}

async function loadWorkspaceActivation(
  api: ApiGet,
  key: string,
  path: string
): Promise<WorkspaceActivationState> {
  try {
    const view = await api<WorkspaceActivationView>(path);
    return { key, status: "ready", view };
  } catch (error) {
    return { key, status: "error", reason: errorText(error) };
  }
}

function visibleWorkspaceState(
  state: WorkspaceActivationState,
  key: string
): WorkspaceActivationState {
  if (state.key === key) return state;
  return { key, status: "loading" };
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/** The write calls the editor, the stage actions, the lead and the pause control make. */
export async function saveThreadPolicy(
  apiPut: ApiWrite,
  workspaceId: string,
  threadId: string,
  form: unknown
): Promise<ThreadActivationView> {
  return apiPut<ThreadActivationView>(
    threadPolicyPath(workspaceId, threadId),
    form
  );
}

export async function recoverWorkspace(
  apiPost: ApiWrite,
  workspaceId: string
): Promise<unknown> {
  return apiPost(recoverPath(workspaceId), {});
}

/** The human extends the current stage. The body names the stage the human saw, so a stale click is refused. */
export async function extendStage(
  apiPost: ApiWrite,
  workspaceId: string,
  threadId: string,
  expectedStage: string
): Promise<ThreadActivationView> {
  return apiPost<ThreadActivationView>(
    threadStageActionPath(workspaceId, threadId, "extend"),
    { expectedStage }
  );
}

/** The human advances to a stage ahead. The body names the stage seen and the destination. */
export async function advanceStage(
  apiPost: ApiWrite,
  workspaceId: string,
  threadId: string,
  expectedStage: string,
  to: ActivationStageId
): Promise<ThreadActivationView> {
  return apiPost<ThreadActivationView>(
    threadStageActionPath(workspaceId, threadId, "advance"),
    { expectedStage, to }
  );
}

/** The human makes an architect the lead. The daemon answers with the change, not with the view. */
export async function changeThreadLead(
  apiPut: ApiWrite,
  workspaceId: string,
  threadId: string,
  body: LeadBody
): Promise<unknown> {
  return apiPut(threadLeadPath(workspaceId, threadId), body);
}

export async function setWorkspacePaused(
  apiPost: ApiWrite,
  workspaceId: string,
  paused: boolean
): Promise<{ paused: boolean; pausedAt?: string }> {
  return apiPost<{ paused: boolean; pausedAt?: string }>(
    pauseActionPath(workspaceId, paused),
    {}
  );
}
