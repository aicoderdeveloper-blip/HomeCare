// Vercel serverless function: reads the client's Google Calendar ("Training sessions") and returns
// upcoming sessions for the booking calendar on training.html. See CALENDAR-SETUP.md.
//
// Settings (Vercel → Settings → Environment Variables):
//   GOOGLE_CALENDAR_ICS_URL  the calendar's "Secret address in iCal format" (keep it private)
//   BUSINESS_TIMEZONE        optional, e.g. "America/New_York" (default). Used for times sent in UTC.
//
// Each calendar event = one session: title = training name, location = place.
// Repeating events, deleted occurrences and edited single occurrences are supported.

//
// With the booking script connected (BOOKING_SCRIPT_URL + BOOKING_SECRET, see BOOKINGS-SETUP.md) the sessions
// are read through the script instead, so each one also says how many people are booked and how many places
// it has. If the script can't be reached, the iCal address above is used as a backup (without the numbers).

const { scriptSettings, callScript } = require("./_bookings");

const HORIZON_DAYS = 365; // how far ahead to show sessions
const MAX_SESSIONS = 500;

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  let scriptReason = "";
  if (scriptSettings()) {
    try {
      const data = await callScript("sessions");
      const sessions = scriptToSessions(data.sessions || []);
      // Short cache: booking numbers should stay close to live
      res.setHeader("Cache-Control", "s-maxage=15, stale-while-revalidate=60");
      return res.status(200).json({ configured: true, bookings: true, sessions });
    } catch (err) {
      scriptReason = err.message;
      console.error("sessions: booking script failed, using the iCal address instead:", scriptReason);
    }
  }
  // Forgive common copy-paste slips: spaces, quotes, webcal:// instead of https://
  const url = (process.env.GOOGLE_CALENDAR_ICS_URL || "")
    .trim()
    .replace(/^["']+|["']+$/g, "")
    .trim()
    .replace(/^webcals?:\/\//i, "https://");
  if (!url) {
    if (scriptReason) {
      return res.status(502).json({ configured: true, error: "Could not load the training calendar", reason: scriptReason });
    }
    // Not connected yet: the page falls back to the list in js/training.js
    return res.status(200).json({ configured: false, sessions: [] });
  }
  const tz = process.env.BUSINESS_TIMEZONE || "America/New_York";

  // The reasons below never include the address itself (it is a secret)
  const fail = (reason) => {
    console.error("sessions: could not read calendar:", reason);
    return res.status(502).json({ configured: true, error: "Could not load the training calendar", reason });
  };

  if (!/^https:\/\//i.test(url)) {
    return fail("GOOGLE_CALENDAR_ICS_URL is not a web address. Copy the 'Secret address in iCal format' again.");
  }
  if (!/\.ics(\?|$)/i.test(url)) {
    return fail(
      "GOOGLE_CALENDAR_ICS_URL does not end in .ics. It looks like a different link was copied: use the 'Secret address in iCal format' under Integrate calendar."
    );
  }
  if (/calendar\.google\.com/i.test(url) && !/\/private-[^/]+\//i.test(url) && /\/public\//i.test(url)) {
    return fail(
      "This is the calendar's PUBLIC address, which only works if the calendar is public. Copy the 'Secret address in iCal format' instead."
    );
  }

  let response;
  try {
    response = await fetch(url, { headers: { Accept: "text/calendar" }, redirect: "follow" });
  } catch (err) {
    return fail(`The calendar address could not be reached (${err.message}).`);
  }
  if (response.status === 404 || response.status === 403 || response.status === 401) {
    return fail(
      `Google answered ${response.status}: the address is wrong, incomplete, or was reset. Copy the 'Secret address in iCal format' again and paste it into Vercel, then redeploy.`
    );
  }
  if (!response.ok) return fail(`The calendar server answered ${response.status}. Try again in a few minutes.`);

  try {
    const ics = await response.text();
    if (!ics.includes("BEGIN:VCALENDAR")) {
      return fail("The address didn't return a calendar file. Use the 'Secret address in iCal format' (ends in basic.ics).");
    }
    const sessions = icsToSessions(ics, tz, new Date());
    // Say why booking numbers are missing (never includes the address or password)
    const bookingsProblem = scriptReason || "BOOKING_SCRIPT_URL and BOOKING_SECRET are not both set in Vercel (or the site wasn't redeployed after adding them)";
    res.setHeader("Cache-Control", scriptReason ? "s-maxage=30" : "s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json({ configured: true, bookings: false, bookingsProblem, sessions });
  } catch (err) {
    return fail(`The calendar file could not be read (${err.message}).`);
  }
};

// ---------- Sessions from the booking script ----------

// The script adds "(3 booked)", "(7/10 booked)" or "(FULL · 10/10 booked)" to event titles
const BOOKED_SUFFIX = /\s*\((?:FULL · )?\d+(?:\/\d+)? booked\)\s*$/i;

function clockText(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

function scriptToSessions(list) {
  return list
    .filter((s) => s && s.training && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s.start || ""))
    .map((s) => {
      const capacity = Number.isFinite(s.capacity) && s.capacity > 0 ? s.capacity : null;
      const booked = Math.max(0, Number(s.booked) || 0);
      return {
        training: String(s.training).replace(BOOKED_SUFFIX, ""),
        date: s.start.slice(0, 10),
        time: s.allDay ? "All day" : `${clockText(s.start.slice(11))} – ${clockText(String(s.end || s.start).slice(11))}`,
        place: s.place || "",
        id: String(s.id),
        startMs: Number(s.startMs),
        booked,
        capacity,
        spotsLeft: capacity === null ? null : Math.max(0, capacity - booked),
      };
    })
    .sort((a, b) => a.startMs - b.startMs)
    .slice(0, MAX_SESSIONS);
}

// ---------- iCal parsing ----------

function unfold(text) {
  return text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
}

function unescapeText(v) {
  return v.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();
}

function parseEvents(ics) {
  const events = [];
  let cur = null;
  for (const line of unfold(ics).split("\n")) {
    if (line === "BEGIN:VEVENT") { cur = { props: {}, exdates: [] }; continue; }
    if (line === "END:VEVENT") { if (cur) events.push(cur); cur = null; continue; }
    if (!cur) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const [name, ...paramParts] = line.slice(0, colon).split(";");
    const params = {};
    paramParts.forEach((p) => { const [k, v] = p.split("="); params[k.toUpperCase()] = (v || "").replace(/"/g, ""); });
    const prop = { value: line.slice(colon + 1), params };
    const key = name.toUpperCase();
    if (key === "EXDATE") cur.exdates.push(...prop.value.split(",").map((v) => ({ value: v, params })));
    else cur.props[key] = prop;
  }
  return events;
}

// Wall-clock times are kept as "fake UTC" Date objects in the business time zone,
// so date maths never shifts across daylight-saving changes.
function wallFromUtc(date, tz) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(date).map((p) => [p.type, p.value])
  );
  return new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute));
}

function parseIcsDate(prop, tz) {
  if (!prop) return null;
  const v = prop.value.trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, hh, mm, , z] = m;
  if (hh === undefined) return { date: new Date(Date.UTC(+y, +mo - 1, +d)), allDay: true };
  const utc = new Date(Date.UTC(+y, +mo - 1, +d, +hh, +mm));
  // A time with Z is UTC: convert to the business time zone. A time with TZID (Google's normal
  // format) is already wall-clock time in the calendar's zone.
  return { date: z ? wallFromUtc(utc, tz) : utc, allDay: false };
}

function parseDuration(v) {
  const m = (v || "").match(/^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  const [, w, d, h, mi] = m.map((x) => +x || 0);
  return (((w * 7 + d) * 24 + h) * 60 + mi) * 60000;
}

const DAY = 86400000;
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const keyOf = (d) => d.toISOString().slice(0, 16);
const addDays = (d, n) => new Date(d.getTime() + n * DAY);

function parseRule(value) {
  return Object.fromEntries(value.split(";").map((p) => p.split("=")).map(([k, v]) => [k.toUpperCase(), v]));
}

// nth weekday of a month: n = 1..5 or -1..-5
function nthWeekday(y, m, weekday, n) {
  if (n > 0) {
    const first = new Date(Date.UTC(y, m, 1));
    const day = 1 + ((weekday - first.getUTCDay() + 7) % 7) + (n - 1) * 7;
    return day <= new Date(Date.UTC(y, m + 1, 0)).getUTCDate() ? day : null;
  }
  const last = new Date(Date.UTC(y, m + 1, 0));
  const day = last.getUTCDate() - ((last.getUTCDay() - weekday + 7) % 7) + (n + 1) * 7;
  return day >= 1 ? day : null;
}

function expand(start, rruleValue, until, tz) {
  const rule = parseRule(rruleValue);
  const freq = rule.FREQ;
  const interval = Math.max(1, +rule.INTERVAL || 1);
  const count = rule.COUNT ? +rule.COUNT : Infinity;
  let ruleUntil = rule.UNTIL ? parseIcsDate({ value: rule.UNTIL }, tz) : null;
  ruleUntil = ruleUntil ? (ruleUntil.allDay ? addDays(ruleUntil.date, 1).getTime() - 1 : ruleUntil.date.getTime()) : Infinity;
  const end = Math.min(until.getTime(), ruleUntil);
  const hh = start.getUTCHours(), mm = start.getUTCMinutes();
  const byDay = (rule.BYDAY || "").split(",").filter(Boolean).map((t) => {
    const m = t.match(/^([+-]?\d+)?([A-Z]{2})$/);
    return m ? { n: m[1] ? +m[1] : 0, wd: WEEKDAYS.indexOf(m[2]) } : null;
  }).filter((x) => x && x.wd >= 0);
  const byMonthDay = (rule.BYMONTHDAY || "").split(",").filter(Boolean).map(Number);
  const at = (y, m, d) => new Date(Date.UTC(y, m, d, hh, mm));

  const out = [];
  let produced = 0;
  for (let period = 0; period < 5000; period++) {
    let candidates = [];
    if (freq === "DAILY") {
      candidates = [addDays(start, period * interval)];
    } else if (freq === "WEEKLY") {
      const weekStart = addDays(start, period * interval * 7 - ((start.getUTCDay() + 6) % 7)); // Monday
      const days = byDay.length ? byDay.map((b) => b.wd) : [start.getUTCDay()];
      candidates = days.map((wd) => addDays(weekStart, (wd + 6) % 7));
    } else if (freq === "MONTHLY") {
      const base = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + period * interval, 1));
      const y = base.getUTCFullYear(), m = base.getUTCMonth();
      const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      if (byDay.length) {
        byDay.forEach((b) => {
          if (b.n) { const d = nthWeekday(y, m, b.wd, b.n); if (d) candidates.push(at(y, m, d)); }
          else for (let d = 1; d <= lastDay; d++) if (new Date(Date.UTC(y, m, d)).getUTCDay() === b.wd) candidates.push(at(y, m, d));
        });
      } else {
        (byMonthDay.length ? byMonthDay : [start.getUTCDate()]).forEach((d) => {
          const day = d < 0 ? lastDay + d + 1 : d;
          if (day >= 1 && day <= lastDay) candidates.push(at(y, m, day));
        });
      }
    } else if (freq === "YEARLY") {
      const y = start.getUTCFullYear() + period * interval;
      const d = at(y, start.getUTCMonth(), start.getUTCDate());
      if (d.getUTCMonth() === start.getUTCMonth()) candidates = [d];
    } else {
      return [start]; // unsupported rule: show the first session only
    }
    candidates.sort((a, b) => a - b);
    let pastEnd = false;
    for (const c of candidates) {
      if (c < start) continue;
      if (c.getTime() > end || produced >= count) { pastEnd = true; break; }
      out.push(c);
      produced++;
    }
    if (pastEnd || produced >= count) break;
    if (candidates.length && candidates[0].getTime() > end) break;
  }
  return out;
}

function fmtTime(d) {
  let h = d.getUTCHours();
  const m = String(d.getUTCMinutes()).padStart(2, "0");
  const ap = h < 12 ? "AM" : "PM";
  h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
}

function icsToSessions(ics, tz, now) {
  const today = wallFromUtc(now, tz);
  today.setUTCHours(0, 0, 0, 0);
  const horizon = addDays(today, HORIZON_DAYS);
  const events = parseEvents(ics);

  // Edited or cancelled single occurrences of repeating events
  const overrides = new Map(); // uid -> Map(key -> event)
  events.filter((e) => e.props["RECURRENCE-ID"]).forEach((e) => {
    const uid = (e.props.UID || {}).value;
    const rid = parseIcsDate(e.props["RECURRENCE-ID"], tz);
    if (!uid || !rid) return;
    if (!overrides.has(uid)) overrides.set(uid, new Map());
    overrides.get(uid).set(rid.allDay ? keyOf(rid.date).slice(0, 10) : keyOf(rid.date), e);
  });

  const occurrences = [];
  const pushOccurrence = (e, startInfo) => {
    const s = startInfo.date;
    const title = unescapeText((e.props.SUMMARY || {}).value || "").replace(BOOKED_SUFFIX, "");
    if (!title || ((e.props.STATUS || {}).value || "").toUpperCase() === "CANCELLED") return;
    const endInfo = parseIcsDate(e.props.DTEND, tz);
    const baseStart = parseIcsDate(e.props.DTSTART, tz);
    const duration = endInfo && baseStart ? endInfo.date - baseStart.date : parseDuration((e.props.DURATION || {}).value);
    const finish = new Date(s.getTime() + duration);
    occurrences.push({
      training: title,
      date: keyOf(s).slice(0, 10),
      time: startInfo.allDay ? "All day" : `${fmtTime(s)} – ${fmtTime(finish)}`,
      place: unescapeText((e.props.LOCATION || {}).value || ""),
      sort: s.getTime(),
    });
  };

  events.forEach((e) => {
    if (e.props["RECURRENCE-ID"]) {
      const start = parseIcsDate(e.props.DTSTART, tz);
      if (start) pushOccurrence(e, start);
      return;
    }
    const start = parseIcsDate(e.props.DTSTART, tz);
    if (!start) return;
    if (!e.props.RRULE) return pushOccurrence(e, start);

    const uid = (e.props.UID || {}).value;
    const excluded = new Set(
      e.exdates.map((x) => parseIcsDate(x, tz)).filter(Boolean).map((x) => (x.allDay ? keyOf(x.date).slice(0, 10) : keyOf(x.date)))
    );
    const edited = overrides.get(uid) || new Map();
    expand(start.date, e.props.RRULE.value, horizon, tz).forEach((d) => {
      const k = keyOf(d);
      if (excluded.has(k) || excluded.has(k.slice(0, 10))) return;
      if (edited.has(k) || edited.has(k.slice(0, 10))) return; // the edited copy is listed on its own
      pushOccurrence(e, { date: d, allDay: start.allDay });
    });
  });

  const todayKey = keyOf(today).slice(0, 10);
  const horizonKey = keyOf(horizon).slice(0, 10);
  return occurrences
    .filter((o) => o.date >= todayKey && o.date <= horizonKey)
    .sort((a, b) => a.sort - b.sort)
    .slice(0, MAX_SESSIONS)
    .map(({ sort, ...o }) => o);
}

module.exports.icsToSessions = icsToSessions;
module.exports.scriptToSessions = scriptToSessions;
