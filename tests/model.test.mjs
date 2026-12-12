// Run from the plugin folder: node --test tests/
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// Model.js is a QML JavaScript library; load it as a plain script.
const src = readFileSync(new URL("../Model.js", import.meta.url), "utf8").replace(".pragma library", "")
const Model = new Function(src + "\nreturn { parse, shortLabel, cap }")()

const NOW = 1_800_000_000_000
const line = (o) => JSON.stringify({ v: 1, ...o })

test("pairs start and end, newest first", () => {
  const text = [
    line({ id: "a", t: NOW - 9000, event: "start", host: "server2", cmd: "ssh server2" }),
    line({ id: "a", t: NOW - 7000, event: "end", outcome: "ended" }),
    line({ id: "b", t: NOW - 3000, event: "start", host: "server1", cmd: "ssh server1 sh -s" }),
  ].join("\n")
  const r = Model.parse(text, NOW)
  assert.equal(r.requests.length, 2)
  assert.equal(r.requests[0].host, "server1")
  assert.equal(r.pending.id, "b")
  assert.equal(r.requests[1].outcome, "ended")
})

test("an open request older than the helper's timeout is not pending", () => {
  const r = Model.parse(line({ id: "x", t: NOW - 200_000, event: "start", host: "h", cmd: "ssh h" }), NOW)
  assert.equal(r.pending, null)
  assert.equal(r.requests[0].outcome, "timeout")
})

test("garbage, wrong versions and future timestamps are skipped", () => {
  const text = [
    "not json",
    "{}",
    JSON.stringify({ v: 2, id: "y", t: NOW, event: "start" }),
    line({ id: "z", t: NOW + 10 * 60_000, event: "start", host: "future", cmd: "x" }),
    line({ id: "", t: NOW, event: "start" }),
    line({ id: "e", t: NOW, event: "end", outcome: "ended" }),
  ].join("\n")
  const r = Model.parse(text, NOW)
  assert.equal(r.requests.length, 0)
  assert.equal(r.pending, null)
})

test("markup-shaped and oversized strings are kept as plain capped text", () => {
  const evil = '<img src="https://example.invalid/t">' + "A".repeat(500)
  const r = Model.parse(line({ id: "m", t: NOW, event: "start", host: evil, cmd: evil + "\n\u001b[31m" }), NOW)
  const req = r.requests[0]
  assert.ok(req.host.length <= 64 && req.cmd.length <= 200)
  assert.ok(!/[\u0000-\u001f]/.test(req.cmd))
  // The widget renders every string with Text.PlainText; the model must not
  // "fix" markup by turning it into entities that would then show literally.
  assert.ok(req.host.startsWith("<img"))
})

test("unknown outcomes (incl. legacy done) are neutral ended, never confirmed; duplicate ends ignored", () => {
  const text = [
    line({ id: "d", t: NOW - 5000, event: "start", host: "h", cmd: "ssh h" }),
    line({ id: "d", t: NOW - 4000, event: "end", outcome: "exploded" }),
    line({ id: "d", t: NOW - 1000, event: "end", outcome: "cancelled" }),
  ].join("\n")
  const req = Model.parse(text, NOW).requests[0]
  assert.equal(req.outcome, "ended")
  assert.equal(req.end, NOW - 4000)
  const legacy = Model.parse([
    line({ id: "l", t: NOW - 5000, event: "start", host: "h", cmd: "ssh h" }),
    line({ id: "l", t: NOW - 4000, event: "end", outcome: "done" }),
  ].join("\n"), NOW).requests[0]
  assert.equal(legacy.outcome, "ended")
})

test("short label falls back to the program name", () => {
  assert.equal(Model.shortLabel({ host: "", cmd: "/usr/bin/ssh -T git@github.com" }), "ssh")
  assert.equal(Model.shortLabel({ host: "server2", cmd: "ssh server2" }), "server2")
  assert.equal(Model.shortLabel(null), "")
})

test("keeps at most 8 requests", () => {
  const lines = []
  for (let i = 0; i < 20; i++) lines.push(line({ id: "r" + i, t: NOW - 100_000 + i, event: "start", host: "h" + i, cmd: "c" }))
  const r = Model.parse(lines.join("\n"), NOW)
  assert.equal(r.requests.length, 8)
  assert.equal(r.requests[0].host, "h19")
})
