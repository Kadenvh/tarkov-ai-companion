import { createHash } from "node:crypto";
import { cpus, freemem, hostname, totalmem, uptime } from "node:os";
import { TelemetryBatch, type TelemetryRecord } from "@tac/shared";
import type { TelemetryExperimentStore } from "@tac/state-engine";

const MIB = 1024 * 1024;
const QPC_FREQUENCY = 1_000_000_000;

function bootId(): string {
  const bootMinute = Math.round((Date.now() - uptime() * 1000) / 60_000);
  const bytes = createHash("sha256").update(`${hostname()}:${bootMinute}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

interface CpuTicks { idle: number; total: number }
function cpuTicks(): CpuTicks {
  return cpus().reduce((sum, cpu) => {
    const values = Object.values(cpu.times);
    return { idle: sum.idle + cpu.times.idle, total: sum.total + values.reduce((a, b) => a + b, 0) };
  }, { idle: 0, total: 0 });
}

export class ZoeObserver {
  private readonly boot = bootId();
  private sequence: number;
  private previousCpu = cpuTicks();
  private previousProcessCpu = process.cpuUsage();
  private previousQpc = process.hrtime.bigint();
  private timer: ReturnType<typeof setInterval> | null = null;
  lastError: string | null = null;

  constructor(private readonly store: TelemetryExperimentStore, readonly intervalMs = 1000) {
    this.sequence = store.nextSequence("zoe", this.boot);
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      try { this.sample(); this.lastError = null; }
      catch (error) { this.lastError = error instanceof Error ? error.message : String(error); }
    }, this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  get running(): boolean { return this.timer !== null; }

  sample(): void {
    const nowQpc = process.hrtime.bigint();
    const elapsedMicros = Number(nowQpc - this.previousQpc) / 1000;
    const currentCpu = cpuTicks();
    const idleDelta = currentCpu.idle - this.previousCpu.idle;
    const totalDelta = currentCpu.total - this.previousCpu.total;
    const processDelta = process.cpuUsage(this.previousProcessCpu);
    this.previousCpu = currentCpu;
    this.previousProcessCpu = process.cpuUsage();
    const startQpc = this.previousQpc;
    this.previousQpc = nowQpc;
    const utcNs = (BigInt(Date.now()) * 1_000_000n).toString();
    const systemCpuPct = totalDelta > 0 ? 100 * (1 - idleDelta / totalDelta) : 0;
    const processCpuPct = elapsedMicros > 0 ? ((processDelta.user + processDelta.system) / elapsedMicros) * 100 / Math.max(cpus().length, 1) : 0;
    const memory = process.memoryUsage();
    const common = {
      utc_ns: utcNs, qpc_ticks: nowQpc.toString(), qpc_frequency: QPC_FREQUENCY,
      window_start_qpc: startQpc.toString(), window_end_qpc: nowQpc.toString(), time_epoch: 0,
      quality_flags: ["SOURCE_MISSING" as const],
    };
    const records: TelemetryRecord[] = [
      {
        ...common, kind: "metric_1s", sequence: this.sequence,
        data: {
          cpu_pct: Number(systemCpuPct.toFixed(2)), process_cpu_pct: Number(processCpuPct.toFixed(3)),
          mem_used_mib: Math.round((totalmem() - freemem()) / MIB), process_rss_mib: Number((memory.rss / MIB).toFixed(1)),
          gpu_pct: null, vram_used_mib: null, disk_read_bps: null, disk_write_bps: null,
          nic_rx_bps: null, nic_tx_bps: null,
        },
      },
      {
        ...common, kind: "agent_health", sequence: this.sequence + 1,
        data: {
          cpu_pct: Number(processCpuPct.toFixed(3)), ram_mib: Number((memory.rss / MIB).toFixed(1)),
          disk_write_bps: null, network_bps: null, queue_depth: 0, dropped_records: 0, ingest_delay_ms: 0,
        },
      },
    ];
    const batch = TelemetryBatch.parse({
      schema_version: 1, host_id: "zoe", boot_id: this.boot,
      seq_start: this.sequence, seq_end: this.sequence + 1, sent_utc_ns: utcNs, records,
    });
    this.store.ingest(batch, utcNs);
    this.sequence += 2;
  }
}
