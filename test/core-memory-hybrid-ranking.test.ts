import assert from "node:assert/strict";
import test from "node:test";
import {
  rankHybridMemoryHits,
  semanticRecallHits
} from "../src/core/memory/hybrid-ranking.js";
import type {
  MemoryLexicalSearchHit,
  MemoryRecordKind,
  MemorySearchChannels,
  MemorySearchHit,
  MemoryVectorRecord
} from "../src/core/memory/types.js";
import { FakeRerankingProvider } from "./memory-test-helpers.js";
import { summaryProvenanceFixture } from "./memory-provenance-fixtures.js";

/** The section title each record kind carries; the passages are the only ones with a section. */
const SECTION_TITLE: Record<MemoryRecordKind, string | undefined> = {
  identity: undefined,
  summary: undefined,
  section: undefined,
  passage: "Result"
};

/** The title line of a reranking document, such as "Title: target title". */
function titleLineOf(document: string): string {
  return document.split("\n")[0] as string;
}

test("hybrid ranking never admits a lexical-only weak candidate", async () => {
  const reranker = new FakeRerankingProvider(() => [0.01]);
  const channels: MemorySearchChannels = {
    identities: [],
    passages: [],
    lexical: [lexicalHit("incidental", "title", 8, 0.1)]
  };

  const ranked = await rankHybridMemoryHits("brutalism", channels, reranker);

  assert.deepEqual(ranked, []);
});

test("hybrid ranking uses title evidence only after semantic eligibility", async () => {
  const scores: Record<string, number> = {
    "Title: incidental title": 0.82,
    "Title: target title": 0.8
  };
  const reranker = new FakeRerankingProvider((_query, documents) =>
    documents.map((document) => scores[titleLineOf(document)] as number)
  );
  const channels: MemorySearchChannels = {
    identities: [
      vectorHit("incidental", "identity", 0.9),
      vectorHit("target", "identity", 0.89)
    ],
    passages: [
      vectorHit("incidental", "passage", 0.89),
      vectorHit("target", "passage", 0.88)
    ],
    lexical: [lexicalHit("target", "title", 9, 0.89)]
  };

  const ranked = await rankHybridMemoryHits("brutalism", channels, reranker);
  const results = semanticRecallHits(ranked);

  assert.equal(results[0]?.threadId, "target");
  assert.ok(results.every((result) => result.score >= 0.5));
  assert.ok(
    results.every(
      (result, index) =>
        index === 0 || result.score <= results[index - 1]!.score
    )
  );
});

test("semantic recall hits carry the provenance of the matched record", async () => {
  const scores: Record<string, number> = {
    "Title: target title": 0.8,
    "Title: incidental title": 0.82
  };
  const reranker = new FakeRerankingProvider((_query, documents) =>
    documents.map((document) => scores[titleLineOf(document)] as number)
  );
  const channels: MemorySearchChannels = {
    identities: [
      vectorHit("incidental", "identity", 0.9),
      vectorHit("target", "identity", 0.89)
    ],
    passages: [
      vectorHit("incidental", "passage", 0.89),
      vectorHit("target", "passage", 0.88)
    ],
    lexical: [lexicalHit("target", "title", 9, 0.89)]
  };

  const ranked = await rankHybridMemoryHits("brutalism", channels, reranker);
  const [hit] = semanticRecallHits(ranked);

  assert.equal(hit?.threadId, "target");
  assert.equal(hit?.sourceType, "summary");
  assert.equal(hit?.sourcePath, ".marc/threads/target/SUMMARY.md");
  assert.equal(hit?.authority, "decision");
});

function vectorHit(
  threadId: string,
  kind: MemoryRecordKind,
  score: number
): MemorySearchHit {
  return { record: record(threadId, kind), score };
}

function lexicalHit(
  threadId: string,
  field: MemoryLexicalSearchHit["field"],
  score: number,
  vectorScore: number
): MemoryLexicalSearchHit {
  return {
    field,
    record: record(threadId, "identity"),
    score,
    vectorScore
  };
}

function record(threadId: string, kind: MemoryRecordKind): MemoryVectorRecord {
  const text = `${threadId} ${kind}`;
  return {
    recordId: `${threadId}:${kind}`,
    threadId,
    title: `${threadId} title`,
    summaryPath: `/tmp/${threadId}/SUMMARY.md`,
    relativeSummaryPath: `threads/${threadId}/SUMMARY.md`,
    reference: `marc://$${threadId}`,
    kind,
    sectionTitle: SECTION_TITLE[kind],
    text,
    embeddingText: text,
    ...summaryProvenanceFixture(threadId, text)
  };
}
