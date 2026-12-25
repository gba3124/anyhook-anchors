#!/usr/bin/env node
// Recomputes AnyHook's daily seals from the public API and compares them with
// the files in anchors/. Node 20 or later, no dependencies. The rule is in
// README.md, so you can write your own instead of trusting this one.
//
//   node verify.mjs 2026-12-24   one day
//   node verify.mjs --all        every day here, one request at a time
//   node verify.mjs --missing    no requests: is there a file for every day?
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const API = "https://anyhook.net/api/v1/anchors";
const PAUSE_MS = 500;
/** Never sealed, and they cannot be now: the next seal already follows 28 July (README.md). */
const NEVER_SEALED = ["2026-07-29", "2026-07-30", "2026-07-31"];

const fileOf = (day) => new URL(`./anchors/${day}.json`, import.meta.url);
const read = (day) => JSON.parse(readFileSync(fileOf(day), "utf8"));
const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const days = readdirSync(new URL("./anchors/", import.meta.url))
  .filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))
  .map((name) => name.slice(0, 10))
  .sort();

function seal(prev, day, roots) {
  const byApp = [...roots].sort((a, b) => (a.app_id < b.app_id ? -1 : a.app_id > b.app_id ? 1 : 0));
  return byApp.reduce((h, { app_id, root }) => sha256(`${h}|${app_id}|${root}`), sha256(`${prev ?? ""}|${day}`));
}

/** What is wrong with a day, in words. An empty list is a day that matches. */
async function problems(day) {
  const response = await fetch(`${API}?day=${day}`, { headers: { "user-agent": "anyhook-anchors-verify" } });
  if (response.status === 404) return { wrong: ["the API no longer has this day"] };
  if (!response.ok) throw new Error(`${API}?day=${day} answered HTTP ${response.status}`);
  const live = await response.json();
  const file = read(day);
  const before = days[days.indexOf(day) - 1];
  const wrong = [];
  if (seal(live.prev_anchor, day, live.roots) !== file.anchor) wrong.push("the seal recomputed from the API is not the one in the file");
  if (live.anchor !== file.anchor) wrong.push("the API now gives another seal than the file");
  if (live.prev_anchor !== file.prev_anchor) wrong.push("the API now gives another previous seal than the file");
  if (file.prev_anchor !== (before ? read(before).anchor : null)) wrong.push(`it does not follow the seal of ${before ?? "no earlier day"}`);
  const events = live.roots.reduce((sum, { event_count }) => sum + event_count, 0);
  if (live.roots.length !== file.app_count || events !== file.event_count) wrong.push("the numbers of apps or events differ from the file");
  return { wrong, line: `${file.event_count} events, ${before ? `follows ${before}` : "the first seal"}` };
}

/** Every day since the first file that has no file, up to the day it was `hours` ago (UTC). */
function missing(hours) {
  const found = [];
  const last = new Date(Date.now() - hours * 3_600_000).toISOString().slice(0, 10);
  for (let t = Date.parse(days[0]); ; t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    if (day > last) return found;
    if (!days.includes(day) && !NEVER_SEALED.includes(day)) found.push(day);
  }
}

async function main([arg]) {
  if (arg === "--missing") {
    const none = missing(25); // the API lists a day from 01:00 UTC the day after
    console.log(none.length ? `missing: ${none.join(", ")}` : `a file for every day from ${days[0]} that is due, except ${NEVER_SEALED.join(", ")} (never sealed)`);
    return none.length === 0;
  }
  if (arg !== "--all" && !/^\d{4}-\d{2}-\d{2}$/.test(arg ?? "")) {
    console.error("usage: node verify.mjs YYYY-MM-DD | --all | --missing");
    return false;
  }
  if (NEVER_SEALED.includes(arg)) {
    console.log(`${arg} was never sealed (README.md says why)`);
    return false;
  }
  if (arg !== "--all" && !existsSync(fileOf(arg))) {
    console.log(`${arg} has no file here. A day is sealed the day after, and copied here after 01:30 UTC; "git pull" if yours is old.`);
    return false;
  }
  const asked = arg === "--all" ? days : [arg];
  let good = 0;
  for (const [i, day] of asked.entries()) {
    if (i) await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    const { wrong, line } = await problems(day);
    console.log(wrong.length ? `${day} FAILED: ${wrong.join("; ")}` : `${day} ok: ${line}`);
    if (!wrong.length) good++;
  }
  if (arg === "--all") {
    console.log(`${good} of ${asked.length} days match`);
    const none = missing(48); // the copy is made once a day, at any hour
    if (none.length) console.log(`missing: ${none.join(", ")}`);
    return good === asked.length && none.length === 0;
  }
  return good === 1;
}

try {
  process.exitCode = (await main(process.argv.slice(2))) ? 0 : 1;
} catch (error) {
  // Not a verdict on the seals: the check could not be finished.
  console.error(`could not check: ${error.message}`);
  process.exitCode = 2;
}
