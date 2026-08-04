import {
  action,
  type KeyDownEvent,
  SingletonAction,
  type WillAppearEvent,
  type WillDisappearEvent,
} from "@elgato/streamdeck";

import { companion, raidStatusTitle } from "./client.js";

type DeckEvent = KeyDownEvent<Record<string, never>>;

async function run(ev: DeckEvent, operation: () => Promise<unknown>): Promise<void> {
  try {
    await operation();
    await ev.action.showOk();
  } catch {
    await ev.action.showAlert();
  }
}

@action({ UUID: "com.vhtech.tac.show-main" })
export class ShowMainAction extends SingletonAction<Record<string, never>> {
  override onKeyDown(ev: DeckEvent): Promise<void> {
    return run(ev, companion.showMain);
  }
}

@action({ UUID: "com.vhtech.tac.show-panel" })
export class ShowPanelAction extends SingletonAction<Record<string, never>> {
  override onKeyDown(ev: DeckEvent): Promise<void> {
    return run(ev, companion.showPanel);
  }
}

@action({ UUID: "com.vhtech.tac.show-review" })
export class ShowReviewAction extends SingletonAction<Record<string, never>> {
  override onKeyDown(ev: DeckEvent): Promise<void> {
    return run(ev, companion.showReview);
  }
}

@action({ UUID: "com.vhtech.tac.sync-logs" })
export class SyncLogsAction extends SingletonAction<Record<string, never>> {
  override onKeyDown(ev: DeckEvent): Promise<void> {
    return run(ev, companion.syncLogs);
  }
}

@action({ UUID: "com.vhtech.tac.raid-status" })
export class RaidStatusAction extends SingletonAction<Record<string, never>> {
  private readonly timers = new Map<string, NodeJS.Timeout>();

  override async onWillAppear(ev: WillAppearEvent<Record<string, never>>): Promise<void> {
    await this.refresh(ev);
    this.timers.set(ev.action.id, setInterval(() => void this.refresh(ev), 5_000));
  }

  override onWillDisappear(ev: WillDisappearEvent<Record<string, never>>): void {
    const timer = this.timers.get(ev.action.id);
    if (timer) clearInterval(timer);
    this.timers.delete(ev.action.id);
  }

  override onKeyDown(ev: DeckEvent): Promise<void> {
    return run(ev, companion.showPanel);
  }

  private async refresh(ev: WillAppearEvent<Record<string, never>>): Promise<void> {
    try {
      await ev.action.setTitle(raidStatusTitle(await companion.raidState()));
    } catch {
      await ev.action.setTitle("APP\nOFFLINE");
    }
  }
}

abstract class PulseAction extends SingletonAction<Record<string, never>> {
  protected abstract readonly score: number;

  override onKeyDown(ev: DeckEvent): Promise<void> {
    return run(ev, () => companion.recordPulse(this.score));
  }
}

@action({ UUID: "com.vhtech.tac.pulse-1" })
export class Pulse1Action extends PulseAction { protected readonly score = 1; }
@action({ UUID: "com.vhtech.tac.pulse-2" })
export class Pulse2Action extends PulseAction { protected readonly score = 2; }
@action({ UUID: "com.vhtech.tac.pulse-3" })
export class Pulse3Action extends PulseAction { protected readonly score = 3; }
@action({ UUID: "com.vhtech.tac.pulse-4" })
export class Pulse4Action extends PulseAction { protected readonly score = 4; }
@action({ UUID: "com.vhtech.tac.pulse-5" })
export class Pulse5Action extends PulseAction { protected readonly score = 5; }
