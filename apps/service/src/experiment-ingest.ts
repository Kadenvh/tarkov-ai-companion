import type { TLSSocket } from "node:tls";
import fastify, { type FastifyInstance } from "fastify";
import { ClockExchangeRequest, TelemetryBatch } from "@tac/shared";
import { TelemetrySequenceConflictError } from "@tac/state-engine";
import type { ServiceRuntime } from "./runtime.js";

export interface ExperimentTlsOptions {
  key: Buffer;
  cert: Buffer;
  ca: Buffer;
  heroFingerprint256: string;
}

const normalizeFingerprint = (value: string): string => value.replace(/:/g, "").toUpperCase();

export class PreciseUtcClock {
  private readonly utcAnchorNs = BigInt(Date.now()) * 1_000_000n;
  private readonly monotonicAnchorNs = process.hrtime.bigint();
  nowNs(): string { return (this.utcAnchorNs + process.hrtime.bigint() - this.monotonicAnchorNs).toString(); }
}

export function buildExperimentIngestApp(rt: ServiceRuntime, tls: ExperimentTlsOptions): FastifyInstance {
  const expectedFingerprint = normalizeFingerprint(tls.heroFingerprint256);
  const clock = new PreciseUtcClock();
  const app = fastify({
    logger: false,
    bodyLimit: 64 * 1024,
    https: { key: tls.key, cert: tls.cert, ca: tls.ca, requestCert: true, rejectUnauthorized: true, minVersion: "TLSv1.2" },
  });

  app.addHook("onRequest", async (request, reply) => {
    const socket = request.raw.socket as TLSSocket;
    const presented = socket.getPeerCertificate().fingerprint256;
    if (!socket.authorized || !presented || normalizeFingerprint(presented) !== expectedFingerprint) {
      return reply.code(401).send({ error: "paired HERO client certificate required" });
    }
  });

  app.post("/v1/batches", async (request, reply) => {
    const parsed = TelemetryBatch.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "invalid telemetry batch" });
    const received = clock.nowNs();
    try {
      const receipt = rt.experimentStore.ingest(parsed.data, received);
      return {
        boot_id: parsed.data.boot_id,
        accepted_through_seq: receipt.acceptedThroughSeq,
        server_receive_utc_ns: receipt.serverReceiveUtcNs,
        duplicate: receipt.duplicate,
      };
    } catch (error) {
      if (error instanceof TelemetrySequenceConflictError) return reply.code(409).send({ error: error.message });
      throw error;
    }
  });

  app.post("/v1/clock", async (request, reply) => {
    const parsed = ClockExchangeRequest.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "invalid clock exchange" });
    const t1 = clock.nowNs();
    const t2 = clock.nowNs();
    rt.experimentStore.recordClockExchange(parsed.data.host_id, parsed.data.boot_id, parsed.data.t0_utc_ns, t1, t2);
    return { boot_id: parsed.data.boot_id, t0_utc_ns: parsed.data.t0_utc_ns, t1_utc_ns: t1, t2_utc_ns: t2 };
  });

  return app;
}
