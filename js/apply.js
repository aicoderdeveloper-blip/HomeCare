// Employment application: e-signature pad, PDF generation and submission.

const APPLY_CONFIG = {
  orgName: "Hope Beyond Care",
  // The Vercel function (api/send.js) that emails the application PDF and resume via Resend.
  submitUrl: "/api/send",
  // Vercel limits a request to about 4.5 MB, and attachments grow by a third when encoded,
  // so resumes are capped at 3 MB.
  maxResumeBytes: 3 * 1024 * 1024,
};

const applyForm = document.getElementById("apply-form");

if (applyForm) {
  const status = applyForm.querySelector(".form-status");
  const submitBtn = document.getElementById("apply-submit");
  const canvas = document.getElementById("sig-pad");
  const sigWrap = document.getElementById("sig-wrap");
  const sigHint = document.getElementById("sig-hint");
  const ctx = canvas.getContext("2d");
  const INK = "#244477";
  let drawing = false;
  let hasSignature = false;
  let last = null;

  // ---------- Defaults ----------
  const todayISO = () => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };
  document.getElementById("sign_date").value = todayISO();

  const requested = new URLSearchParams(location.search).get("position");
  if (requested) {
    const select = document.getElementById("position");
    if ([...select.options].some((o) => o.value === requested)) select.value = requested;
  }

  // ---------- Signature pad ----------
  function sizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const previous = hasSignature ? canvas.toDataURL() : null;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    if (previous) {
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0, rect.width, rect.height);
      img.src = previous;
    }
  }
  sizeCanvas();
  window.addEventListener("resize", sizeCanvas);

  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  canvas.addEventListener("pointerdown", (e) => {
    drawing = true;
    last = point(e);
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Capture is only a nicety (keeps the stroke going outside the pad); signing works without it.
    }
    ctx.beginPath();
    ctx.arc(last.x, last.y, 1.2, 0, Math.PI * 2);
    ctx.fill();
    hasSignature = true;
    sigHint.hidden = true;
    sigWrap.classList.remove("invalid");
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last = p;
  });
  ["pointerup", "pointercancel"].forEach((type) => canvas.addEventListener(type, () => (drawing = false)));

  function clearSignature() {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    hasSignature = false;
    sigHint.hidden = false;
  }
  document.getElementById("sig-clear").addEventListener("click", clearSignature);

  // ---------- Validation ----------
  function validate() {
    let firstBad = null;
    const mark = (el, ok, focusTarget = el) => {
      el.classList.toggle("invalid", !ok);
      if (!ok && !firstBad) firstBad = focusTarget;
    };

    applyForm.querySelectorAll("input[required]:not([type=radio]):not([type=checkbox]), select[required]").forEach((f) => {
      mark(f, f.value.trim() !== "" && f.checkValidity());
    });

    const hoursGroup = document.getElementById("hours-group");
    mark(hoursGroup, !!applyForm.querySelector("input[name=hours]:checked"), hoursGroup.querySelector("input"));

    const certify = document.getElementById("certify");
    mark(document.getElementById("certify-wrap"), certify.checked, certify);

    mark(sigWrap, hasSignature, canvas);

    const resume = document.getElementById("resume");
    const file = resume.files[0];
    const resumeOk = !file || file.size <= APPLY_CONFIG.maxResumeBytes;
    mark(resume, resumeOk);

    if (firstBad) {
      firstBad.focus({ preventScroll: true });
      firstBad.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    if (!resumeOk) return "Your resume is larger than 3 MB. Please upload a smaller file.";
    if (!hasSignature && firstBad === canvas) return "Please sign the application.";
    return firstBad ? "Please complete the highlighted fields." : null;
  }

  // ---------- PDF ----------
  const fmtDate = (iso) => {
    if (!iso) return "";
    const [y, m, d] = iso.split("-");
    return `${m}/${d}/${y}`;
  };

  function collect() {
    const v = (name) => (applyForm.elements[name]?.value || "").trim();
    const resume = document.getElementById("resume").files[0];
    return {
      first: v("first_name"), middle: v("middle_name"), last: v("last_name"),
      dob: fmtDate(v("dob")), email: v("email"), phone: v("phone"),
      address1: v("address1"), address2: v("address2"), city: v("city"), state: v("state"), zip: v("zip"),
      position: v("position"), startDate: fmtDate(v("start_date")),
      hours: applyForm.querySelector("input[name=hours]:checked")?.value || "",
      educationLevel: v("education_level"), school: v("school"), certifications: v("certifications"),
      resumeName: resume ? resume.name : "Not provided",
      signedName: v("signed_name"), signDate: fmtDate(v("sign_date")),
      submittedAt: new Date().toLocaleString(),
    };
  }

  function buildPdf(d) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "letter" });
    const PW = 612, PH = 792, M = 54;
    const navy = [36, 68, 119], gold = [108, 155, 207], gray = [90, 98, 115], ink = [31, 38, 51];
    let y = 0;

    const header = () => {
      doc.setFillColor(...navy); doc.rect(0, 0, PW, 80, "F");
      doc.setFillColor(...gold); doc.rect(0, 80, PW, 3, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("times", "bold"); doc.setFontSize(21); doc.text(APPLY_CONFIG.orgName, M, 40);
      doc.setFont("helvetica", "normal"); doc.setFontSize(11); doc.text("Employment Application", M, 60);
      doc.setFontSize(9); doc.text(`Submitted ${d.submittedAt}`, PW - M, 60, { align: "right" });
      y = 115;
    };
    const ensure = (h) => { if (y + h > PH - M) { doc.addPage(); header(); } };
    const section = (title) => {
      ensure(48);
      doc.setFont("times", "bold"); doc.setFontSize(14); doc.setTextColor(...navy);
      doc.text(title, M, y);
      doc.setDrawColor(...gold); doc.setLineWidth(1); doc.line(M, y + 6, PW - M, y + 6);
      y += 26;
    };
    const rows = (pairs, cols = 2) => {
      const gap = 20;
      const colW = (PW - 2 * M - gap * (cols - 1)) / cols;
      for (let i = 0; i < pairs.length; i += cols) {
        doc.setFont("helvetica", "normal"); doc.setFontSize(11);
        const cells = pairs.slice(i, i + cols).map(([label, value]) => ({
          label, lines: doc.splitTextToSize(value || "-", colW),
        }));
        const h = Math.max(...cells.map((c) => c.lines.length)) * 14 + 22;
        ensure(h);
        cells.forEach((c, j) => {
          const x = M + j * (colW + gap);
          doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(...gray);
          doc.text(c.label.toUpperCase(), x, y);
          doc.setFont("helvetica", "normal"); doc.setFontSize(11); doc.setTextColor(...ink);
          doc.text(c.lines, x, y + 14);
        });
        y += h;
      }
      y += 4;
    };

    header();
    section("Personal information");
    rows([["First name", d.first], ["Middle name", d.middle], ["Last name", d.last]], 3);
    rows([["Date of birth", d.dob], ["Email", d.email], ["Phone", d.phone]], 3);

    section("Address");
    rows([["Address line 1", d.address1], ["Address line 2", d.address2]]);
    rows([["City", d.city], ["State", d.state], ["Zip code", d.zip]], 3);

    section("Position");
    rows([["Position", d.position], ["Available start date", d.startDate], ["Hours", d.hours]], 3);

    section("Education");
    rows([["Highest level completed", d.educationLevel], ["School / institution", d.school]]);
    rows([["Certifications and licenses", d.certifications]], 1);
    rows([["Resume", d.resumeName]], 1);

    section("Certification and signature");
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...ink);
    const statement = doc.splitTextToSize(
      "The applicant certified that the information in this application is true and complete, understands that false or missing information may disqualify them from employment, and authorized " +
        APPLY_CONFIG.orgName + " to verify it, including through background checks.",
      PW - 2 * M
    );
    ensure(statement.length * 12 + 130);
    doc.text(statement, M, y);
    y += statement.length * 12 + 12;

    const sigW = 220;
    const sigH = Math.min(90, (sigW * canvas.height) / canvas.width);
    doc.addImage(canvas.toDataURL("image/png"), "PNG", M, y, sigW, sigH, undefined, "FAST");
    y += sigH + 4;
    doc.setDrawColor(...gray); doc.setLineWidth(0.6);
    doc.line(M, y, M + sigW + 30, y);
    doc.line(PW - M - 160, y, PW - M, y);
    doc.setFont("helvetica", "normal"); doc.setFontSize(11);
    doc.text(d.signDate, PW - M - 160, y - 6);
    doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setTextColor(...gray);
    doc.text(`SIGNATURE: ${d.signedName.toUpperCase()}`, M, y + 12);
    doc.text("DATE", PW - M - 160, y + 12);

    return doc;
  }

  // ---------- Submit ----------
  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  }

  const setStatus = (text, kind) => {
    status.textContent = text;
    status.className = `form-status ${kind}`;
  };

  applyForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const problem = validate();
    if (problem) return setStatus(problem, "error");

    if (!window.jspdf) {
      return setStatus("The application couldn't be prepared. Please check your internet connection and try again.", "error");
    }

    const data = collect();
    const doc = buildPdf(data);
    const safe = (s) => s.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "");
    const filename = `Application_${safe(data.last)}_${safe(data.first)}_${new Date().toISOString().slice(0, 10)}.pdf`;

    submitBtn.disabled = true;
    submitBtn.textContent = "Sending…";
    setStatus("Sending your application…", "info");
    try {
      const attachments = [{ filename, content: arrayBufferToBase64(doc.output("arraybuffer")) }];
      const resume = document.getElementById("resume").files[0];
      if (resume) attachments.push({ filename: resume.name, content: arrayBufferToBase64(await resume.arrayBuffer()) });

      const fields = [
        ["First name", data.first], ["Middle name", data.middle], ["Last name", data.last],
        ["Position", data.position], ["Hours", data.hours], ["Available start date", data.startDate],
        ["Email", data.email], ["Phone", data.phone], ["Date of birth", data.dob],
        ["Address", [data.address1, data.address2, `${data.city}, ${data.state} ${data.zip}`].filter(Boolean).join("\n")],
        ["Education", [data.educationLevel, data.school].filter(Boolean).join(", ")],
        ["Certifications and licenses", data.certifications],
        ["Resume", data.resumeName], ["Signed", `${data.signedName}, ${data.signDate}`],
      ];

      const res = await fetch(APPLY_CONFIG.submitUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "application",
          fields,
          replyTo: data.email,
          attachments,
          website: applyForm.elements.website?.value || "",
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      applyForm.reset();
      clearSignature();
      document.getElementById("sign_date").value = todayISO();
      setStatus("Your application was sent successfully. Someone from our team will reach out to you soon.", "success");
    } catch (err) {
      setStatus("Sorry, your application couldn't be sent. Please try again, or call us at (555) 555-0123.", "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Submit application";
    }
  });

  // Clear the red outline as soon as a field is fixed
  applyForm.addEventListener("input", (e) => {
    const el = e.target;
    if (el.classList.contains("invalid") && el.checkValidity() && el.value.trim() !== "") el.classList.remove("invalid");
    if (el.name === "hours") document.getElementById("hours-group").classList.remove("invalid");
    if (el.id === "certify") document.getElementById("certify-wrap").classList.remove("invalid");
  });
}
