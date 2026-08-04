import { describe, expect, it } from "vitest";
import { readRaidOverlayOptions } from "../src/lib/overlay";

describe("raid overlay options", () => {
  it("uses private-safe broadcast defaults and accepts narrow display options", () => {
    expect(readRaidOverlayOptions("")).toEqual({
      layout: "sidebar",
      showObjectives: true,
      showRunthrough: true,
      showIdle: false,
    });
    expect(readRaidOverlayOptions("?layout=lower-third&objectives=0&runthrough=0&idle=show")).toEqual({
      layout: "lower-third",
      showObjectives: false,
      showRunthrough: false,
      showIdle: true,
    });
  });
});
