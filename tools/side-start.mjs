#!/usr/bin/env node
// Starts the real phone service (app-side/index.js with @zeppos/zml) the way the Zepp phone app
// does, with stand-ins for its globals. Saving a setting while the watch app is closed starts the
// service with launchReasons.settingsChanged; without onSettingsChange zml crashed right there,
// and the iPhone app then closed the settings page (2026-12-30). The simulator does not show this,
// because its service is already running.
//
// Usage: node tools/side-start.mjs
import assert from "node:assert/strict";

let service;
const quiet = { log() {}, warn() {}, error() {}, debug() {}, info() {} };
const change = { key: "savedSpots", newValue: '["coxos"]', oldValue: null };
const listeners = [];
Object.assign(globalThis, {
  AppSideService: (s) => (service = s),
  Logger: { getLogger: () => quiet },
  messaging: { peerSocket: { addListener() {}, removeListener() {}, send() {} } },
  settings: { settingsStorage: { getItem: () => null, setItem() {}, addListener: (e, f) => listeners.push(f), removeListener() {}, toObject: () => ({}) } },
  transferFile: { getInbox: () => ({ on() {}, getNextFile() {} }), getOutbox: () => ({ enqueueFile() {} }) },
  network: { downloader: { downloadFile() {} } },
  image: { convert() {} },
  getApp: () => ({ port2: 1 }),
  sideService: { launchReasons: { settingsChanged: true }, launchArgs: change, appInfo: { app: { appId: 1 } } },
});
await import("../app-side/index.js");

service.onInit({});
console.log("ok    starts when a setting is saved with the watch app closed");
assert.ok(listeners.every((f) => typeof f === "function"));
listeners.forEach((f) => f(change));
console.log("ok    keeps running when another setting is saved");
console.log("\nall passed");
process.exit(0);
