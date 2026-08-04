import { describe, expect, it } from "vitest";
import { resolveMapId } from "../src/map-identity.js";
import { testWorld } from "./helpers.js";

describe("map identity", () => {
  it.each([
    ["woods", "Woods"],
    ["bigmap", "Customs"],
    ["factory4_day", "Factory"],
    ["rezervbase", "Reserve"],
    ["tarkovstreets", "Streets of Tarkov"],
    ["sandbox", "Ground Zero"],
  ])("resolves log location %s to %s", (location, expectedName) => {
    const world = testWorld();
    const id = resolveMapId(world, location);
    expect(id).not.toBeNull();
    expect(world.mapName(id!)).toBe(expectedName);
  });

  it("returns null for an unknown location", () => {
    expect(resolveMapId(testWorld(), "not-a-real-map")).toBeNull();
  });
});
