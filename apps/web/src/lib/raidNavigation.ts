export type RaidViewState = "started" | "ended" | null;

export function shouldOpenRaidWorkspace(previous: RaidViewState, current: RaidViewState): boolean {
  if (previous !== "started" && current === "started") return true;
  return previous === "started" && current === "ended";
}
