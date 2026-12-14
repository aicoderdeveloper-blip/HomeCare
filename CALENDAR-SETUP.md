# Training dates from Google Calendar

The booking calendar on the Training page reads its dates from a Google Calendar.
The client adds a session in Google Calendar, and it appears on the website within about 5 minutes.
The function that does this is `api/sessions.js`.

## 1. Client: create the calendar (once)

1. Open https://calendar.google.com on a computer.
2. On the left, next to **Other calendars**, click **+** → **Create new calendar**.
3. Name it **Training sessions**, choose the correct **time zone**, and click **Create calendar**.

Use this calendar only for training sessions: everything in it is shown on the website.

## 2. Client: add sessions

Create an event in the **Training sessions** calendar for each session:

| Event field | What to put |
|---|---|
| **Title** | The training name, exactly as on the website (see the list below) |
| **Date and time** | When the session runs. Several events on the same day = several time choices |
| **Location** | Where it is, e.g. `Our office` or `Online (Zoom)` (optional) |

Training names (upper/lower case, extra spaces and "&" vs "and" don't matter):

- CPR & First Aid
- Medication Administration
- Person-Centered Support
- Health, Safety & Reporting
- Behavior Support Strategies
- Documentation & Privacy

A title that isn't in this list is added to the website's drop-down as a new training.

- **Repeating sessions** work (e.g. every Tuesday, or the 2nd Tuesday of each month).
- **Cancel one date:** delete just that occurrence ("This event") in Google Calendar.
- **Move one date:** edit just that occurrence.
- Past sessions disappear from the website automatically. Sessions up to 12 months ahead are shown.

## 3. Connect it to the website (once)

1. In Google Calendar, hover over **Training sessions** on the left → **⋮** → **Settings and sharing**.
2. Scroll to **Integrate calendar** and copy the **Secret address in iCal format**
   (it starts with `https://calendar.google.com/calendar/ical/` and ends with `basic.ics`).
   Treat it like a password: anyone with it can read the calendar.
3. In Vercel → the project → **Settings → Environment Variables**, add:

| Name | Value |
|---|---|
| `GOOGLE_CALENDAR_ICS_URL` | the secret address from step 2 |
| `BUSINESS_TIMEZONE` | optional; the client's time zone, e.g. `America/New_York` (default), `America/Chicago`, `America/Denver`, `America/Los_Angeles` |

4. Redeploy: **Deployments** → latest → **⋯ → Redeploy**.

## 4. Check it

Open `https://<your-site>/api/sessions` in a browser. You should see `"configured":true` and the sessions.
Then open the Training page → **Request training**: the dates are circled on the calendar.

If it shows `"configured":false`, the setting is missing or the site wasn't redeployed.
If you see an error, check Vercel → **Logs** for lines starting with `sessions:`; usually the secret
address was copied incompletely, or it was reset in Google Calendar (copy the new one into Vercel).

## Notes

- Changes can take up to about 5 minutes to appear (the website keeps a short copy to stay fast).
- Bookings are not counted against seats; each request arrives by email and the client confirms it.
- Until the calendar is connected, the website uses the backup list at the top of `js/training.js`
  (empty by default, so every training shows "Suggest a date").

---

**Next:** to record bookings in the calendar and show "places left" on the website, follow `BOOKINGS-SETUP.md`.
