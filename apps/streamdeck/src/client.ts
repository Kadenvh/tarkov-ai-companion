export const CONTROL_URL = "http://127.0.0.1:3140";
export const CONTROL_HEADERS = { "x-tac-control": "stream-deck" } as const;

export interface RaidPulseSample {
  readonly score: number;
  readonly elapsedSec: number;
}

export interface RaidState {
  readonly active: boolean;
  readonly samples: readonly RaidPulseSample[];
}

export class CompanionUnavailableError extends Error {
  constructor(readonly status: number | null, message = "Companion is unavailable") {
    super(message);
    this.name = "CompanionUnavailableError";
  }
}

async function request<T>(path: string, method: "GET" | "POST"): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${CONTROL_URL}${path}`, {
      method,
      headers: CONTROL_HEADERS,
      signal: AbortSignal.timeout(2_500),
    });
  } catch {
    throw new CompanionUnavailableError(null);
  }

  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new CompanionUnavailableError(response.status, body.error);
  return body;
}

export const companion = {
  showMain: () => request<{ ok: true }>("/main", "POST"),
  showPanel: () => request<{ ok: true }>("/panel", "POST"),
  showReview: () => request<{ ok: true }>("/review", "POST"),
  syncLogs: () => request<{ ok: true }>("/sync", "POST"),
  recordPulse: (score: number) => request<{ ok: true }>(`/pulse/${score}`, "POST"),
  raidState: () => request<RaidState>("/raid", "GET"),
};

export function raidStatusTitle(state: RaidState): string {
  if (!state.active) return "MENU\nREADY";
  const last = state.samples.at(-1);
  return last ? `IN RAID\n${last.score}/5 · ${state.samples.length}` : "IN RAID\nNO PULSE";
}
