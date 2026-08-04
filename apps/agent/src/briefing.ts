/**
 * Shared prose limits for grounded Coach narration. Evidence assembly lives in
 * coach.ts; this module deliberately contains no service or model behavior.
 * @tier T0
 */

export const BRIEFING_WORD_CAP = 200;

export function wordCount(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length;
}

/** Cut at sentence boundaries so the truncated briefing still reads whole. */
export function truncateAtSentence(text: string, cap: number = BRIEFING_WORD_CAP): string {
  if (wordCount(text) <= cap) return text;
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [text];
  let out = "";
  for (const sentence of sentences) {
    const candidate = out + sentence;
    if (wordCount(candidate) > cap) break;
    out = candidate;
  }
  if (!out) {
    // single giant sentence — fall back to a hard word cut
    out = text.trim().split(/\s+/).slice(0, cap).join(" ");
  }
  return out.trim();
}
