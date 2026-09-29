import { createServer, type Server } from "node:http";

export const CONTROL_HEADER = "x-tac-control";
export const CONTROL_HEADER_VALUE = "stream-deck";

export interface ControlReply {
  readonly status: number;
  readonly body: unknown;
}

export interface DesktopControlHandlers {
  showMain(): void;
  showPanel(): void;
  showReview(): void;
  hideWindows(): void;
  restartServices(): Promise<void>;
  syncLogs(): Promise<ControlReply>;
  recordPulse(score: number): Promise<ControlReply>;
  raidState(): Promise<ControlReply>;
  quitApp(): void;
}

export type ControlRoute =
  | { readonly kind: "health" }
  | { readonly kind: "raid" }
  | { readonly kind: "command"; readonly command: "main" | "panel" | "review" | "hide" | "restart" | "sync" | "quit" }
  | { readonly kind: "pulse"; readonly score: number };

const COMMANDS = ["main", "panel", "review", "hide", "restart", "sync", "quit"] as const;
type ControlCommand = (typeof COMMANDS)[number];

export function parseControlRoute(method: string, requestUrl: string): ControlRoute | null {
  const pathname = new URL(requestUrl, "http://127.0.0.1").pathname;
  if (method === "GET" && pathname === "/health") return { kind: "health" };
  if (method === "GET" && pathname === "/raid") return { kind: "raid" };
  if (method !== "POST") return null;

  const command = pathname.slice(1);
  if (COMMANDS.includes(command as ControlCommand)) {
    return { kind: "command", command: command as ControlCommand };
  }

  const pulse = /^\/pulse\/([1-5])$/.exec(pathname);
  return pulse ? { kind: "pulse", score: Number(pulse[1]) } : null;
}

function sendJson(response: import("node:http").ServerResponse, reply: ControlReply): void {
  response.writeHead(reply.status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(reply.body));
}

export function startDesktopControlServer(
  port: number,
  handlers: DesktopControlHandlers,
  onError: (error: Error) => void,
): Server {
  const server = createServer(async (request, response) => {
    const route = parseControlRoute(request.method ?? "", request.url ?? "/");
    if (!route) {
      sendJson(response, { status: 404, body: { error: "unknown control action" } });
      return;
    }

    if (route.kind === "health") {
      sendJson(response, { status: 200, body: { ok: true } });
      return;
    }

    if (request.headers[CONTROL_HEADER] !== CONTROL_HEADER_VALUE) {
      sendJson(response, { status: 403, body: { error: "missing Stream Deck control header" } });
      return;
    }

    try {
      if (route.kind === "raid") {
        sendJson(response, await handlers.raidState());
      } else if (route.kind === "pulse") {
        sendJson(response, await handlers.recordPulse(route.score));
      } else if (route.command === "main") {
        handlers.showMain();
        sendJson(response, { status: 200, body: { ok: true } });
      } else if (route.command === "panel") {
        handlers.showPanel();
        sendJson(response, { status: 200, body: { ok: true } });
      } else if (route.command === "review") {
        handlers.showReview();
        sendJson(response, { status: 200, body: { ok: true } });
      } else if (route.command === "hide") {
        handlers.hideWindows();
        sendJson(response, { status: 200, body: { ok: true } });
      } else if (route.command === "restart") {
        await handlers.restartServices();
        sendJson(response, { status: 200, body: { ok: true } });
      } else if (route.command === "quit") {
        sendJson(response, { status: 200, body: { ok: true } });
        handlers.quitApp();
      } else {
        sendJson(response, await handlers.syncLogs());
      }
    } catch (error) {
      sendJson(response, {
        status: 502,
        body: { error: error instanceof Error ? error.message : "control action failed" },
      });
    }
  });
  server.on("error", onError);
  server.listen(port, "127.0.0.1");
  return server;
}
