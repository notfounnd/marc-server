import type { CodexFiles, FileFacts } from "../src/core/codex-resolution.js";

/**
 * A fake filesystem for the Codex resolver. Each file is text or bytes at a path, and a link maps a path to
 * its single target. Directories are implied. Nothing is read from the disk. Every answer is a lookup in a
 * table built from the declared entries, so a path that is not declared answers undefined.
 */
export type FakeEntries = {
  files?: Record<string, string | Uint8Array>;
  links?: Record<string, string>;
};

/** The first bytes of a Windows executable: a binary the table can read as a native candidate. */
export const PE_BYTES = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);

export function fakeFilesOf(entries: FakeEntries): CodexFiles {
  const files = new Map<string, string | Uint8Array>(
    Object.entries(entries.files ?? {})
  );
  const paths = [...files.keys()];
  // A declared link overrides a file at the same path; every other path points at itself.
  const targets = new Map<string, string>([
    ...paths.map((path): [string, string] => [path, path]),
    ...Object.entries(entries.links ?? {})
  ]);
  const existing = new Map(paths.map((path) => [path, path]));
  const targetOf = (path: string): string => targets.get(path) as string;
  const facts = new Map<string, FileFacts>(
    paths.map((path) => [
      path,
      { isFile: true, size: bytesOf(files.get(path)).length, mtimeMs: 1 }
    ])
  );
  const bytes = new Map(paths.map((path) => [path, bytesOf(files.get(path))]));
  const texts = new Map(
    Object.entries(entries.files ?? {}).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string"
    )
  );
  return {
    stat: async (path) => facts.get(targetOf(path)),
    realpath: async (path) => existing.get(targetOf(path)),
    head: async (path, length) =>
      (bytes.get(targetOf(path)) as Uint8Array | undefined)?.subarray(
        0,
        length
      ),
    text: async (path) => texts.get(targetOf(path))
  };
}

/** Text becomes its UTF-8 bytes; a byte array is copied as it is. */
function bytesOf(entry: string | Uint8Array | undefined): Uint8Array {
  return new Uint8Array(Buffer.from(entry as string));
}
