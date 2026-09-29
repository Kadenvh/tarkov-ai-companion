import { describe, expect, it } from "vitest";
import { wikiTextSimilarity } from "../src/wiki/story-audit.js";
import { parseQuestInfobox } from "../src/wiki/infobox.js";

describe("ordinary task Wiki audit primitives", () => {
  it("matches equivalent objective wording while rejecting unrelated text", () => {
    expect(wikiTextSimilarity("Eliminate 5 Scavs on Customs", "Eliminate 10 Scavs on Customs")).toBeGreaterThan(0.6);
    expect(wikiTextSimilarity("Locate the AGS grenade launcher", "Hand over a Salewa")).toBeLessThan(0.6);
  });

  it("parses prerequisite, unlock, trader, and Kappa evidence", () => {
    const box = parseQuestInfobox(`{{Infobox quest\n|given by = [[Prapor]]\n|previous = [[Shooting Cans]]\n|leads to = [[Debut]]\n|reqkappa = Yes\n}}`);
    expect(box).toMatchObject({ givenBy: "Prapor", previous: ["Shooting Cans"], leadsTo: ["Debut"], kappaRequired: true });
  });
});
