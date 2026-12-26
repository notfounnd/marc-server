# Evidências sanitizadas — perda do MCP na retomada

Os horários e as partições abaixo são observações desta atividade. Campos de eventos observados antes da poda estão separados do que permaneceu no SQLite. Ausência posterior de um registro não demonstra ausência da inicialização.

```json
{
  "originalIncident": {
    "pid": 18288,
    "threadId": "01a23ca0-fa82-75a3-9417-0e048e0f986e",
    "omissions": [
      {
        "epoch": 1796313997,
        "target": "codex_mcp::connection_manager::tool_catalog",
        "file": "codex-mcp\\src\\connection_manager\\tool_catalog.rs",
        "line": 418,
        "detail": " without an exact ready client server_name=mcp-marc"
      },
      {
        "epoch": 1796313997,
        "target": "codex_mcp::connection_manager::tool_catalog",
        "file": "codex-mcp\\src\\connection_manager\\tool_catalog.rs",
        "line": 418,
        "detail": " without an exact ready client server_name=context7 (environment local)"
      }
    ],
    "partitions": [
      {
        "threadId": null,
        "rows": 1000,
        "estimatedBytes": 211917,
        "firstEpoch": 1796314001,
        "lastEpoch": 1796314963
      },
      {
        "threadId": "01a23ca0-fa82-75a3-9417-0e048e0f986e",
        "rows": 185,
        "estimatedBytes": 359673,
        "firstEpoch": 1796313815,
        "lastEpoch": 1796314179
      },
      {
        "threadId": "01a23ca5-9d9f-7b20-988e-e14e5722f258",
        "rows": 13,
        "estimatedBytes": 23481,
        "firstEpoch": 1796314037,
        "lastEpoch": 1796314040
      },
      {
        "threadId": "01a23ca8-64f4-7f82-8177-143848f55c57",
        "rows": 30,
        "estimatedBytes": 38247,
        "firstEpoch": 1796313998,
        "lastEpoch": 1796314061
      }
    ]
  },
  "cases": [
    {
      "case": "first-canary",
      "pid": 22788,
      "marcReadyUtc": [],
      "firstTurnUtc": null,
      "marcOmissions": 0
    },
    {
      "case": "historical-copy",
      "pid": 26784,
      "marcReadyUtc": [],
      "firstTurnUtc": "2026-12-03T17:45:39+00:00",
      "marcOmissions": 0
    },
    {
      "case": "non-temp-before-trust",
      "pid": 22016,
      "marcReadyUtc": [],
      "firstTurnUtc": "2026-12-03T17:54:09+00:00",
      "marcOmissions": 0
    },
    {
      "case": "active-hooks",
      "pid": 4440,
      "marcReadyUtc": [],
      "firstTurnUtc": "2026-12-03T18:03:54+00:00",
      "marcOmissions": 0
    },
    {
      "case": "idle-before-first-prompt",
      "pid": 29968,
      "marcReadyUtc": [],
      "firstTurnUtc": "2026-12-03T18:11:35+00:00",
      "marcOmissions": 0
    },
    {
      "case": "windows-terminal",
      "pid": 3320,
      "marcReadyUtc": [],
      "firstTurnUtc": "2026-12-03T18:17:02+00:00",
      "marcOmissions": 0
    }
  ],
  "observedBeforePruning": [
    {
      "pid": 29968,
      "marcReadyEpoch": 1796321287,
      "firstTurnEpoch": 1796321495
    },
    {
      "pid": 3320,
      "marcReadyEpoch": 1796321787,
      "firstTurnEpoch": 1796321822
    }
  ],
  "windowsTerminal": {
    "windowPid": 27516,
    "nativePid": 3320,
    "firstPrompt": "escute a thread",
    "firstPromptWasOnlyPrompt": true,
    "copiedCommandMatchedUiAfterRun": true,
    "slotObserved": {
      "busy": false,
      "listening": true,
      "reason": "listening_delegated",
      "pastConflict": false
    },
    "partitions": [
      {
        "threadId": null,
        "rows": 1000,
        "estimatedBytes": 256843,
        "firstEpoch": 1796321831,
        "lastEpoch": 1796322513
      },
      {
        "threadId": "01a23ca0-fa82-75a3-9417-0e048e0f986e",
        "rows": 213,
        "estimatedBytes": 427219,
        "firstEpoch": 1796321786,
        "lastEpoch": 1796321969
      },
      {
        "threadId": "01a23d1f-3a39-7343-baf7-24eb3b8d6ac6",
        "rows": 42,
        "estimatedBytes": 83175,
        "firstEpoch": 1796321836,
        "lastEpoch": 1796321931
      },
      {
        "threadId": "01a23d20-c773-7e72-9fe3-70a4698f4b84",
        "rows": 330,
        "estimatedBytes": 643241,
        "firstEpoch": 1796321888,
        "lastEpoch": 1796322513
      },
      {
        "threadId": "01a23d20-c96f-71a1-b803-0b343bf7ee09",
        "rows": 35,
        "estimatedBytes": 66265,
        "firstEpoch": 1796321899,
        "lastEpoch": 1796321943
      }
    ]
  },
  "requiredProbe": [
    {
      "required": false,
      "pid": 29196,
      "opened": true,
      "error": null,
      "exitCode": 0,
      "noTurnStart": true
    },
    {
      "required": true,
      "pid": 29192,
      "opened": false,
      "error": {
        "code": -32603,
        "message": "error creating thread: Fatal error: Failed to initialize session: required MCP servers failed to initialize: mcp-marc: O sistema n�o pode encontrar o arquivo especificado. (os error 2)"
      },
      "exitCode": 0,
      "noTurnStart": true
    }
  ],
  "humanConfigUnchanged": true,
  "projectConfigUnchanged": true,
  "humanHooksUnchanged": true,
  "nativeVersionRecorded": "0.173.0",
  "sourceModificationTimeUtc": "2026-12-03T16:21:25.895878+00:00",
  "verdict": "not_reproduced; historical root cause and corrective end-to-end remain unproven"
}
```

## Limpeza final

```json
{"at": "2026-12-03T18:52:49.004973+00:00", "deleted": ["C:\\Projetos\\marc\\.tmp-mcp-home-check-20261203", "C:\\Users\\junior\\AppData\\Local\\Temp\\marc-mcp-resume-check-20261203"], "remaining": [], "humanConfigUnchanged": true, "projectConfigUnchanged": true, "ownProcessAudit": [], "nativeCleanup": {"method": "thread/delete", "deletedIds": ["01a23cf6-ff7a-7751-a26a-64c448191dbd", "01a23cf6-fdb2-73e1-96b1-a67c6d647bcd"], "remainingRows": [], "rolloutStillExists": false, "appServerPid": 23020, "exitCode": 0, "noTurnStart": true, "humanConfigUnchanged": true}, "humanDaemonPreserved": 31624}
```
