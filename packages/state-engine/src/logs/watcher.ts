import type { SessionMode } from "@tac/shared";
import type { ProfileStore } from "../store.js";
import { findLogsDir, detectInstallDir, listSessionFolders, sessionStreams, type SessionFolder } from "./discover.js";
import { LogEntryParser, parseEntry, type ParsedEvent } from "./parse.js";
import { RaidAssembler, type RaidSignal } from "./raids.js";
import { PollingTail } from "./tail.js";

/**
 * @tier T1 — live log watcher (SPEC M2.2 + M8.1 patch detection).
 *
 * Discovers the newest session folder under `<install>\Logs`, tails the
 * `application`, `output`, and `push-notifications` streams (>= 1 s polling,
 * byte-offset resume via the store's `lastLogCursor` meta), parses events, and feeds the
 * ProfileStore + its CONTRACTS §3 emitter. Detects a NEW session folder
 * appearing mid-run (game restart) and emits `patch.detected` when the
 * folder's version suffix differs from the active data snapshot.
 */

export interface LogWatcherOptions {
  store: ProfileStore;
  /** Logs root; default = registry/known-path install detection */
  logsDir?: string;
  /** version of the active data snapshot (compare vs log-folder version); null disables patch detection */
  snapshotVersion?: string | null;
  intervalMs?: number;
  /** restore byte offsets from the store's persisted cursor (default true) */
  resume?: boolean;
}

interface StreamState {
  tail: PollingTail;
  parser: LogEntryParser;
}

interface LogCursor {
  session: string;
  offsets: Record<string, number>;
  /** session mode at the persisted offsets — survives a mid-session restart so
   * a quarantined (seasonal/unknown) window is never resumed as `regular` */
  mode?: SessionMode;
}

/** What one pump cycle applied — returned by {@link LogWatcher.pumpOnce} for on-demand sync reporting. */
export interface PumpSummary {
  session: string | null;
  parsedEvents: number;
  quests: number;
  fleaSales: number;
  raidsEnded: number;
  /** events observed on a quarantined session plane and suppressed (KORD seasonal / unknown mode) */
  quarantined: number;
}

export class LogWatcher {
  private readonly store: ProfileStore;
  /** this profile's session plane — the ONLY plane it ingests (CONTRACTS §1.1) */
  private readonly plane: SessionMode;
  private readonly logsDir: string | null;
  private readonly snapshotVersion: string | null;
  private readonly intervalMs: number;
  private readonly resume: boolean;

  private session: SessionFolder | null = null;
  private streams = new Map<string, StreamState>();
  private assembler: RaidAssembler | null = null;
  private timer: NodeJS.Timeout | null = null;
  private patchEmittedFor: string | null = null;
  /** per-pump counters, reset at the top of each pumpOnce (drives PumpSummary). */
  private pump = { quests: 0, fleaSales: 0, raidsEnded: 0, quarantined: 0 };

  /** last map seen loading (`scene preset path`) — pairs screenshots with a map */
  currentMap: string | null = null;

  constructor(opts: LogWatcherOptions) {
    this.store = opts.store;
    this.plane = opts.store.sessionPlane;
    this.logsDir = opts.logsDir ?? (() => {
      const install = detectInstallDir();
      return install ? findLogsDir(install) : null;
    })();
    this.snapshotVersion = opts.snapshotVersion ?? null;
    this.intervalMs = Math.max(1000, opts.intervalMs ?? 1000);
    this.resume = opts.resume ?? true;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.pumpOnce(), this.intervalMs);
    this.timer.unref();
    this.pumpOnce();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * One discovery + tail-poll cycle. Public so tests replay without timers AND
   * so the on-demand pull-sync (Companion-on-Zoe, no continuous watcher) can
   * drive a single cycle from `POST /api/sync`. Returns a summary of what it
   * applied. No-op summary when no logs dir / no session exists yet.
   */
  pumpOnce(): PumpSummary {
    this.pump = { quests: 0, fleaSales: 0, raidsEnded: 0, quarantined: 0 };
    if (!this.logsDir) return { session: null, parsedEvents: 0, quests: 0, fleaSales: 0, raidsEnded: 0, quarantined: 0 };
    const folders = listSessionFolders(this.logsDir);
    const newest = folders.at(-1);
    if (!newest) return { session: null, parsedEvents: 0, quests: 0, fleaSales: 0, raidsEnded: 0, quarantined: 0 };

    if (this.session?.name !== newest.name) this.attachSession(newest);
    this.checkPatch(newest);
    this.refreshRotation();

    const events: ParsedEvent[] = [];
    for (const { tail, parser } of this.streams.values()) {
      const chunk = tail.poll();
      if (chunk === null || chunk.length === 0) continue;
      for (const entry of parser.push(chunk)) {
        const ev = parseEntry(entry);
        if (ev) events.push(ev);
      }
    }
    events.sort((a, b) => a.ts.localeCompare(b.ts));
    for (const ev of events) this.handle(ev);
    this.persistCursor();
    return {
      session: this.session?.name ?? null,
      parsedEvents: events.length,
      quests: this.pump.quests,
      fleaSales: this.pump.fleaSales,
      raidsEnded: this.pump.raidsEnded,
      quarantined: this.pump.quarantined,
    };
  }

  private attachSession(next: SessionFolder): void {
    // close out a raid left open by the previous session (game restart mid-raid)
    if (this.assembler) {
      for (const signal of this.assembler.flush()) this.applyRaidSignal(signal);
    }
    this.session = next;
    this.streams = new Map();
    this.assembler = new RaidAssembler(this.plane);
    this.currentMap = null;

    const cursor = this.resume ? this.store.getLogCursor<LogCursor>() : null;
    const lifecycle = this.store.latestRaidLifecycle();
    if (lifecycle?.event === "raid.started") {
      this.assembler.restoreStarted(lifecycle.payload);
      if (lifecycle.payload.ts < next.startedAt) {
        for (const signal of this.assembler.flush(next.startedAt)) this.applyRaidSignal(signal);
      }
    }
    // Resuming the same session mid-stream: the `Session mode:` line sits before
    // the saved offsets, so restore the persisted mode — a quarantined window
    // must not silently resume as `regular`.
    if (cursor?.session === next.name && cursor.mode) this.assembler.mode = cursor.mode;
    const resumeOffsets = cursor?.session === next.name ? cursor.offsets : {};
    const found = sessionStreams(next.dir);
    for (const file of [
      ...found.application.slice(-1),
      ...found.output.slice(-1),
      ...found.pushNotifications.slice(-1),
    ]) {
      this.streams.set(file, {
        tail: new PollingTail(file, { fromOffset: resumeOffsets[file] ?? 0 }),
        parser: new LogEntryParser(),
      });
    }
  }

  /** A new rotation counter (`_001`) supersedes the tailed file mid-session. */
  private refreshRotation(): void {
    if (!this.session) return;
    const found = sessionStreams(this.session.dir);
    for (const latest of [
      ...found.application.slice(-1),
      ...found.output.slice(-1),
      ...found.pushNotifications.slice(-1),
    ]) {
      if (!this.streams.has(latest)) {
        this.streams.set(latest, { tail: new PollingTail(latest), parser: new LogEntryParser() });
      }
    }
  }

  private checkPatch(newest: SessionFolder): void {
    if (!this.snapshotVersion || !newest.version) return;
    if (newest.version === this.snapshotVersion) return;
    if (this.patchEmittedFor === newest.version) return;
    this.patchEmittedFor = newest.version;
    this.store.events.emit("patch.detected", { version: newest.version, ts: new Date().toISOString() });
  }

  /** current log session mode — anything ≠ this profile's plane suppresses all state writes */
  private get sessionMode(): SessionMode {
    return this.assembler?.mode ?? this.plane;
  }

  private quarantine(kind: "session" | "profile" | "quest" | "raid" | "flea", ts: string): void {
    this.pump.quarantined++;
    this.store.events.emit("session.quarantined", { mode: this.sessionMode, kind, ts });
  }

  private handle(ev: ParsedEvent): void {
    const assembler = this.assembler;
    switch (ev.kind) {
      case "sessionMode": {
        const previous = assembler?.mode;
        if (assembler) assembler.mode = ev.mode;
        if (ev.mode !== this.plane && previous !== ev.mode) this.quarantine("session", ev.ts);
        return;
      }
      case "profile":
        if (this.sessionMode === this.plane) {
          if (!this.store.profileId) this.store.setMeta("profileId", ev.profileId, "profile");
        } else {
          this.quarantine("profile", ev.ts);
        }
        this.store.events.emit("profile.detected", {
          profileId: ev.profileId,
          mode: this.sessionMode,
          ts: ev.ts,
        });
        this.forwardToAssembler(ev);
        return;
      case "mapLoading":
        this.currentMap = ev.rawLocation;
        return;
      case "quest":
        if (this.sessionMode !== this.plane) return this.quarantine("quest", ev.ts);
        this.store.applyQuestEvent({ taskId: ev.taskId, status: ev.status, ts: ev.ts }, "live");
        this.pump.quests++;
        return;
      case "fleaSale":
        if (this.sessionMode !== this.plane) return this.quarantine("flea", ev.ts);
        this.store.recordFleaSale({ itemId: ev.itemId, amount: ev.amount, ts: ev.ts });
        this.pump.fleaSales++;
        return;
      default:
        this.forwardToAssembler(ev);
    }
  }

  private forwardToAssembler(ev: ParsedEvent): void {
    if (!this.assembler) return;
    for (const signal of this.assembler.next(ev)) this.applyRaidSignal(signal);
  }

  private applyRaidSignal(signal: RaidSignal): void {
    const { draft, ts } = signal;
    const mode = draft.mode;
    if (mode !== this.plane) {
      // raid on another plane: never journaled here, never emitted as raid.*
      this.quarantine("raid", ts);
      return;
    }
    switch (signal.type) {
      case "created":
        this.store.events.emit("raid.created", { sid: draft.sid, ts });
        return;
      case "confirmed":
        this.store.events.emit("raid.confirmed", { sid: draft.sid ?? "", map: draft.map ?? "", mode, ts });
        return;
      case "started":
        this.store.events.emit("raid.started", { sid: draft.sid, map: draft.map, mode, ts });
        return;
      case "ended":
        this.store.recordRaid(draft, "live", this.session?.version ?? null);
        this.pump.raidsEnded++;
        this.store.events.emit("raid.ended", {
          sid: draft.sid,
          map: draft.map,
          mode,
          ts,
          durationSec: draft.durationSec,
          outcome: draft.outcome,
        });
        return;
    }
  }

  private persistCursor(): void {
    if (!this.session) return;
    const offsets: Record<string, number> = {};
    for (const [file, { tail }] of this.streams) offsets[file] = tail.offset;
    this.store.setLogCursor({ session: this.session.name, offsets, mode: this.sessionMode } satisfies LogCursor);
  }
}
