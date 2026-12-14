// Talks to the Google Apps Script in google-apps-script/bookings.gs (see BOOKINGS-SETUP.md).
// Files starting with "_" are helpers, not web addresses, on Vercel.
//
// Settings (Vercel → Settings → Environment Variables):
//   BOOKING_SCRIPT_URL  the script's Web app address (ends in /exec)
//   BOOKING_SECRET      the same password saved in the script's Script properties

function scriptSettings() {
  const url = (process.env.BOOKING_SCRIPT_URL || "").trim().replace(/^["']+|["']+$/g, "").trim();
  const secret = (process.env.BOOKING_SECRET || "").trim();
  return url && secret ? { url, secret } : null;
}

// Returns the script's JSON answer, or throws an Error whose message is safe to log (no secrets)
async function callScript(action, data = {}) {
  const settings = scriptSettings();
  if (!settings) throw new Error("booking script is not configured");
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/i.test(settings.url)) {
    throw new Error("BOOKING_SCRIPT_URL should look like https://script.google.com/macros/s/…/exec (the Web app address)");
  }
  let r;
  try {
    r = await fetch(settings.url, {
      method: "POST",
      // text/plain keeps Google from rejecting the request; the script reads it as JSON
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...data, action, secret: settings.secret }),
      redirect: "follow",
      signal: AbortSignal.timeout(25000),
    });
  } catch (err) {
    throw new Error(`booking script could not be reached (${err.name === "TimeoutError" ? "timed out" : err.message})`);
  }
  const text = await r.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    // Name the page Google sent (its title and host only: no addresses, keys or passwords)
    let host = "";
    try {
      host = new URL(r.url).hostname;
    } catch {}
    const title = ((text.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || "").trim().slice(0, 100);
    const error = (text.match(/(Script function not found[^<]*|Exception:[^<]{0,150}|TypeError:[^<]{0,150}|ReferenceError:[^<]{0,150})/i) || [])[1];
    let hint = 'check the deployment is a Web app with "Who has access: Anyone"';
    if (/accounts\.google\.com/i.test(host) || /sign in/i.test(title)) {
      hint = 'Google asked for a sign-in: set "Who has access" to "Anyone" (not "Anyone with Google account"), then Deploy a New version';
    } else if (error && /^Script function not found/i.test(error)) {
      hint = "the deployed version has no code: paste the script, Save, then Deploy → Manage deployments → New version";
    } else if (error) {
      hint = "the script stopped with this error: run testSetup in the editor to see it";
    }
    throw new Error(
      `booking script answered ${r.status} from ${host || "unknown host"} with a web page${title ? ` titled "${title}"` : ""}${
        error ? ` saying "${error.trim()}"` : ""
      } instead of data: ${hint}`
    );
  }
  if (!json.ok && (json.code === "auth" || json.code === "setup" || json.code === "error" || json.code === "bad")) {
    throw new Error(
      json.code === "auth"
        ? "BOOKING_SECRET in Vercel doesn't match BOOKING_SECRET in the script's Script properties"
        : `booking script error: ${json.error}`
    );
  }
  return json;
}

module.exports = { scriptSettings, callScript };
