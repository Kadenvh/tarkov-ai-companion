import { describe, expect, it } from "vitest";

import { parseControlRoute } from "../src/lib/control.js";

describe("desktop control routes", () => {
  it("accepts the narrow Stream Deck surface", () => {
    expect(parseControlRoute("GET", "/health")).toEqual({ kind: "health" });
    expect(parseControlRoute("GET", "/raid")).toEqual({ kind: "raid" });
    expect(parseControlRoute("POST", "/panel")).toEqual({ kind: "command", command: "panel" });
    expect(parseControlRoute("POST", "/review")).toEqual({ kind: "command", command: "review" });
    expect(parseControlRoute("POST", "/sync")).toEqual({ kind: "command", command: "sync" });
    expect(parseControlRoute("POST", "/quit")).toEqual({ kind: "command", command: "quit" });
    expect(parseControlRoute("POST", "/pulse/5")).toEqual({ kind: "pulse", score: 5 });
  });

  it("rejects unsafe methods, unknown commands, and invalid pulse values", () => {
    expect(parseControlRoute("GET", "/sync")).toBeNull();
    expect(parseControlRoute("GET", "/quit")).toBeNull();
    expect(parseControlRoute("POST", "/pulse/0")).toBeNull();
    expect(parseControlRoute("POST", "/pulse/6")).toBeNull();
  });
});
