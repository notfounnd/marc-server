import assert from "node:assert/strict";
import test from "node:test";
import { redactedPreview } from "../src/daemon/codex-approval-text.js";
import { PERMISSION_SUMMARY_CHARS } from "../src/core/supervision-permissions.js";

test("a bearer or basic credential is redacted and the word that names it is kept", () => {
  assert.equal(redactedPreview("curl Bearer abc123"), "curl Bearer [redacted]");
  assert.equal(
    redactedPreview("Authorization: Basic dXNlcjpwYXNz"),
    "Authorization: [redacted] [redacted]"
  );
});

test("the value of a sensitive key is redacted in flags, pairs, and JSON, and the key stays", () => {
  assert.equal(
    redactedPreview("git push --token ghp_123"),
    "git push --token [redacted]"
  );
  assert.equal(
    redactedPreview("tool --password=s3cret"),
    "tool --password=[redacted]"
  );
  assert.equal(redactedPreview("PASSWORD: hunter2"), "PASSWORD: [redacted]");
  assert.equal(
    redactedPreview({ api_key: "sk-1", note: "keep" }),
    '{"api_key":"[redacted]","note":"keep"}'
  );
});

test("the preview is cut to the panel's limit after redaction, so no secret survives the cut", () => {
  const preview = redactedPreview(`${"a".repeat(190)} token=abc123 tail`);
  assert.equal(preview?.length, PERMISSION_SUMMARY_CHARS);
  assert.equal(preview?.includes("abc123"), false);
});

test("a value without text has no preview", () => {
  assert.equal(redactedPreview(undefined), undefined);
  assert.equal(redactedPreview(42), undefined);
});
