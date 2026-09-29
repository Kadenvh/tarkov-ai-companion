import { z } from "zod";
import type { ProfileStore } from "@tac/state-engine";

export const StoryProgressBody = z.object({
  stages: z.record(z.string(), z.boolean()).optional(),
  decisions: z.record(z.string(), z.string()).optional(),
  reset: z.boolean().optional(),
});

export interface StoryProgress {
  stages: Record<string, boolean>;
  decisions: Record<string, string>;
}

export function storyProgressOf(store: ProfileStore): StoryProgress {
  const raw = store.getMeta("storyProgress");
  if (!raw) return { stages: {}, decisions: {} };
  try {
    const parsed = JSON.parse(raw) as Partial<StoryProgress>;
    return { stages: parsed.stages ?? {}, decisions: parsed.decisions ?? {} };
  } catch {
    return { stages: {}, decisions: {} };
  }
}
