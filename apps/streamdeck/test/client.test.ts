import { describe, expect, it } from "vitest";

import { raidStatusTitle } from "../src/client.js";

describe("raid status key title", () => {
  it("distinguishes offline-neutral menu and active raid states", () => {
    expect(raidStatusTitle({ active: false, samples: [] })).toBe("MENU\nREADY");
    expect(raidStatusTitle({ active: true, samples: [] })).toBe("IN RAID\nNO PULSE");
  });

  it("shows the latest pulse and sample count", () => {
    expect(raidStatusTitle({
      active: true,
      samples: [
        { score: 2, elapsedSec: 60 },
        { score: 4, elapsedSec: 300 },
      ],
    })).toBe("IN RAID\n4/5 · 2");
  });
});
