import { EventEmitter } from "node:events";
import type { SessionMode } from "@tac/shared";

/**
 * Shared event vocabulary — CONTRACTS §3. These payloads are also the WS wire
 * format (`apps/service` §5.3), so shapes here are binding.
 */

export type RaidOutcome = "survived" | "died" | "unknown";

export interface EngineEventMap {
  /** queue entered (push `userMatchCreated` carries no sid yet — null until confirm) */
  "raid.created": { sid: string | null; ts: string };
  /** mode is the raid's session plane — always equal to the emitting profile's own plane */
  "raid.confirmed": { sid: string; map: string; mode: SessionMode; ts: string };
  "raid.started": { sid: string | null; map: string | null; mode: SessionMode; ts: string };
  "raid.ended": {
    sid: string | null;
    map: string | null;
    mode: SessionMode;
    ts: string;
    durationSec: number | null;
    outcome: RaidOutcome;
  };
  /** log message types 10/11/12 */
  "quest.changed": { taskId: string; status: "started" | "completed" | "failed"; ts: string };
  /** itemName is the sold item's 24-hex item id (logs carry ids, not names) */
  "flea.sale": { itemName: string; amount: number; ts: string };
  "position": { map: string | null; x: number; y: number; z: number; filename: string; ts: string };
  "profile.detected": { profileId: string; mode: SessionMode; ts: string };
  /**
   * Activity observed on a quarantined session plane (KORD BREACH seasonal, or
   * an unrecognized mode) — counted for visibility, never ingested into this
   * profile. `kind` names what was suppressed.
   */
  "session.quarantined": {
    mode: SessionMode;
    kind: "session" | "profile" | "quest" | "raid" | "flea";
    ts: string;
  };
  /** log-folder version differs from the active data snapshot */
  "patch.detected": { version: string; ts: string };
  /** any store mutation — UI refresh signal */
  "state.changed": { reason: string; ts: string };
}

export type EngineEventName = keyof EngineEventMap;

/** Minimal typed wrapper over node's EventEmitter for the CONTRACTS §3 vocabulary. */
export class EngineEmitter {
  private readonly emitter = new EventEmitter();

  constructor(
    private readonly onEmit?: <K extends EngineEventName>(
      event: K,
      payload: EngineEventMap[K],
    ) => void,
  ) {
    this.emitter.setMaxListeners(50);
  }

  on<K extends EngineEventName>(event: K, listener: (payload: EngineEventMap[K]) => void): this {
    this.emitter.on(event, listener);
    return this;
  }

  once<K extends EngineEventName>(event: K, listener: (payload: EngineEventMap[K]) => void): this {
    this.emitter.once(event, listener);
    return this;
  }

  off<K extends EngineEventName>(event: K, listener: (payload: EngineEventMap[K]) => void): this {
    this.emitter.off(event, listener);
    return this;
  }

  emit<K extends EngineEventName>(event: K, payload: EngineEventMap[K]): boolean {
    this.onEmit?.(event, payload);
    return this.emitter.emit(event, payload);
  }
}
