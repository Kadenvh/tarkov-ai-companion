import { describe, expect, it } from "vitest";
import {
  BRIEFING_WORD_CAP,
  truncateAtSentence,
  wordCount,
} from "../src/briefing.js";

describe("word-cap helpers", () => {
  it("wordCount counts whitespace-separated words", () => {
    expect(wordCount("  one two   three ")).toBe(3);
    expect(wordCount("")).toBe(0);
  });

  it("truncateAtSentence cuts at a sentence boundary under the cap", () => {
    const text = "First sentence has five words. Second sentence also has five words. Third one.";
    const out = truncateAtSentence(text, 11);
    expect(out).toBe("First sentence has five words. Second sentence also has five words.");
  });

  it("truncateAtSentence hard-cuts a single giant sentence", () => {
    const text = Array.from({ length: 300 }, (_, i) => `w${i}`).join(" ");
    const out = truncateAtSentence(text, 10);
    expect(wordCount(out)).toBe(10);
  });
});
