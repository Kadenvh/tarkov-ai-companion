import { describe, expect, it } from "vitest";
import { shouldOpenRaidWorkspace } from "../src/lib/raidNavigation";

describe("raid workspace navigation", () => {
  it("opens for live raid start and end transitions", () => {
    expect(shouldOpenRaidWorkspace(null, "started")).toBe(true);
    expect(shouldOpenRaidWorkspace("ended", "started")).toBe(true);
    expect(shouldOpenRaidWorkspace("started", "ended")).toBe(true);
    expect(shouldOpenRaidWorkspace(null, "ended")).toBe(false);
    expect(shouldOpenRaidWorkspace("ended", "ended")).toBe(false);
    expect(shouldOpenRaidWorkspace("started", "started")).toBe(false);
  });
});
