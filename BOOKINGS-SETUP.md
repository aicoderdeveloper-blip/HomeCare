# Training bookings in Google Calendar

Once this is set up, booking a session on the website does three things:

- Adds the person to that session in the **Training sessions** Google Calendar.
  - The title shows the count, e.g. `CPR & First Aid (3 booked)`.
  - The description lists who booked, with their email, phone and number of people.
- Shows the count on the website: "3 booked", or "7 of 10 places left" when the session has a limit. Full sessions can't be picked.
- Sends the booking email, the same as before.

It uses a small Google Apps Script that runs in the client's own Google account. It takes about 10 minutes and doesn't need Google Cloud, a credit card or any coding.

> Do this while signed in to the Google account that owns the **Training sessions** calendar.

---

## 1. Create the script

1. Go to **script.google.com** and click **New project**.
2. Click **Untitled project** at the top and rename it **Training bookings**.
3. Delete everything in the code box.
4. Open `google-apps-script/bookings.gs` from the website files, copy all of it, and paste it into the code box.
5. Click **Save** (the disk icon).

If your calendar isn't named exactly **Training sessions**, change that name on the line `var CALENDAR_NAME = "Training sessions";` before saving.

## 2. Choose a password

1. In the script editor, click **Project Settings** (the gear icon on the left).
2. Scroll to **Script properties**, then click **Add script property**.
   - **Property:** `BOOKING_SECRET`
   - **Value:** a long password you make up, at least 20 letters and numbers, e.g. from a password manager. You will paste the same value into Vercel in step 5.
3. Click **Save script properties**.

Keep this password private. Don't email it or put it in the website files.

## 3. Allow the script to use the calendar

1. Go back to the **Editor** (the `< >` icon).
2. In the menu next to **Debug** at the top, choose **testSetup**, then click **Run**.
3. Google asks for permission. Click **Review permissions** and choose the account.
4. Google shows **"Google hasn't verified this app"**. This is normal for your own scripts. Click **Advanced**, then **Go to Training bookings (unsafe)**, then **Allow**.
5. The log at the bottom should say something like:
   `Found calendar "Training sessions" with 6 upcoming sessions.`

If it says the calendar was not found, check the calendar's name (step 1).

## 4. Publish it as a web app

1. Click **Deploy → New deployment**.
2. Click the gear next to **Select type** and choose **Web app**.
3. Set these options:
   - **Description:** Training bookings
   - **Execute as:** Me
   - **Who has access:** **Anyone**
     The website needs this to reach the script. The password from step 2 still protects it, and the script ignores anything sent without that password.
4. Click **Deploy**, then copy the **Web app URL**. It looks like `https://script.google.com/macros/s/…/exec`.

## 5. Connect it to the website (Vercel)

1. In Vercel, open the project, go to **Settings → Environment Variables**, and add both of these:

   | Name | Value |
   |---|---|
   | `BOOKING_SCRIPT_URL` | the Web app URL from step 4 |
   | `BOOKING_SECRET` | the same password as step 2 |

2. Go to **Deployments**, click **⋯** on the top deployment, then **Redeploy**.

Keep `GOOGLE_CALENDAR_ICS_URL` as it is. It is the backup the website uses if the script can't be reached.

## 6. Check it

1. Open `https://<your-site>/api/sessions`. It should start with `{"configured":true,"bookings":true,...`, and each session should show `"booked"`.
   - If it doesn't say `"bookings":true`, the website is still using the backup. Vercel → **Logs** will show a line starting `sessions: booking script failed`, with the reason.
2. Make a test booking on the Training page, then check Google Calendar:
   - The session's title shows `(1 booked)`.
   - The description has your line under **Bookings (added by the website)**.
   - **For a repeating session, check that the other weeks were not changed.** Only the booked date should change.
3. Delete your test line from the description and remove `(1 booked)` from the title.

---

## Day to day

- **Limit the places on a session.** Add a line like `Capacity: 10` to the event's description. The website then shows "places left", and when the session is full:
  - it marks it **Full** and stops taking bookings;
  - the title changes to `(FULL · 10/10 booked)`.
- **Cancel a booking.** Delete that person's line from the event's description. The website's numbers update straight away. The count in the title updates at the next booking, or you can fix it by hand.
- **Edit your own text in the description.** Only the part above the `--- Bookings (added by the website) ---` line. Keep that line in place.
- **Who sees booked names?** Only people with access to the calendar. Website visitors see just the count.
- **If something goes wrong** (the script is down, or the password doesn't match), bookings still arrive by email. The email then says *"Not added automatically… Please add this person by hand."*

## Changing the script later

After editing the code:

1. Click **Deploy → Manage deployments**, then the pencil icon.
2. Set **Version** to **New version** and click **Deploy**.

The web address stays the same, so nothing needs changing in Vercel.
