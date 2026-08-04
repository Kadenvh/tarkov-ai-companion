import { z } from "zod";

/**
 * Canonical entity ID across the whole product: tarkov.dev's 24-hex id
 * (matches BSG Mongo-style ids). Never key on names or legacy tarkovDataId.
 */
export const TarkovId = z.string().regex(/^[0-9a-f]{24}$/);
export type TarkovId = z.infer<typeof TarkovId>;

export const GameMode = z.enum(["regular", "pve"]);
export type GameMode = z.infer<typeof GameMode>;

/**
 * Session identity plane observed in EFT logs — a superset of {@link GameMode}.
 * `pvp-season` is the KORD BREACH Seasonal Character (EFT 1.1, `Session mode:
 * PvpSeason`; identifier matches json.tarkov.dev's seasonal gameMode).
 * `unknown` is any unrecognized mode string. Neither has a world-data snapshot
 * or a profile store: sessions on these planes are quarantined — observed and
 * counted, never ingested into a GameMode profile (NORTH-STAR seasonal-identity
 * decision, 2026-08-03).
 */
export const SessionMode = z.enum(["regular", "pve", "pvp-season", "unknown"]);
export type SessionMode = z.infer<typeof SessionMode>;

/** Narrow a {@link SessionMode} to a supported world-data plane. */
export function isGameMode(mode: SessionMode): mode is GameMode {
  return mode === "regular" || mode === "pve";
}
