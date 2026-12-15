/**
 * Training bookings for the website.
 * Paste this whole file into a new project at script.google.com (see BOOKINGS-SETUP.md).
 *
 * What it does:
 *  - Lists the sessions in the "Training sessions" Google Calendar, with how many people are booked.
 *  - When someone books on the website, adds them to that session's description and updates the title,
 *    e.g. "CPR & First Aid (3 booked)" or "CPR & First Aid (7/10 booked)".
 *
 * Limit the places on a session by writing a line like "Capacity: 10" in the event's description.
 * To cancel a booking, delete that person's line from the event's description.
 *
 * The website must send the password saved in Project Settings -> Script properties as BOOKING_SECRET.
 */

// ===== SETTINGS =====
var CALENDAR_NAME = "Training Session"; // the calendar's name, exactly as shown in Google Calendar
var DAYS_AHEAD = 365;                   // how far ahead the website shows sessions
// ===== END OF SETTINGS =====

var MARKER = "--- Bookings (added by the website) ---";
var TITLE_SUFFIX = /\s*\((?:FULL \u00B7 )?\d+(?:\/\d+)? booked\)\s*$/i;

function doGet() {
  return ContentService.createTextOutput("The training booking script is running.");
}

function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents);
    var secret = PropertiesService.getScriptProperties().getProperty("BOOKING_SECRET");
    if (!secret) out = { ok: false, code: "setup", error: "BOOKING_SECRET is not set in Script properties" };
    else if (req.secret !== secret) out = { ok: false, code: "auth", error: "Wrong password" };
    else if (req.action === "sessions") out = listSessions();
    else if (req.action === "book") out = book(req);
    else out = { ok: false, code: "bad", error: "Unknown action" };
  } catch (err) {
    out = { ok: false, code: "error", error: String(err && err.message ? err.message : err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function getCalendar() {
  var id = PropertiesService.getScriptProperties().getProperty("CALENDAR_ID");
  var cal = id ? CalendarApp.getCalendarById(id) : CalendarApp.getCalendarsByName(CALENDAR_NAME)[0];
  if (!cal) throw new Error('Calendar "' + CALENDAR_NAME + '" was not found');
  return cal;
}

// ---------- Reading an event ----------

// Google sometimes stores descriptions as HTML; turn it into plain lines for reading
function plain(text) {
  return String(text || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function splitDescription(raw) {
  var i = raw.indexOf(MARKER);
  return i < 0 ? { own: raw, bookings: "" } : { own: raw.slice(0, i), bookings: raw.slice(i + MARKER.length) };
}

function readEvent(ev) {
  var parts = splitDescription(ev.getDescription() || "");
  var booked = 0;
  plain(parts.bookings).split("\n").forEach(function (line) {
    var m = line.match(/^\s*\u2022.*?\u00B7\s*(\d+)\s+(?:person|people)\b/i);
    if (m) booked += Number(m[1]);
  });
  var cap = plain(parts.own).match(/(?:capacity|places|spaces|spots|max(?:imum)?(?: people)?)\s*[:=-]?\s*(\d+)/i);
  return {
    title: ev.getTitle().replace(TITLE_SUFFIX, ""),
    booked: booked,
    capacity: cap ? Number(cap[1]) : null,
    parts: parts,
  };
}

// ---------- Actions ----------

function listSessions() {
  var cal = getCalendar();
  var tz = cal.getTimeZone();
  var now = new Date();
  var from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var to = new Date(from.getTime() + DAYS_AHEAD * 86400000);
  var fmt = function (d) { return Utilities.formatDate(d, tz, "yyyy-MM-dd'T'HH:mm"); };

  var sessions = cal.getEvents(from, to).map(function (ev) {
    var info = readEvent(ev);
    var allDay = ev.isAllDayEvent();
    var start = allDay ? ev.getAllDayStartDate() : ev.getStartTime();
    var end = allDay ? ev.getAllDayEndDate() : ev.getEndTime();
    return {
      id: ev.getId(),
      startMs: start.getTime(),
      start: fmt(start),
      end: fmt(end),
      allDay: allDay,
      training: info.title,
      place: ev.getLocation() || "",
      booked: info.booked,
      capacity: info.capacity,
    };
  }).filter(function (s) { return s.training; });

  return { ok: true, timeZone: tz, sessions: sessions };
}

function book(req) {
  var people = Math.max(1, Math.min(50, Math.floor(Number(req.people) || 1)));
  var name = clean(req.name, 100);
  if (!name) return { ok: false, code: "bad", error: "Name is missing" };

  var lock = LockService.getScriptLock(); // one booking at a time, so a session can't be overbooked
  lock.waitLock(30000);
  try {
    var cal = getCalendar();
    var startMs = Number(req.startMs);
    var ev = cal.getEvents(new Date(startMs), new Date(startMs + 60000)).filter(function (e) {
      var s = e.isAllDayEvent() ? e.getAllDayStartDate() : e.getStartTime();
      return e.getId() === req.id && s.getTime() === startMs;
    })[0];
    if (!ev) return { ok: false, code: "gone", error: "That session is no longer in the calendar" };

    var info = readEvent(ev);
    if (info.capacity !== null && info.booked + people > info.capacity) {
      return { ok: false, code: "full", spotsLeft: Math.max(0, info.capacity - info.booked), capacity: info.capacity };
    }

    var line = ["\u2022 " + name, people + (people === 1 ? " person" : " people"), clean(req.email, 120), clean(req.phone, 40), clean(req.org, 120)]
      .filter(String)
      .join(" \u00B7 ") + " \u00B7 booked " + Utilities.formatDate(new Date(), cal.getTimeZone(), "MMM d");

    var raw = ev.getDescription() || "";
    var isHtml = /<br|<\/?(p|div|b|i|a|span|ul|li)\b/i.test(raw);
    var nl = isHtml ? "<br>" : "\n";
    var hasMarker = raw.indexOf(MARKER) >= 0;
    var updated = hasMarker
      ? raw.replace(/(<br\s*\/?>|\s)*$/i, "") + nl + line
      : raw.replace(/(<br\s*\/?>|\s)*$/i, "") + (raw.trim() ? nl + nl : "") + MARKER + nl + line;
    ev.setDescription(updated);

    var booked = info.booked + people;
    var full = info.capacity !== null && booked >= info.capacity;
    var count = info.capacity !== null ? booked + "/" + info.capacity : String(booked);
    ev.setTitle(info.title + " (" + (full ? "FULL \u00B7 " : "") + count + " booked)");

    return { ok: true, booked: booked, capacity: info.capacity };
  } finally {
    lock.releaseLock();
  }
}

function clean(v, max) {
  return String(v || "").replace(/[\r\n\u2022\u00B7<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

// Run this once from the editor (select "testSetup" -> Run) to approve calendar access and check the setup.
function testSetup() {
  var cal = getCalendar();
  var list = listSessions().sessions;
  Logger.log('Found calendar "' + cal.getName() + '" with ' + list.length + " upcoming sessions.");
  list.slice(0, 5).forEach(function (s) {
    Logger.log(s.start + "  " + s.training + "  booked: " + s.booked + (s.capacity ? " of " + s.capacity : ""));
  });
  if (!PropertiesService.getScriptProperties().getProperty("BOOKING_SECRET")) {
    Logger.log("Reminder: add BOOKING_SECRET in Project Settings -> Script properties.");
  }
}
