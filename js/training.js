/* Request training pop-up: step 1 picks a training, a date on the calendar and a time; step 2 collects contact details.
   The form is sent by main.js (same as the other forms), so the chosen slot arrives in the client's email.

   Where the sessions come from:
   1. The client's Google Calendar, read by api/sessions.js (see CALENDAR-SETUP.md). This is the normal way.
      With the booking script connected (BOOKINGS-SETUP.md) each session also has booked/capacity numbers,
      and sending the form books the place in the calendar.
   2. If the calendar isn't connected yet, the backup list below is used instead.

   ===== BACKUP LIST (only used when Google Calendar is not connected) =====
   One line per session; several lines with the same date give several times that day. Dates are YYYY-MM-DD.
   Example:
   { training: "CPR & First Aid", date: "2027-01-12", time: "9:00 AM – 1:00 PM", place: "Our office" }, */
const TRAINING_SESSIONS = [];

// Trainings shown in the drop-down, in this order
const TRAININGS = [
  "CPR & First Aid",
  "Medication Administration",
  "Person-Centered Support",
  "Health, Safety & Reporting",
  "Behavior Support Strategies",
  "Documentation & Privacy",
  "Something else",
];
// ===== END OF SETTINGS =====

(() => {
  const dialog = document.getElementById("training-modal");
  if (!dialog) return;
  const form = dialog.querySelector(".training-form");
  const select = form.querySelector("#t-training");
  const list = form.querySelector("#slot-list");
  const dateWrap = form.querySelector("#t-date-wrap");
  const slotField = form.querySelector("#t-slot");
  const stepError = form.querySelector("#t-step-error");
  const steps = form.querySelectorAll(".step");
  const stepLabels = form.querySelectorAll(".booking-steps li");
  const OTHER = "other";

  const parseDate = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dateText = (iso) =>
    parseDate(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });

  // Calendar titles are matched forgivingly: "cpr and first aid" = "CPR & First Aid"
  const norm = (t) => String(t).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

  let allSessions = TRAINING_SESSIONS;
  let loading = true;

  const upcoming = (training) =>
    allSessions.filter((s) => norm(s.training) === norm(training) && parseDate(s.date) >= today).sort((a, b) =>
      a.date.localeCompare(b.date)
    );

  TRAININGS.forEach((t) => select.add(new Option(t, t)));

  function el(tag, attrs = {}, text = "") {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
    if (text) node.textContent = text;
    return node;
  }

  // ----- Calendar -----
  const cal = form.querySelector("#cal");
  const calTitle = form.querySelector("#cal-title");
  const calGrid = form.querySelector("#cal-grid");
  const prevBtn = form.querySelector("#cal-prev");
  const nextBtn = form.querySelector("#cal-next");
  const timesBox = form.querySelector("#slot-times");
  const timesTitle = form.querySelector("#slot-times-title");
  const emptyMsg = form.querySelector("#slot-empty");
  const otherInput = form.querySelector('input[name=slot_choice][value="other"]');
  const otherText = form.querySelector("#slot-other-text");
  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const pad = (n) => String(n).padStart(2, "0");
  const isoOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
  const firstOfMonth = (date) => new Date(date.getFullYear(), date.getMonth(), 1);

  const isFull = (s) => s.spotsLeft === 0;
  function bookingText(s) {
    if (typeof s.booked !== "number") return "";
    if (s.capacity) return isFull(s) ? "Full" : `${s.spotsLeft} of ${s.capacity} places left`;
    return s.booked ? `${s.booked} booked` : "Be the first to book";
  }

  let sessions = [];
  let viewMonth = firstOfMonth(today);
  let selectedDate = null;

  function renderCalendar() {
    const y = viewMonth.getFullYear();
    const m = viewMonth.getMonth();
    const available = new Set(sessions.map((s) => s.date));
    calTitle.textContent = viewMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });

    calGrid.replaceChildren(...WEEKDAYS.map((d) => el("span", { class: "cal-weekday", "aria-hidden": "true" }, d)));
    for (let i = 0; i < viewMonth.getDay(); i++) calGrid.append(el("span", { class: "cal-blank" }));
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = isoOf(y, m, d);
      if (available.has(iso)) {
        const allFull = sessions.filter((s) => s.date === iso).every(isFull);
        const btn = el("button", {
          type: "button",
          class: "cal-day has-session" + (allFull ? " is-full" : "") + (iso === selectedDate ? " is-selected" : ""),
          "data-date": iso,
          "aria-pressed": String(iso === selectedDate),
          "aria-label": `${dateText(iso)}, ${allFull ? "fully booked" : "sessions available"}`,
        }, String(d));
        calGrid.append(btn);
      } else {
        const past = parseDate(iso) < today;
        calGrid.append(el("span", { class: "cal-day" + (past ? " is-past" : "") }, String(d)));
      }
    }

    // Arrows: from this month up to the month of the last session
    const last = sessions.length ? firstOfMonth(parseDate(sessions[sessions.length - 1].date)) : firstOfMonth(today);
    prevBtn.disabled = viewMonth <= firstOfMonth(today);
    nextBtn.disabled = viewMonth >= last;
  }

  function renderTimes() {
    list.replaceChildren();
    const todays = sessions.filter((s) => s.date === selectedDate);
    timesBox.hidden = !todays.length;
    if (!todays.length) return;
    timesTitle.textContent = `Times on ${dateText(selectedDate)}`;
    todays.forEach((s) => {
      const full = isFull(s);
      const label = el("label", { class: "slot" + (full ? " is-full" : "") });
      const input = el("input", {
        type: "radio",
        name: "slot_choice",
        value: [dateText(s.date), s.time, s.place].filter(Boolean).join(" · "),
      });
      if (s.id) {
        input.dataset.id = s.id;
        input.dataset.startMs = String(s.startMs);
      }
      if (s.capacity) input.dataset.spotsLeft = String(s.spotsLeft);
      input.disabled = full;
      const body = el("span", { class: "slot-body" });
      body.append(el("strong", {}, s.time), el("span", { class: "slot-place" }, s.place));
      const note = bookingText(s);
      if (note) body.append(el("span", { class: "slot-count" + (full ? " is-full" : "") }, note));
      label.append(input, body);
      list.append(label);
    });
    const open = list.querySelectorAll("input:not(:disabled)");
    if (open.length === 1 && todays.length === 1) open[0].checked = true;
  }

  function renderSlots() {
    if (loading) {
      sessions = [];
      selectedDate = null;
      cal.hidden = true;
      timesBox.hidden = true;
      emptyMsg.hidden = false;
      emptyMsg.textContent = "Loading available dates…";
      return;
    }
    sessions = upcoming(select.value);
    selectedDate = null;
    viewMonth = sessions.length ? firstOfMonth(parseDate(sessions[0].date)) : firstOfMonth(today);
    cal.hidden = !sessions.length;
    emptyMsg.hidden = !!sessions.length;
    emptyMsg.textContent =
      select.value === "Something else"
        ? "Tell us what you need and when suits you, and we'll arrange it."
        : "No dates are scheduled for this training yet. Tell us when suits you and we'll arrange one.";
    otherText.textContent = sessions.length ? "None of these dates work for me" : "Suggest a date";
    otherInput.checked = !sessions.length;
    dateWrap.hidden = !otherInput.checked;
    stepError.textContent = "";
    renderCalendar();
    renderTimes();
  }

  calGrid.addEventListener("click", (e) => {
    const day = e.target.closest(".cal-day.has-session");
    if (!day) return;
    selectedDate = day.dataset.date;
    otherInput.checked = false;
    dateWrap.hidden = true;
    stepError.textContent = "";
    renderCalendar();
    renderTimes();
    const picked = calGrid.querySelector(".is-selected");
    if (picked) picked.focus();
  });
  prevBtn.addEventListener("click", () => {
    viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1);
    renderCalendar();
  });
  nextBtn.addEventListener("click", () => {
    viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1);
    renderCalendar();
  });
  otherInput.addEventListener("change", () => {
    if (!otherInput.checked) return;
    selectedDate = null;
    renderCalendar();
    renderTimes();
  });

  function showStep(n) {
    steps.forEach((s) => (s.hidden = s.dataset.step !== String(n)));
    stepLabels.forEach((li, i) => li.classList.toggle("is-current", i === n - 1));
    const first = steps[n - 1].querySelector("select, input:not([type=hidden]), textarea");
    if (first) first.focus();
  }

  select.addEventListener("change", renderSlots);
  form.querySelector(".slot-picker").addEventListener("change", () => {
    const chosen = form.querySelector("input[name=slot_choice]:checked");
    dateWrap.hidden = !(chosen && chosen.value === OTHER);
    stepError.textContent = "";
  });

  form.querySelector("#t-next").addEventListener("click", () => {
    const chosen = form.querySelector("input[name=slot_choice]:checked");
    if (!chosen) {
      stepError.textContent = "Please pick a date and a time, or choose “None of these dates work for me”.";
      return;
    }
    const preferred = form.querySelector("#t-date").value;
    const people = form.querySelector("#t-people");
    people.removeAttribute("max");
    if (chosen.dataset.id) {
      form.dataset.session = JSON.stringify({ id: chosen.dataset.id, startMs: Number(chosen.dataset.startMs) });
      if (chosen.dataset.spotsLeft) people.max = chosen.dataset.spotsLeft;
    } else {
      delete form.dataset.session;
    }
    if (chosen.value === OTHER) {
      slotField.value = preferred ? `None of the listed dates – prefers ${dateText(preferred)}` : "None of the listed dates – please suggest one";
    } else {
      form.querySelector("#t-date").value = "";
      slotField.value = chosen.value;
    }
    form.querySelector("#t-summary-training").textContent = select.value;
    const left = chosen.dataset.spotsLeft ? ` (${chosen.dataset.spotsLeft} ${chosen.dataset.spotsLeft === "1" ? "place" : "places"} left)` : "";
    form.querySelector("#t-summary-slot").textContent = chosen.value === OTHER ? "We'll contact you to find a time" : chosen.value + left;
    showStep(2);
  });

  form.querySelector("#t-back").addEventListener("click", () => showStep(1));

  // Opening the pop-up: start at step 1, pre-select the training if the button names one
  document.addEventListener("click", (e) => {
    const opener = e.target.closest('[data-open-modal="training-modal"]');
    if (!opener) return;
    const status = form.querySelector(".form-status");
    if (status.classList.contains("success")) {
      status.textContent = "";
      status.className = "form-status";
    }
    if (opener.dataset.training && TRAININGS.includes(opener.dataset.training)) select.value = opener.dataset.training;
    renderSlots();
    showStep(1);
  });

  // After a successful send main.js resets the form; rebuild the slots for next time
  form.addEventListener("reset", () => {
    delete form.dataset.session;
    setTimeout(renderSlots);
  });

  // Booked: say so, and refresh the numbers
  form.addEventListener("form-sent", (e) => {
    if (e.detail && e.detail.booked) {
      const status = form.querySelector(".form-status");
      status.textContent = "Your booking was sent successfully and your place is reserved. Someone from our team will reach out to you soon.";
    }
    loadSessions(true);
  });

  // The session filled up (or changed) while they were typing: back to step 1 with fresh dates
  form.addEventListener("form-refused", async (e) => {
    const code = e.detail && e.detail.code;
    if (code !== "full" && code !== "gone") return;
    const message = e.detail.error;
    const training = select.value;
    await loadSessions(true);
    select.value = training;
    renderSlots();
    showStep(1);
    stepError.textContent = message;
    const status = form.querySelector(".form-status");
    status.textContent = "";
    status.className = "form-status";
  });

  // Load the sessions from Google Calendar (through api/sessions.js)
  async function loadSessions(fresh = false) {
    try {
      const res = await fetch(fresh ? `/api/sessions?fresh=${Date.now()}` : "/api/sessions", { headers: { Accept: "application/json" } });
      const data = res.ok ? await res.json() : null;
      if (data && data.configured && Array.isArray(data.sessions)) {
        allSessions = data.sessions;
        // A training in the calendar that isn't in the drop-down yet gets added (before "Something else")
        const known = new Set([...select.options].map((o) => norm(o.value)));
        const extra = [...new Set(data.sessions.map((s) => s.training))].filter((t) => !known.has(norm(t)));
        extra.forEach((t) => {
          known.add(norm(t));
          select.add(new Option(t, t), select.options[select.options.length - 1]);
        });
      }
    } catch (err) {
      // Offline, or the page was opened as a file: keep the backup list
    }
    const firstLoad = loading;
    loading = false;
    if (firstLoad ? !dialog.open || !selectedDate : !dialog.open) renderSlots();
  }

  renderSlots();
  loadSessions();
})();
