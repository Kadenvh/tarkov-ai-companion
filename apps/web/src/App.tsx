/**
 * App shell (CONTRACTS §6) — task-first left nav (Next / Raid / System),
 * HUD status strip (profile / level / goal / snapshot / WS LED),
 * live raid banner, toasts, onboarding modal, and the view switch. Dark-
 * committed tactical console, second-monitor glanceable.
 */

import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "./store";
import { mapDisplayName } from "./lib/maps";
import { shouldOpenRaidWorkspace } from "./lib/raidNavigation";
import type { ProfilesResponse, SyncResponse, TarkovTrackerSyncResponse } from "./api/types";
import { TonightsPlan } from "./views/TonightsPlan";
import { ThisRaidView } from "./views/ThisRaid";
import { GoalsView } from "./views/Goals";
import { StoryTracker } from "./views/StoryTracker";
import { QuartermasterView } from "./views/Quartermaster";
import { RaidWorkspaceView } from "./views/Debrief";
import { CopilotView } from "./views/Copilot";
import { EnvironmentView } from "./views/Environment";
import { MapView } from "./views/MapView";
import { SourcesView } from "./views/Sources";
import { OnboardingModal } from "./views/Onboarding";
import { RaidOverlay } from "./views/RaidOverlay";
import { CompactRaidReview } from "./components/RaidLedger";

const TasksView = lazy(() => import("./views/TaskGraph").then((module) => ({ default: module.TasksView })));

type ViewId =
  | "plan"
  | "quartermaster"
  | "goals"
  | "storyline"
  | "graph"
  | "raids"
  | "copilot"
  | "environment"
  | "map"
  | "sources";

interface DesktopBridge {
  showMain(): Promise<void>;
}

declare global {
  interface Window {
    tacDesktop?: DesktopBridge;
  }
}

/** One broken view must never white-screen the shell — render the error in place. */
class ViewBoundary extends Component<
  { viewId: string; children: ReactNode },
  { error: Error | null }
> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  override componentDidUpdate(prev: { viewId: string }): void {
    if (prev.viewId !== this.props.viewId && this.state.error) this.setState({ error: null });
  }

  override render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="card" style={{ margin: 24, padding: 20 }}>
          <strong>This view hit an error.</strong>
          <div className="task-reasons" style={{ marginTop: 8 }}>
            {String(this.state.error)} — the rest of the app keeps running; switch views or
            Refresh. Please report this.
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface NavItem {
  id: ViewId;
  label: string;
  icon: string;
}

const NAV_SECTIONS: { label: string; items: NavItem[] }[] = [
  {
    label: "Next",
    items: [
      { id: "plan", label: "Next Raids", icon: "◈" },
      { id: "quartermaster", label: "Raid Preparation", icon: "▤" },
      { id: "goals", label: "Goals", icon: "◇" },
      { id: "graph", label: "Tasks", icon: "⌘" },
      { id: "storyline", label: "Storyline", icon: "▣" },
    ],
  },
  {
    label: "Raid",
    items: [
      { id: "raids", label: "Raid Workspace", icon: "◔" },
      { id: "map", label: "Tactical Map", icon: "◱" },
    ],
  },
  {
    label: "System",
    items: [
      { id: "copilot", label: "Copilot", icon: "✦" },
      { id: "environment", label: "Performance", icon: "⚙" },
      { id: "sources", label: "Data Sources", icon: "⇄" },
    ],
  },
];

function SyncLogsButton(): ReactNode {
  const { api, health, pushToast, refreshAll } = useApp();
  const [syncing, setSyncing] = useState(false);

  const sync = async (): Promise<void> => {
    setSyncing(true);
    try {
      const res = await api.post<SyncResponse>("/api/sync");
      const tracker = health?.progression?.configured
        ? await api.post<TarkovTrackerSyncResponse>("/api/state/sync/tarkovtracker").catch(() => null)
        : null;
      window.dispatchEvent(new Event("tac:reconciled"));
      const bits = [
        `${res.parsedEvents} event${res.parsedEvents === 1 ? "" : "s"}`,
        ...(res.raidsEnded ? [`${res.raidsEnded} raid${res.raidsEnded === 1 ? "" : "s"}`] : []),
        ...(res.quests ? [`${res.quests} quest`] : []),
        ...(res.quarantined ? [`${res.quarantined} seasonal event${res.quarantined === 1 ? "" : "s"} quarantined`] : []),
      ];
      pushToast(
        "info",
        res.parsedEvents === 0
          ? "Logs already up to date — nothing new."
          : `Synced ${bits.join(" · ")} from the gaming PC.${
              tracker?.changed ? " TarkovTracker progression changed." : ""
            }`,
        "Sync",
      );
      await refreshAll();
    } catch {
      /* client already toasts the error (e.g. share unreachable) */
    } finally {
      setSyncing(false);
    }
  };

  return (
    <button onClick={() => void sync()} disabled={syncing} title="Pull new EFT logs from the gaming PC (on demand — no background polling)">
      {syncing ? "Syncing…" : "⟲ Sync"}
    </button>
  );
}

function ProfileSwitcher(): ReactNode {
  const { api, health, pushToast } = useApp();
  const [profiles, setProfiles] = useState<ProfilesResponse | null>(null);
  useEffect(() => {
    void api
      .get<ProfilesResponse>("/api/profiles")
      .then(setProfiles)
      .catch(() => setProfiles(null));
  }, [api, health?.profileKey]);

  const entries = profiles?.profiles ?? [];
  if (entries.length <= 1) return <strong>{health?.profileKey ?? "no profile"}</strong>;
  const active = profiles?.activeProfile ?? health?.profileKey ?? "";

  const switchTo = async (profileKey: string): Promise<void> => {
    if (profileKey === active) return;
    try {
      await api.post("/api/profiles/select", { profileKey });
      // the service swaps store/watchers/planner wholesale — reload keeps every view honest
      location.reload();
    } catch {
      pushToast("error", "Profile switch failed — see the service log.", "Profiles");
    }
  };

  return (
    <select
      value={active}
      onChange={(event) => void switchTo(event.target.value)}
      title="Switch active profile (PvP / PvE / Seasonal)"
    >
      {entries.map((profile) => (
        <option key={profile.key} value={profile.key}>
          {profile.label}
        </option>
      ))}
    </select>
  );
}

function StatusBar(): ReactNode {
  const { health, player, wsStatus, goals } = useApp();
  const goalLabels = (goals?.goals ?? []).map((g) => {
    switch (g.type) {
      case "kappa":
        return "Kappa";
      case "lightkeeper":
        return "Lightkeeper";
      case "ending":
        return `${g.endingId[0]?.toUpperCase()}${g.endingId.slice(1)} ending`;
      case "prestige":
        return `Prestige ${g.level}`;
      case "level":
        return `Level ${g.level}`;
      case "tasks":
        return `${g.ids.length} custom`;
    }
  });
  const xpSpread =
    player.xp?.low !== undefined && player.xp?.high !== undefined
      ? `±${Math.max(0, Math.round((player.xp.high - player.xp.low) / 2)).toLocaleString("en-US")} xp`
      : "";

  // Game-mode chip accent: PvE → blue tokens, everything else (regular/PvP) → tan tokens.
  const modeClass = health?.gameMode
    ? health.gameMode.toLowerCase().includes("pve")
      ? "pve"
      : "pvp"
    : "";

  return (
    <div className="statusbar hud" data-mode={modeClass || undefined}>
      <div className="stat">
        <span className="k">Profile</span>
        <span className="v">
          <ProfileSwitcher />
          {health?.gameMode ? (
            <>
              {" "}
              <span className={`modechip ${modeClass}`}>{health.gameMode}</span>
            </>
          ) : null}
          {health?.progression?.pendingRegression ? (
            <>
              {" "}
              <span
                className="modechip warn"
                title="TarkovTracker reported less progress than local state. Nothing was applied — review it in Raid Workspace."
              >
                progress hold
              </span>
            </>
          ) : null}
          {health?.planning === "parked" ? (
            <>
              {" "}
              <span
                className="modechip pvp"
                title="This profile uses an unrecognized data plane. Progress is isolated until matching world data is validated."
              >
                planning parked
              </span>
            </>
          ) : null}
        </span>
      </div>
      <div className="stat">
        <span className="k">Level</span>
        <span className="v mono">
          {player.level}
          {xpSpread ? <span className="faint"> {xpSpread}</span> : null}
        </span>
      </div>
      {goalLabels.length > 0 ? (
        <div className="stat">
          <span className="k">Goal</span>
          <span className="v">{goalLabels.join(" · ")}</span>
        </div>
      ) : null}
      {player.faction ? (
        <div className="stat">
          <span className="k">Faction</span>
          <span className="v">{player.faction}</span>
        </div>
      ) : null}
      {player.prestige > 0 ? (
        <div className="stat">
          <span className="k">Prestige</span>
          <span className="v mono">{player.prestige}</span>
        </div>
      ) : null}

      <span className="grow" />

      {health?.snapshotVersion ? (
        <div className="stat">
          <span className="k">Data</span>
          <span className="v mono">{health.snapshotVersion}</span>
        </div>
      ) : null}
      <span
        className={`pill ${wsStatus === "open" ? "live" : wsStatus === "closed" ? "down" : "warn"}`}
      >
        <span className="dot" />
        {wsStatus === "open" ? "LIVE" : wsStatus === "connecting" ? "CONNECTING" : "OFFLINE"}
      </span>
      <SyncLogsButton />
    </div>
  );
}

function RaidBannerBar(): ReactNode {
  const { raidBanner } = useApp();
  const [, force] = useState(0);

  // let the banner age out visually (10 min) without a store change
  useEffect(() => {
    const timer = setInterval(() => force((x) => x + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  if (!raidBanner || Date.now() - raidBanner.at > 10 * 60_000) return null;
  const map = raidBanner.map ? mapDisplayName(raidBanner.map) : "unknown map";
  return (
    <div className={`raid-banner ${raidBanner.kind}`}>
      {raidBanner.kind === "started"
        ? `▶ RAID IN PROGRESS — ${map}`
        : `■ RAID ENDED — ${map}${raidBanner.outcome ? ` · ${raidBanner.outcome.toUpperCase()}` : ""} — replanning`}
    </div>
  );
}

function Toasts(): ReactNode {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;
  return (
    <div className="toasts">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.kind}`} onClick={() => dismissToast(toast.id)}>
          {toast.title ? <div className="t-title">{toast.title}</div> : null}
          {toast.message}
        </div>
      ))}
    </div>
  );
}

export function App(): ReactNode {
  const isOverlay = window.location.pathname === "/overlay/raid";
  const compactMode = new URLSearchParams(window.location.search).get("compact");
  const isCompact = compactMode === "1" || compactMode === "raid" || compactMode === "review";
  const [view, setView] = useState<ViewId>("plan");
  const { health, raidBanner } = useApp();
  const previousRaidKind = useRef(raidBanner?.kind ?? null);

  useEffect(() => {
    if (shouldOpenRaidWorkspace(previousRaidKind.current, raidBanner?.kind ?? null)) {
      setView("raids");
    }
    previousRaidKind.current = raidBanner?.kind ?? null;
  }, [raidBanner?.kind, raidBanner?.at]);

  useEffect(() => {
    const navigate = (event: Event): void => {
      const target = (event as CustomEvent<ViewId>).detail;
      if (NAV_SECTIONS.some((section) => section.items.some((item) => item.id === target))) setView(target);
    };
    window.addEventListener("tac:navigate", navigate);
    return () => window.removeEventListener("tac:navigate", navigate);
  }, []);

  if (isOverlay) return <RaidOverlay />;

  if (isCompact) {
    return (
      <div className="compact-shell">
        <header className="compact-head">
          <div>
            <strong>RAID PANEL</strong>
            <span className={`modechip ${health?.gameMode?.toLowerCase().includes("pve") ? "pve" : "pvp"}`}>
              {health?.gameMode ?? "offline"}
            </span>
          </div>
          <button onClick={() => void window.tacDesktop?.showMain()} title="Open the full application">
            Expand ↗
          </button>
        </header>
        <RaidBannerBar />
        <main className="compact-content">
          <ViewBoundary viewId="raid">
            {compactMode === "review" ? <CompactRaidReview /> : <ThisRaidView />}
          </ViewBoundary>
        </main>
        <Toasts />
      </div>
    );
  }

  return (
    <div className="shell">
      <nav className="nav">
        <div className="brand">
          <div className="mark">
            TARKOV <b>AI</b>
          </div>
          <div className="tag">The Coach</div>
        </div>

        {NAV_SECTIONS.map((section) => (
          <div key={section.label}>
            <div className="navlabel">{section.label}</div>
            {section.items.map((item) => (
              <button
                key={item.id}
                className={view === item.id ? "active" : ""}
                onClick={() => setView(item.id)}
              >
                <span className="ic">{item.icon}</span>
                {item.label}
              </button>
            ))}
          </div>
        ))}

        <div className="spacer" />
        <div className="foot">
          {health ? (
            <>
              service v{health.version} · <span className="mono">3141</span>
            </>
          ) : (
            "service offline"
          )}
          <br />
          <span className="safe">T0/T1 only</span> — never touches the game.
        </div>
      </nav>

      <div className="main">
        <StatusBar />
        <RaidBannerBar />
        <div className="content">
          <ViewBoundary viewId={view}>
            {view === "plan" ? <TonightsPlan /> : null}
            {view === "quartermaster" ? <QuartermasterView /> : null}
            {view === "goals" ? <GoalsView /> : null}
            {view === "storyline" ? <StoryTracker /> : null}
            {view === "graph" ? <Suspense fallback={<div className="empty">Loading tasks…</div>}><TasksView /></Suspense> : null}
            {view === "raids" ? <RaidWorkspaceView /> : null}
            {view === "copilot" ? <CopilotView /> : null}
            {view === "environment" ? <EnvironmentView /> : null}
            {view === "map" ? <MapView /> : null}
            {view === "sources" ? <SourcesView /> : null}
          </ViewBoundary>
        </div>
      </div>

      <Toasts />
      <OnboardingModal />
    </div>
  );
}
