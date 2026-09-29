import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostname, networkInterfaces } from "node:os";
import { z } from "zod";
import { SessionMode } from "@tac/shared";
import { dataLocalDir } from "@tac/data-core";

/**
 * Service configuration (M8.3) — `data/local/config.json`, created with
 * defaults on first boot. Every path/port is overridable via env:
 *   TAC_DATA_DIR    data/local root (config.json, profiles/, backups/)
 *   TAC_PORT        service port (default 3141, CONTRACTS §2)
 *   TAC_AGENT_URL   full agent base URL (wins over TAC_AGENT_PORT)
 *   TAC_AGENT_PORT  agent port (default 3142)
 *   TAC_NO_WATCH=1  disable log/screenshot watchers
 *   TAC_EFT_PATH    game install override (consumed by @tac/data-core /
 *                   @tac/state-engine discovery; config.eftPath seeds it)
 */

export const ProfileEntry = z.object({
  /** `<accountLabel>-<plane>` (CONTRACTS §2), e.g. `main-regular`, `main-pvp-season` */
  key: z.string().regex(/^[\w.-]+$/),
  label: z.string(),
  /** isolated world/progression plane; unknown future modes are never configured */
  gameMode: SessionMode,
});
export type ProfileEntry = z.infer<typeof ProfileEntry>;

export const ServiceConfig = z.object({
  profiles: z.array(ProfileEntry).min(1),
  activeProfile: z.string(),
  /** Legacy single-mode token; retained so existing installs migrate without losing it. */
  tarkovTrackerToken: z.string().optional(),
  /** TarkovTracker tokens are scoped to one progression plane by their prefix. */
  tarkovTrackerTokens: z
    .object({
      regular: z.string().optional(),
      pve: z.string().optional(),
      "pvp-season": z.string().optional(),
    })
    .optional(),
  /**
   * Minutes between scheduled TarkovTracker read syncs (SPEC-8, read-mostly
   * mirror). Default ~10 when absent; `0` disables the scheduled feed (an
   * on-demand sync via the route still works).
   */
  tarkovTrackerSyncMinutes: z.number().min(0).optional(),
  eftPath: z.string().optional(),
  agentUrl: z.string().optional(),
  /**
   * Override for the EFT **Logs** directory. In the two-PC pull model the
   * Companion runs on the streaming PC and points this at the gaming PC's
   * Tailscale/SMB-shared Logs (e.g. `\\hero\c\Users\...\Escape from Tarkov\Logs`
   * or a mapped drive). Combined with the continuous watcher OFF (TAC_NO_WATCH),
   * logs are ingested only on-demand via `POST /api/sync`. `TAC_LOGS_DIR` wins.
   */
  logsDir: z.string().optional(),
  /**
   * Two-PC / LAN exposure (opt-in). OFF by default → the service binds loopback
   * only and rejects any non-local Host header (DNS-rebinding guard). When
   * `enabled`, it binds the LAN (0.0.0.0) and the Host allowlist is widened to
   * this machine's own LAN IPv4s + hostname + `allowHosts`, so a second PC (e.g.
   * a streaming PC) can reach the HUD. Trusted-home-LAN model: no auth, never
   * exposed beyond the LAN. `TAC_BIND_LAN=1` / `TAC_ALLOW_HOSTS=a,b` override.
   */
  lan: z
    .object({
      enabled: z.boolean().default(false),
      allowHosts: z.array(z.string()).default([]),
    })
    .optional(),
  telemetry: z
    .object({
      tlsKey: z.string().min(1),
      tlsCert: z.string().min(1),
      tlsCa: z.string().min(1),
      heroFingerprint: z.string().min(1),
      port: z.number().int().min(1).max(65535).default(7443),
      bind: z.string().min(1),
    })
    .optional(),
});
export type ServiceConfig = z.infer<typeof ServiceConfig>;

export interface NetworkConfig {
  /** address passed to app.listen — loopback by default, 0.0.0.0 when LAN-exposed */
  bindHost: string;
  lanEnabled: boolean;
  /** lowercased Host-header values allowed past the rebinding guard (port stripped) */
  allowedHosts: Set<string>;
}

/** Always-allowed local Host header values (empty = no Host header sent). */
export const LOCAL_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "[::1]", ""];

export const DEFAULT_PORT = 3141;
export const DEFAULT_AGENT_PORT = 3142;

export interface TelemetryConfig {
  tlsKey: string;
  tlsCert: string;
  tlsCa: string;
  heroFingerprint: string;
  port: number;
  bind: string;
}

export function defaultConfig(): ServiceConfig {
  return {
    profiles: [{ key: "main-regular", label: "Main (PvP)", gameMode: "regular" }],
    activeProfile: "main-regular",
  };
}

/** data/local root — TAC_DATA_DIR override for tests and relocated installs. */
export function defaultDataDir(): string {
  return dataLocalDir();
}

export function configPath(dataDir: string = defaultDataDir()): string {
  return join(dataDir, "config.json");
}

/**
 * Load `config.json` under `dataDir`, creating it with defaults on first boot.
 * An `activeProfile` that names no profile entry falls back to the first
 * profile (and is persisted back) rather than crashing the boot.
 */
export function loadConfig(dataDir: string = defaultDataDir()): ServiceConfig {
  const file = configPath(dataDir);
  if (!existsSync(file)) {
    const config = defaultConfig();
    saveConfig(config, dataDir);
    return config;
  }
  const config = ServiceConfig.parse(JSON.parse(readFileSync(file, "utf8")));
  if (!config.profiles.some((p) => p.key === config.activeProfile)) {
    config.activeProfile = config.profiles[0]!.key;
    saveConfig(config, dataDir);
  }
  return config;
}

export function saveConfig(config: ServiceConfig, dataDir: string = defaultDataDir()): void {
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(configPath(dataDir), JSON.stringify(ServiceConfig.parse(config), null, 2) + "\n");
}

export function servicePort(): number {
  const raw = Number(process.env["TAC_PORT"]);
  return Number.isInteger(raw) && raw > 0 ? raw : DEFAULT_PORT;
}

export function resolveTelemetryConfig(config?: ServiceConfig): TelemetryConfig | null {
  const values = {
    tlsKey: process.env["TAC_TELEMETRY_TLS_KEY"] ?? config?.telemetry?.tlsKey,
    tlsCert: process.env["TAC_TELEMETRY_TLS_CERT"] ?? config?.telemetry?.tlsCert,
    tlsCa: process.env["TAC_TELEMETRY_TLS_CA"] ?? config?.telemetry?.tlsCa,
    heroFingerprint: process.env["TAC_TELEMETRY_HERO_FINGERPRINT"] ?? config?.telemetry?.heroFingerprint,
  };
  const present = Object.values(values).filter(Boolean).length;
  if (present === 0) return null;
  if (present !== 4) throw new Error("telemetry mTLS configuration is incomplete; key, cert, CA, and HERO fingerprint are all required");
  const envPort = Number(process.env["TAC_TELEMETRY_PORT"]);
  return {
    tlsKey: values.tlsKey!,
    tlsCert: values.tlsCert!,
    tlsCa: values.tlsCa!,
    heroFingerprint: values.heroFingerprint!,
    port: Number.isInteger(envPort) && envPort > 0 && envPort <= 65535 ? envPort : (config?.telemetry?.port ?? 7443),
    bind: process.env["TAC_TELEMETRY_BIND"] ?? config?.telemetry?.bind ?? "0.0.0.0",
  };
}

/** Agent base URL: TAC_AGENT_URL > config.agentUrl > localhost:TAC_AGENT_PORT. */
export function resolveAgentUrl(config?: ServiceConfig): string {
  const env = process.env["TAC_AGENT_URL"];
  if (env) return env.replace(/\/+$/, "");
  if (config?.agentUrl) return config.agentUrl.replace(/\/+$/, "");
  const port = Number(process.env["TAC_AGENT_PORT"]);
  return `http://localhost:${Number.isInteger(port) && port > 0 ? port : DEFAULT_AGENT_PORT}`;
}

export function watchDisabled(): boolean {
  return process.env["TAC_NO_WATCH"] === "1";
}

/** EFT Logs dir override: TAC_LOGS_DIR > config.logsDir > undefined (auto-detect). */
export function resolveLogsDir(config?: ServiceConfig): string | undefined {
  return process.env["TAC_LOGS_DIR"] || config?.logsDir || undefined;
}

/** This machine's non-internal IPv4 addresses (the ones a second PC would use). */
function lanIPv4s(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const ni of list ?? []) {
      if (ni.family === "IPv4" && !ni.internal) out.push(ni.address);
    }
  }
  return out;
}

/**
 * Resolve bind host + Host-header allowlist. LAN exposure is opt-in via
 * `config.lan.enabled` or `TAC_BIND_LAN=1`; extra hosts via `config.lan.allowHosts`
 * or `TAC_ALLOW_HOSTS` (comma-separated). Loopback-only + local-only otherwise,
 * preserving the original DNS-rebinding guard exactly.
 */
export function resolveNetwork(config?: ServiceConfig): NetworkConfig {
  const lanEnabled = process.env["TAC_BIND_LAN"] === "1" || config?.lan?.enabled === true;
  const allowedHosts = new Set<string>(LOCAL_HOSTS);
  if (lanEnabled) {
    for (const ip of lanIPv4s()) allowedHosts.add(ip.toLowerCase());
    allowedHosts.add(hostname().toLowerCase());
    const extras = [
      ...(config?.lan?.allowHosts ?? []),
      ...String(process.env["TAC_ALLOW_HOSTS"] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ];
    for (const h of extras) allowedHosts.add(h.toLowerCase());
  }
  return { bindHost: lanEnabled ? "0.0.0.0" : "127.0.0.1", lanEnabled, allowedHosts };
}
