import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import type { MemorySourceType } from "../src/core/memory/sources/contract.js";
import { WorkspaceFileCache } from "../src/core/memory/sources/file-cache.js";
import {
  readIndexedSources,
  readSourceFingerprints
} from "../src/core/memory/sources/index.js";
import type {
  WorkspaceDocumentSource,
  WorkspaceInfo
} from "../src/core/types.js";
import { tempWorkspace } from "./memory-test-helpers.js";
import {
  chatMessage,
  summary,
  writeArtifact,
  writeFileAt
} from "./memory-layers-fixtures.js";
import {
  ALL_LAYERS,
  fingerprintsOf,
  laterClock,
  marcFile,
  probePort,
  removeWorkspace,
  rootFile,
  settingsFor
} from "./memory-source-port-helpers.js";

const EVERY_TYPE: MemorySourceType[] = [
  "summary",
  "artifact",
  "rules",
  "document",
  "chat"
];

async function writeScenario(info: WorkspaceInfo): Promise<void> {
  await writeFileAt(
    marcFile(info, "threads/t1/SUMMARY.md"),
    summary("t1", "Alfa")
  );
  await writeFileAt(
    marcFile(info, "threads/t1/CHAT.md"),
    `# Projeto alfa\n\n${chatMessage("m1", "artifacts/plano.md")}\n\n${chatMessage("m2", "artifacts/plano.md")}`
  );
  await writeArtifact(info, "t1", "plano.md", "# Plano\n\nPasso um.\n");
  await writeArtifact(info, "t1", "extra.md", "Sem vínculo.\n");
  await writeFileAt(
    marcFile(info, "threads/t2/SUMMARY.md"),
    summary("t2", "Beta")
  );
  await writeFileAt(
    marcFile(info, "threads/t2/CHAT.md"),
    chatMessage("m1", "artifacts/nota.md")
  );
  await writeArtifact(info, "t2", "nota.md", "# Nota\n\nTexto.\n");
  await writeFileAt(
    marcFile(info, "threads/t3/CHAT.md"),
    chatMessage("m1", "artifacts/x.md")
  );
  await writeFileAt(marcFile(info, "threads/t4/SUMMARY.md"), "");
  await writeFileAt(marcFile(info, "RULES.md"), "# Regras\n\nRegra única.\n");
  await writeFileAt(rootFile(info, "docs/policy.md"), "# Política\n\nTexto.\n");
  await writeFileAt(rootFile(info, "docs/guide/notes.md"), "Sem título.\n");
  await writeFileAt(rootFile(info, "docs/other.md"), "# Outro\n\nAlfa beta.\n");
}

const SOURCES: WorkspaceDocumentSource[] = [
  { path: "docs/policy.md", authority: "normative" },
  { path: "docs", authority: "reference" }
];

async function warmFingerprints(
  info: WorkspaceInfo,
  cache: WorkspaceFileCache,
  documents: WorkspaceDocumentSource[]
) {
  return readSourceFingerprints(
    info,
    settingsFor(documents),
    ALL_LAYERS,
    cache,
    probePort(laterClock()).port
  );
}

async function rebuildFingerprints(
  info: WorkspaceInfo,
  documents: WorkspaceDocumentSource[]
) {
  return fingerprintsOf(
    await readIndexedSources(info, settingsFor(documents), ALL_LAYERS)
  );
}

test("a read that asks for no layer opens no file", async () => {
  const info = await tempWorkspace();
  try {
    await writeScenario(info);
    const probe = probePort(laterClock());
    const fingerprints = await readSourceFingerprints(
      info,
      settingsFor(SOURCES),
      [],
      new WorkspaceFileCache(),
      probe.port
    );
    const sources = await readIndexedSources(
      info,
      settingsFor(SOURCES),
      [],
      probe.port
    );
    assert.deepEqual(fingerprints, []);
    assert.deepEqual(sources, []);
    assert.deepEqual(probe.opened, []);
  } finally {
    await removeWorkspace(info);
  }
});

test("fingerprints match the rebuild's sources for all five source types, in order", async () => {
  const info = await tempWorkspace();
  try {
    await writeScenario(info);
    const cache = new WorkspaceFileCache();
    const fingerprints = await warmFingerprints(info, cache, SOURCES);
    const sources = await readIndexedSources(
      info,
      settingsFor(SOURCES),
      ALL_LAYERS
    );
    assert.deepEqual(fingerprints, fingerprintsOf(sources));
    assert.deepEqual(
      [...new Set(fingerprints.map((source) => source.sourceType))].sort(),
      [...EVERY_TYPE].sort()
    );
  } finally {
    await removeWorkspace(info);
  }
});

test("fingerprints match the rebuild's sources after each change, with a warm cache", async () => {
  const info = await tempWorkspace();
  try {
    await writeScenario(info);
    const cache = new WorkspaceFileCache();
    let documents = SOURCES;
    await warmFingerprints(info, cache, documents);

    await writeFileAt(
      marcFile(info, "threads/t1/CHAT.md"),
      `# Projeto beta\n\n${chatMessage("m1", "artifacts/plano.md")}\n\n${chatMessage("m2", "artifacts/plano.md")}`
    );
    assert.deepEqual(
      await warmFingerprints(info, cache, documents),
      await rebuildFingerprints(info, documents)
    );

    await writeFileAt(
      marcFile(info, "threads/t2/SUMMARY.md"),
      summary("t2", "Gama")
    );
    assert.deepEqual(
      await warmFingerprints(info, cache, documents),
      await rebuildFingerprints(info, documents)
    );

    await writeFileAt(
      marcFile(info, "threads/t1/CHAT.md"),
      `# Projeto beta\n\n${chatMessage("m1", "artifacts/plano.md")}\n\n${chatMessage("m2", "artifacts/plano.md")}\n\n${chatMessage("m3", "artifacts/extra.md")}`
    );
    assert.deepEqual(
      await warmFingerprints(info, cache, documents),
      await rebuildFingerprints(info, documents)
    );

    await writeFileAt(
      rootFile(info, "docs/other.md"),
      "# Outro\n\nAlfa gama.\n"
    );
    assert.deepEqual(
      await warmFingerprints(info, cache, documents),
      await rebuildFingerprints(info, documents)
    );

    await writeFileAt(rootFile(info, "docs/new.md"), "# Novo\n\nTexto.\n");
    assert.deepEqual(
      await warmFingerprints(info, cache, documents),
      await rebuildFingerprints(info, documents)
    );

    await fs.rm(rootFile(info, "docs/guide/notes.md"));
    assert.deepEqual(
      await warmFingerprints(info, cache, documents),
      await rebuildFingerprints(info, documents)
    );

    documents = [
      { path: "docs/policy.md", authority: "normative" },
      { path: "docs", authority: "normative" }
    ];
    assert.deepEqual(
      await warmFingerprints(info, cache, documents),
      await rebuildFingerprints(info, documents)
    );
  } finally {
    await removeWorkspace(info);
  }
});
