import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const codexUrl = new URL(
  "../src/ui/workspace-settings-codex.tsx",
  import.meta.url
).href;
const listeningUrl = new URL(
  "../src/ui/workspace-settings-listening.tsx",
  import.meta.url
).href;
const { CodexRemoteModeField } = (await import(codexUrl)) as {
  CodexRemoteModeField: React.ComponentType<{
    remote: boolean;
    onSave: (remote: boolean) => Promise<void>;
    t: (key: string) => string;
  }>;
};
const { ListeningDefaultField } = (await import(listeningUrl)) as {
  ListeningDefaultField: React.ComponentType<{
    defaultOn: boolean;
    onSave: (defaultOn: boolean) => Promise<void>;
    t: (key: string) => string;
  }>;
};

const FIXED_HINT =
  "Off: Copy opens Codex without the App Server. On: Copy connects Codex to the daemon's App Server.";
/** React escapes the apostrophe of the hint in markup, so the expected text is escaped the same way. */
const FIXED_HINT_MARKUP = FIXED_HINT.replace("'", "&#x27;");
const SHARED_MARKERS = [
  'class="workspace-settings-cycles-row"',
  'role="switch"'
];
const STATES: Array<{ name: string; remote: boolean }> = [
  { name: "off", remote: false },
  { name: "on", remote: true }
];

function translate(key: string): string {
  return key;
}

function renderCodex(remote: boolean): string {
  return renderToStaticMarkup(
    React.createElement(CodexRemoteModeField, {
      remote,
      onSave: async () => undefined,
      t: translate
    })
  );
}

function countOf(html: string, marker: string): number {
  return html.split(marker).length - 1;
}

for (const state of STATES) {
  test(`the Codex remote mode row shows the same fixed hint, switch ${state.name}`, () => {
    const html = renderCodex(state.remote);
    assert.equal(html.includes("Codex remote mode"), true);
    assert.equal(html.includes(FIXED_HINT_MARKUP), true);
  });
}

for (const marker of SHARED_MARKERS) {
  test(`the Codex remote mode row and the listening row share the switch markup: ${marker}`, () => {
    const listening = renderToStaticMarkup(
      React.createElement(ListeningDefaultField, {
        defaultOn: false,
        onSave: async () => undefined,
        t: translate
      })
    );
    assert.equal(countOf(listening, marker), 1);
    assert.equal(countOf(renderCodex(false), marker), 1);
  });
}

test("the Codex remote mode switch sits under the listening default in the panel", () => {
  const panel = fs.readFileSync("src/ui/workspace-settings-panel.tsx", "utf8");
  const listening = panel.indexOf("<ListeningDefaultField");
  const codex = panel.indexOf("<CodexRemoteModeField");
  assert.equal(listening >= 0, true);
  assert.equal(codex > listening, true);
});
