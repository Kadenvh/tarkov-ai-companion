import streamDeck from "@elgato/streamdeck";

import {
  Pulse1Action,
  Pulse2Action,
  Pulse3Action,
  Pulse4Action,
  Pulse5Action,
  RaidStatusAction,
  ShowMainAction,
  ShowPanelAction,
  ShowReviewAction,
  SyncLogsAction,
} from "./actions.js";

streamDeck.logger.setLevel("info");
streamDeck.actions.registerAction(new ShowMainAction());
streamDeck.actions.registerAction(new ShowPanelAction());
streamDeck.actions.registerAction(new ShowReviewAction());
streamDeck.actions.registerAction(new SyncLogsAction());
streamDeck.actions.registerAction(new RaidStatusAction());
streamDeck.actions.registerAction(new Pulse1Action());
streamDeck.actions.registerAction(new Pulse2Action());
streamDeck.actions.registerAction(new Pulse3Action());
streamDeck.actions.registerAction(new Pulse4Action());
streamDeck.actions.registerAction(new Pulse5Action());
streamDeck.connect();
