import type { WorkspaceInfo } from "../../types.js";
import { safeJoin } from "../../paths.js";
import { sectionChunks } from "./chunks.js";
import { MEMORY_SOURCE_AUTHORITIES, type MemorySource } from "./contract.js";
import { FileSession, type MemoryFilePort } from "./file-session.js";
import { rootRelativePath } from "./files.js";
import { memorySourcesOf, type SourceIdentity } from "./identity.js";
import { sectionsOrOverview } from "./sections.js";

const RULES_FILE = "RULES.md";
const RULES_TITLE = "Workspace rules";
const RULES_LEVELS = [2, 3];

// The workspace rules file. Absent rules yield no source.
export async function rulesIdentities(
  info: WorkspaceInfo,
  session: FileSession
): Promise<SourceIdentity[]> {
  const rules = await session.file(safeJoin(info.marcPath, RULES_FILE));
  if (!rules) return [];
  const sourcePath = rootRelativePath(info, rules.path);
  return [
    {
      sourceType: "rules",
      threadId: "@rules",
      title: RULES_TITLE,
      summaryPath: rules.path,
      relativeSummaryPath: sourcePath,
      reference: sourcePath,
      sourcePath,
      authority: MEMORY_SOURCE_AUTHORITIES.rules,
      hashTitle: RULES_TITLE,
      file: rules,
      chunks: (markdown) =>
        sectionChunks(
          "@rules:source",
          sectionsOrOverview(markdown, RULES_LEVELS)
        )
    }
  ];
}

export async function readRulesSources(
  info: WorkspaceInfo,
  port?: MemoryFilePort
): Promise<MemorySource[]> {
  const session = new FileSession(info.rootPath, port);
  return memorySourcesOf(await rulesIdentities(info, session));
}
