import { z } from "zod";

/**
 * Canonical entity ID across the whole product: tarkov.dev's 24-hex id
 * (matches BSG Mongo-style ids). Never key on names or legacy tarkovDataId.
 */
export const TarkovId = z.string().regex(/^[0-9a-f]{24}$/);
export type TarkovId = z.infer<typeof TarkovId>;

export const GameMode = z.enum(["regular", "pve", "pvp-season"]);
export type GameMode = z.infer<typeof GameMode>;

/**
 * Session identity observed in EFT logs. `pvp-season` is the KORD BREACH
 * Seasonal Character and matches json.tarkov.dev's world-data slug. `unknown`
 * is the quarantined fail-closed value for future or unrecognized modes.
 */
export const SessionMode = z.enum(["regular", "pve", "pvp-season", "unknown"]);
export type SessionMode = z.infer<typeof SessionMode>;

/** Narrow a {@link SessionMode} to a supported world-data plane. */
export function isGameMode(mode: SessionMode): mode is GameMode {
  return mode !== "unknown";
}
