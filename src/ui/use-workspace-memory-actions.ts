import { useEffect, useState } from "react";
import i18n from "./i18n.js";
import { showNotification } from "./notifications.js";
import type {
  ApiGet,
  MemoryIndexHealth,
  StatusKind,
  Workspace
} from "./types.js";

type ApiPost = <T>(path: string, body: unknown) => Promise<T>;

/** The part of the workspace settings view this hook reads and writes. */
type WorkspaceSettingsView = {
  activation: { cyclesPerStage: number; turnTimeoutMinutes: number };
  listening: { defaultOn: boolean };
  codex: { copyMode: "no-daemon" | "remote" };
};
type Refresh = (options?: {
  force?: boolean;
  includeThread?: boolean;
}) => Promise<void>;

type MemoryPurgeResult = {
  bytesRemoved: number;
};

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export function useWorkspaceMemoryActions({
  api,
  apiPost,
  refresh,
  selectedMemoryHealth,
  selectedWorkspace,
  setStatus,
  setStatusKind
}: {
  api: ApiGet;
  apiPost: ApiPost;
  refresh: Refresh;
  selectedMemoryHealth?: MemoryIndexHealth;
  selectedWorkspace?: Workspace;
  setStatus: (status: string) => void;
  setStatusKind: (kind: StatusKind) => void;
}) {
  const workspaceId = selectedWorkspace?.id;
  const [cyclesPerStage, setCyclesPerStage] = useState<number | undefined>();
  const [turnTimeoutMinutes, setTurnTimeoutMinutes] = useState<
    number | undefined
  >();
  const [listeningDefaultOn, setListeningDefaultOn] = useState<
    boolean | undefined
  >();
  const [codexRemoteOn, setCodexRemoteOn] = useState<boolean | undefined>();

  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    void api<WorkspaceSettingsView>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/settings`
    )
      .then((settings) => {
        if (!active) return;
        setCyclesPerStage(settings.activation.cyclesPerStage);
        setTurnTimeoutMinutes(settings.activation.turnTimeoutMinutes);
        setListeningDefaultOn(settings.listening.defaultOn);
        setCodexRemoteOn(settings.codex.copyMode === "remote");
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, workspaceId]);

  useEffect(() => {
    const memoryBusy =
      selectedMemoryHealth?.preparing || selectedMemoryHealth?.rebuilding;
    if (!memoryBusy) return;
    const timer = window.setTimeout(() => {
      void refresh({ force: true, includeThread: true });
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [
    refresh,
    selectedMemoryHealth?.preparing,
    selectedMemoryHealth?.rebuilding
  ]);

  async function postWorkspace<T = unknown>(
    path: string,
    body: unknown
  ): Promise<T | undefined> {
    if (!selectedWorkspace) return;
    try {
      const result = await apiPost<T>(
        `/api/workspaces/${encodeURIComponent(selectedWorkspace.id)}${path}`,
        body
      );
      await refresh({ force: true, includeThread: true });
      return result;
    } catch (error) {
      setStatusKind("error");
      setStatus(errorText(error));
      return undefined;
    }
  }

  async function purgeUnusedMemory(): Promise<void> {
    const result = await postWorkspace<MemoryPurgeResult>("/memory/purge", {});
    if (!result) return;
    showNotification(
      i18n.t("Memory purge released {{size}}.", {
        size: formatBytes(result.bytesRemoved)
      })
    );
  }

  return {
    prepareMemoryModel: () => postWorkspace("/memory/prepare", {}),
    purgeUnusedMemory,
    rebuildMemoryIndex: (mode: "incremental" | "full") =>
      postWorkspace("/memory/rebuild", { mode }),
    updateWorkspaceAutoRebuild: (autoRebuild: boolean) =>
      postWorkspace("/settings", { memory: { autoRebuild } }),
    updateWorkspaceEmbeddingBatchSize: (embeddingBatchSize: number) =>
      postWorkspace("/settings", { memory: { embeddingBatchSize } }),
    settings: {
      cycles: {
        value: cyclesPerStage,
        save: async (cycles: number): Promise<void> => {
          const saved = await postWorkspace<WorkspaceSettingsView>(
            "/settings",
            { activation: { cyclesPerStage: cycles } }
          );
          if (saved) setCyclesPerStage(cycles);
        }
      },
      turnTimeout: {
        value: turnTimeoutMinutes,
        save: async (minutes: number): Promise<void> => {
          const saved = await postWorkspace<WorkspaceSettingsView>(
            "/settings",
            { activation: { turnTimeoutMinutes: minutes } }
          );
          if (saved) setTurnTimeoutMinutes(minutes);
        }
      },
      listening: {
        value: listeningDefaultOn,
        save: async (defaultOn: boolean): Promise<void> => {
          const saved = await postWorkspace<WorkspaceSettingsView>(
            "/settings",
            { listening: { defaultOn } }
          );
          if (saved) setListeningDefaultOn(defaultOn);
        }
      },
      codexRemote: {
        value: codexRemoteOn,
        save: async (remote: boolean): Promise<void> => {
          const saved = await postWorkspace<WorkspaceSettingsView>(
            "/settings",
            { codex: { copyMode: remote ? "remote" : "no-daemon" } }
          );
          if (saved) setCodexRemoteOn(remote);
        }
      }
    }
  };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = "B";
  for (const nextUnit of units) {
    value /= 1024;
    unit = nextUnit;
    if (value < 1024) break;
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${unit}`;
}
