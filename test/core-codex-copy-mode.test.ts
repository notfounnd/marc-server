import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import {
  codexSettingsInputOf,
  readCodexCopyMode
} from "../src/core/codex-copy-mode.js";
import {
  readWorkspaceSettingsInWorkspace,
  updateWorkspaceSettingsInWorkspace,
  workspaceSettingsPath
} from "../src/core/memory/index.js";
import type { WorkspaceInfo } from "../src/core/types.js";
import { tempWorkspace } from "./memory-test-helpers.js";

const KEPT = {
  memory: { autoRebuild: false, embeddingBatchSize: 8, documentSources: [] },
  activation: { cyclesPerStage: 5, turnTimeoutMinutes: 90 },
  listening: { defaultOn: true }
};

const READABLE_FILES: Array<{
  name: string;
  content: unknown;
  copyMode: string;
}> = [
  {
    name: "a copy mode of remote",
    content: { codex: { copyMode: "remote" } },
    copyMode: "remote"
  },
  {
    name: "a copy mode that is not a mode",
    content: { codex: { copyMode: "auto" } },
    copyMode: "no-daemon"
  },
  {
    name: "a codex section that is not an object",
    content: { codex: "remote" },
    copyMode: "no-daemon"
  },
  { name: "no codex section", content: KEPT, copyMode: "no-daemon" }
];

const INPUT_ROWS: Array<{ name: string; value: unknown; expected: unknown }> = [
  { name: "an absent section", value: undefined, expected: undefined },
  { name: "an empty section", value: {}, expected: {} },
  {
    name: "a remote mode",
    value: { copyMode: "remote" },
    expected: { copyMode: "remote" }
  },
  {
    name: "a value that is not a mode",
    value: { copyMode: "auto" },
    expected: "invalid"
  },
  { name: "a section that is a string", value: "remote", expected: "invalid" }
];

function render(document: unknown): string {
  return `${JSON.stringify(document, null, 2)}\n`;
}

async function writeSettings(info: WorkspaceInfo, content: string) {
  await fs.writeFile(workspaceSettingsPath(info), content, "utf8");
}

async function readDocument(info: WorkspaceInfo): Promise<unknown> {
  return JSON.parse(await fs.readFile(workspaceSettingsPath(info), "utf8"));
}

test("the Codex copy mode is no-daemon before any save", async () => {
  const info = await tempWorkspace();
  assert.deepEqual((await readWorkspaceSettingsInWorkspace(info)).codex, {
    copyMode: "no-daemon"
  });
  assert.equal(await readCodexCopyMode(info.rootPath), "no-daemon");
  assert.equal(await readCodexCopyMode(), "no-daemon");
});

test("a settings file with unreadable JSON reads the Codex copy mode as no-daemon", async () => {
  const info = await tempWorkspace();
  await writeSettings(info, "{ not json");
  assert.equal(await readCodexCopyMode(info.rootPath), "no-daemon");
});

for (const row of READABLE_FILES) {
  test(`a settings file with ${row.name} reads the Codex copy mode as ${row.copyMode}`, async () => {
    const info = await tempWorkspace();
    await writeSettings(info, render(row.content));
    assert.equal(await readCodexCopyMode(info.rootPath), row.copyMode);
    assert.deepEqual((await readWorkspaceSettingsInWorkspace(info)).codex, {
      copyMode: row.copyMode
    });
  });
}

test("saving the Codex copy mode writes it and keeps the memory, activation and listening sections", async () => {
  const info = await tempWorkspace();
  await writeSettings(info, render(KEPT));
  await updateWorkspaceSettingsInWorkspace(info, {
    codex: { copyMode: "remote" }
  });
  assert.deepEqual(await readDocument(info), {
    ...KEPT,
    codex: { copyMode: "remote" }
  });
  assert.equal(await readCodexCopyMode(info.rootPath), "remote");
});

test("a memory save keeps the Codex section, including keys this code does not own", async () => {
  const info = await tempWorkspace();
  await writeSettings(
    info,
    render({ ...KEPT, codex: { copyMode: "remote", note: "kept" } })
  );
  await updateWorkspaceSettingsInWorkspace(info, {
    memory: { autoRebuild: true }
  });
  assert.deepEqual(((await readDocument(info)) as { codex: unknown }).codex, {
    copyMode: "remote",
    note: "kept"
  });
});

test("a save that does not touch the Codex copy mode writes no codex section", async () => {
  const info = await tempWorkspace();
  await updateWorkspaceSettingsInWorkspace(info, {
    memory: { autoRebuild: true }
  });
  assert.equal("codex" in ((await readDocument(info)) as object), false);
});

for (const row of INPUT_ROWS) {
  test(`the Codex settings input for ${row.name} is read as the save expects`, () => {
    assert.deepEqual(codexSettingsInputOf(row.value), row.expected);
  });
}
