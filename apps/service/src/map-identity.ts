import type { LoadedWorld } from "@tac/data-core";

const LOG_MAP_ALIASES: Record<string, string> = {
  bigmap: "customs",
  factory4day: "factory",
  factory4night: "nightfactory",
  laboratory: "thelab",
  labyrinth: "thelabyrinth",
  rezervbase: "reserve",
  sandbox: "groundzero",
  sandboxhigh: "groundzero21",
  tarkovstreets: "streetsoftarkov",
};

function key(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Resolve EFT's log location aliases to the canonical tarkov.dev map id. */
export function resolveMapId(world: LoadedWorld, value: string | null): string | null {
  if (!value) return null;
  const input = key(value);
  const expected = LOG_MAP_ALIASES[input] ?? input;
  const ids = new Set<string>();
  for (const task of Object.values(world.graph.tasks)) {
    if (task.map) ids.add(task.map);
    for (const objective of task.objectives) {
      for (const map of objective.maps ?? []) ids.add(map);
    }
  }
  for (const id of ids) {
    if (key(id) === input || key(world.mapName(id)) === expected) return id;
  }
  return null;
}
