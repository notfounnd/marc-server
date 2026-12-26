import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { activeLocale, loadTranslations, t } from "../src/i18n/index.js";

const I18N_IMPORT =
  /\bi18next\b|react-i18next|from ["'][^"']*i18n|import ["'][^"']*i18n/;

test("uses en_US as the default active locale", () => {
  assert.equal(activeLocale, "en_US");
});

test("resolves product text from the flat en_US catalog", () => {
  assert.equal(t("Cancel"), "Cancel");
  assert.equal(t("Create thread"), "Create thread");
  assert.equal(t("Incremental rebuild"), "Incremental rebuild");
  assert.equal(t("Full rebuild"), "Full rebuild");
  assert.equal(t("Title"), "Title");
});

test("interpolates i18next-style variables", () => {
  assert.equal(t("Synced {{time}}", { time: "10:30:00" }), "Synced 10:30:00");
});

test("falls back to the key for missing product text", () => {
  assert.equal(t("Missing product text"), "Missing product text");
});

test("keeps translation catalog flat and free of array values", () => {
  const translations = loadTranslations();
  for (const [key, value] of Object.entries(translations)) {
    assert.equal(typeof value, "string", `${key} must map to a string`);
    assert.equal(
      Array.isArray(value),
      false,
      `${key} must not map to an array`
    );
  }
});

test("keeps literal UI translation keys in the en_US catalog", () => {
  const translations = loadTranslations();
  const uiSources = walk(path.join(process.cwd(), "src", "ui")).filter((file) =>
    /\.(ts|tsx)$/.test(file)
  );
  const missing = uiSources
    .flatMap((file) => literalTranslationKeys(fs.readFileSync(file, "utf8")))
    .filter((key) => translations[key] === undefined);

  assert.deepEqual([...new Set(missing)].sort(), []);
});

test("keeps i18n usage scoped to the web UI", () => {
  const root = process.cwd();
  const allowed = [
    path.join("src", "i18n", "index.ts"),
    path.join("src", "ui", "app.tsx"),
    path.join("src", "ui", "app-content.tsx"),
    path.join("src", "ui", "app-sidebar.tsx"),
    path.join("src", "ui", "composer.tsx"),
    path.join("src", "ui", "content-header.tsx"),
    path.join("src", "ui", "content-header-actions.tsx"),
    path.join("src", "ui", "i18n.ts"),
    path.join("src", "ui", "main.tsx"),
    path.join("src", "ui", "modal-sheet-header.tsx"),
    path.join("src", "ui", "modals.tsx"),
    path.join("src", "ui", "thread-activation-form.tsx"),
    path.join("src", "ui", "thread-activation-menu.tsx"),
    path.join("src", "ui", "thread-sessions-menu.tsx"),
    path.join("src", "ui", "thread-view.tsx"),
    path.join("src", "ui", "thread-create-modal.tsx"),
    path.join("src", "ui", "use-workspace-memory-actions.ts"),
    path.join("src", "ui", "workspace-overview.tsx"),
    path.join("src", "ui", "workspace-pause-control.tsx"),
    path.join("src", "ui", "workspace-settings-modal.tsx"),
    path.join("test", "i18n.test.ts"),
    path.join("test", "ui-thread-activation-status.test.ts"),
    path.join("test", "ui-version.test.ts"),
    path.join("test", "ui-workspace-pause-catalog.test.ts")
  ];
  const violations = walk(path.join(root, "src"))
    .concat(walk(path.join(root, "test")))
    .map((file) => path.relative(root, file))
    .filter((relative) => !allowed.includes(relative))
    .filter((relative) =>
      I18N_IMPORT.test(fs.readFileSync(path.join(root, relative), "utf8"))
    );

  assert.deepEqual(violations, []);
});

test("keeps backend, MCP, CLI, and workspace contract strings out of the UI catalog", () => {
  const translations = loadTranslations();
  const forbiddenPatterns = [
    /workspace_bootstrap/,
    /agent_register/,
    /thread_read/,
    /MCP/,
    /daemon registry/,
    /Markdown artifact file name must not include folders/,
    /Invalid workspace payload/,
    /Usage:\n {2}marc daemon/
  ];
  const violations = Object.keys(translations).filter((key) =>
    forbiddenPatterns.some((pattern) => pattern.test(key))
  );

  assert.deepEqual(violations, []);
});

/** Every .ts and .tsx file under a root that must exist; the test fails loudly if it does not. */
function walk(root: string): string[] {
  assert.ok(fs.existsSync(root), `${root} must exist`);
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

function literalTranslationKeys(source: string): string[] {
  return [...source.matchAll(/\bt\(\s*"([^"]+)"/g)].map((match) => match[1]);
}
