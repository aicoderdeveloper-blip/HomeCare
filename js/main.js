// ---------- Mobile navigation ----------
const toggle = document.querySelector(".nav-toggle");
const nav = document.getElementById("site-nav");

function setMenu(open) {
  if (!nav || !toggle) return;
  nav.classList.toggle("open", open);
  toggle.setAttribute("aria-expanded", String(open));
  toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
}

if (toggle && nav) {
  toggle.addEventListener("click", () => setMenu(!nav.classList.contains("open")));
  nav.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => setMenu(false)));
}

// ---------- Footer year ----------
const year = document.getElementById("year");
if (year) year.textContent = new Date().getFullYear();

// ---------- "Get Started" pop-up (shared by every page) ----------
const GET_STARTED_MODAL = `
<dialog class="modal" id="get-started-modal" aria-labelledby="get-started-title">
  <div class="modal-head">
    <div>
      <h2 id="get-started-title">Get started</h2>
      <p>Tell us a little about who you're looking to support and we'll be in touch within one business day.</p>
    </div>
    <button type="button" class="modal-close" data-close-modal aria-label="Close">×</button>
  </div>
  <form class="contact-form" novalidate data-form-type="get-started" data-success="Your message was sent successfully. Someone from our team will reach out to you soon.">
    <div class="field">
      <label for="gs-name">Your name</label>
      <input id="gs-name" name="name" type="text" autocomplete="name" required>
    </div>
    <div class="field-row">
      <div class="field">
        <label for="gs-phone">Phone</label>
        <input id="gs-phone" name="phone" type="tel" autocomplete="tel" required>
      </div>
      <div class="field">
        <label for="gs-email">Email</label>
        <input id="gs-email" name="email" type="email" autocomplete="email" required>
      </div>
    </div>
    <div class="field-row">
      <div class="field">
        <label for="gs-role">I am a…</label>
        <select id="gs-role" name="role">
          <option>Family member</option>
          <option>Individual seeking support</option>
          <option>Guardian</option>
          <option>Service coordinator</option>
          <option>Other</option>
        </select>
      </div>
      <div class="field">
        <label for="gs-service">Service of interest</label>
        <select id="gs-service" name="service">
          <option>Not sure yet</option>
          <option>Residential Services (Shared Living)</option>
          <option>Community Participation Services (CPS)</option>
          <option>Respite</option>
          <option>Behavior Support</option>
          <option>Nursing Support</option>
        </select>
      </div>
    </div>
    <div class="field">
      <label for="gs-message">How can we help?</label>
      <textarea id="gs-message" name="message" rows="3"></textarea>
    </div>
    <button type="submit" class="btn btn-primary btn-block">Send</button>
    <p class="form-status" role="status" aria-live="polite"></p>
  </form>
</dialog>`;

if (!document.getElementById("get-started-modal")) {
  document.body.insertAdjacentHTML("beforeend", GET_STARTED_MODAL);
}

// Open: any element with data-open-modal="<dialog id>" (data-service pre-selects a service)
document.addEventListener("click", (e) => {
  const opener = e.target.closest("[data-open-modal]");
  if (opener) {
    e.preventDefault();
    const dialog = document.getElementById(opener.dataset.openModal);
    if (!dialog) return;
    const service = opener.dataset.service;
    const select = dialog.querySelector("select[name=service]");
    if (service && select) select.value = service;
    setMenu(false);
    dialog.showModal();
    return;
  }
  const closer = e.target.closest("[data-close-modal]");
  if (closer) closer.closest("dialog").close();
});

// Close when clicking the dark backdrop around a pop-up
document.querySelectorAll("dialog.modal").forEach((dialog) => {
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
});

// ---------- Contact-style forms ----------
// Each form is emailed through the Vercel function in api/send.js (see EMAIL-SETUP.md).
const SEND_URL = "/api/send";

function labelFor(form, field) {
  const label = form.querySelector(`label[for="${field.id}"]`);
  return (label ? label.textContent : field.name).replace(/\s*\(optional\)\s*/i, "").trim();
}

document.querySelectorAll(".contact-form").forEach((form) => {
  const status = form.querySelector(".form-status");
  const button = form.querySelector('button[type="submit"]');
  const buttonText = button.textContent;

  // Spam trap: hidden from people, bots tend to fill it in
  form.insertAdjacentHTML(
    "beforeend",
    '<div class="hp-field" aria-hidden="true"><label>Leave this empty<input name="website" type="text" tabindex="-1" autocomplete="off"></label></div>'
  );

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    let valid = true;

    form.querySelectorAll("[required]").forEach((field) => {
      const ok = field.value.trim() !== "" && field.checkValidity();
      field.classList.toggle("invalid", !ok);
      if (!ok) valid = false;
    });

    if (!valid) {
      status.textContent = "Please fill in your name, phone and a valid email.";
      status.className = "form-status error";
      return;
    }

    const fields = [...form.querySelectorAll("input[id], select[id], textarea[id]")].map((f) => [labelFor(form, f), f.value.trim()]);
    const email = form.querySelector('input[type="email"]');

    button.disabled = true;
    button.textContent = "Sending…";
    status.textContent = "";
    try {
      const res = await fetch(SEND_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: form.dataset.formType || "contact",
          fields,
          replyTo: email ? email.value.trim() : "",
          website: form.elements.website.value,
          // Training pop-up: which calendar session to book (set by training.js)
          session: form.dataset.session ? JSON.parse(form.dataset.session) : undefined,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const err = new Error(`HTTP ${res.status}`);
        if (data.code) err.detail = data; // e.g. the session filled up
        throw err;
      }
      const data = await res.json().catch(() => ({}));
      status.textContent = form.dataset.success || "Your message was sent successfully. Someone from our team will reach out to you soon.";
      status.className = "form-status success";
      form.dispatchEvent(new CustomEvent("form-sent", { detail: data }));
      form.reset();
    } catch (err) {
      status.textContent =
        err.detail && err.detail.error
          ? err.detail.error
          : "Sorry, your message couldn't be sent. Please try again, or call us at (555) 555-0123.";
      status.className = "form-status error";
      if (err.detail) form.dispatchEvent(new CustomEvent("form-refused", { detail: err.detail }));
    } finally {
      button.disabled = false;
      button.textContent = buttonText;
    }
  });
});
