export interface RaidOverlayOptions {
  layout: "sidebar" | "lower-third";
  showObjectives: boolean;
  showRunthrough: boolean;
  showIdle: boolean;
}

export function readRaidOverlayOptions(search: string): RaidOverlayOptions {
  const query = new URLSearchParams(search);
  return {
    layout: query.get("layout") === "lower-third" ? "lower-third" : "sidebar",
    showObjectives: query.get("objectives") !== "0",
    showRunthrough: query.get("runthrough") !== "0",
    showIdle: query.get("idle") === "show",
  };
}
