import type { PlannedRaid } from "../api/types";
import { resolveMap } from "./maps";

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number): string => String(value).padStart(2, "0");
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
}

export function findRaidObjectives(
  raids: PlannedRaid[] | undefined,
  mapKey: string | undefined,
): PlannedRaid | null {
  if (!raids || !mapKey) return null;
  const target = resolveMap(mapKey)?.id;
  return (
    raids.find((raid) => raid.map === mapKey || (target && resolveMap(raid.map)?.id === target)) ??
    null
  );
}
