.pragma library

// Parses the event log written by ~/.local/bin/ssh-askpass-omarchy:
// one JSON object per line, {v, id, t, event: "start", host, cmd} or
// {v, id, t, event: "end", outcome: "ended" | "cancelled" | "timeout"}.
//
// "ended" means ssh stopped waiting. It is deliberately neutral: the helper
// cannot tell a touch from any other reason ssh stopped, so nothing here is
// ever shown as a confirmed touch or a successful login.
//
// Everything in the file is treated as untrusted: lines that are not valid
// events are skipped, strings are length-capped, and timestamps must be sane.

var MAX_LINES = 400
var MAX_REQUESTS = 8
// A request older than this without an end was abandoned (the helper was
// killed outright); never show it as waiting. The helper gives up at 120 s.
var STALE_MS = 130 * 1000
var OUTCOMES = { ended: true, cancelled: true, timeout: true }

function cap(value, length) {
  if (typeof value !== "string") return ""
  // Drop control characters so a crafted command line can't break the layout.
  var clean = value.replace(/[\u0000-\u001f\u007f]/g, " ")
  return clean.length > length ? clean.slice(0, length - 1) + "…" : clean
}

function validTime(t, nowMs) {
  return typeof t === "number" && isFinite(t) && t > 0 && t <= nowMs + 60 * 1000
}

// Returns { requests: [...newest first, at most MAX_REQUESTS], pending: request | null }.
// A request is { id, host, cmd, start, end, outcome } with end/outcome null while open.
function parse(text, nowMs) {
  var result = { requests: [], pending: null }
  if (typeof text !== "string" || text === "") return result

  var lines = text.split("\n")
  if (lines.length > MAX_LINES) lines = lines.slice(lines.length - MAX_LINES)

  var byId = {}
  var order = []
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i]
    if (line === "" || line.length > 2000) continue
    var e
    try { e = JSON.parse(line) } catch (err) { continue }
    if (!e || typeof e !== "object" || e.v !== 1) continue
    if (typeof e.id !== "string" || e.id.length === 0 || e.id.length > 64) continue
    if (!validTime(e.t, nowMs)) continue

    if (e.event === "start") {
      if (byId[e.id]) continue
      byId[e.id] = {
        id: e.id,
        host: cap(e.host, 64),
        cmd: cap(e.cmd, 200),
        start: e.t,
        end: null,
        outcome: null
      }
      order.push(e.id)
    } else if (e.event === "end") {
      var r = byId[e.id]
      if (!r || r.end !== null) continue
      r.end = Math.max(e.t, r.start)
      // Anything unknown (including "done" from older helpers) is neutral.
      r.outcome = OUTCOMES[e.outcome] ? e.outcome : "ended"
    }
  }

  for (var j = order.length - 1; j >= 0 && result.requests.length < MAX_REQUESTS; j--) {
    var req = byId[order[j]]
    if (req.end === null && nowMs - req.start > STALE_MS) {
      req.end = req.start + STALE_MS
      req.outcome = "timeout"
    }
    result.requests.push(req)
  }

  // The newest open request is the one to show; older open ones are
  // superseded (one person, one key).
  for (var k = 0; k < result.requests.length; k++) {
    if (result.requests[k].end === null) { result.pending = result.requests[k]; break }
  }
  return result
}

// Short label for the bar: the host, else the program.
function shortLabel(request) {
  if (!request) return ""
  if (request.host) return request.host
  var first = request.cmd.split(" ")[0] || ""
  return first.slice(first.lastIndexOf("/") + 1)
}
