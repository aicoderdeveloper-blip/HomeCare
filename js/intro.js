// ---------- First-visit intro: a lonely photo that shatters like glass ----------
// Shown each time someone arrives from outside the site (a link, bookmark, typed address
// or new tab), on whichever page they land on. Clicking between the site's own pages
// doesn't show it again, and neither does reloading the same tab. Add ?intro to any
// address to see it on demand. A small script in each page's <head> adds the
// "show-intro" class before the page is drawn, so the page never flashes first.
(function () {
  const root = document.documentElement;
  if (!root.classList.contains("show-intro")) return;

  const SEEN_KEY = "introSeen";
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const CONTENT = `
    <div class="intro-photo"></div>
    <div class="intro-text">
      <p class="intro-line">No one should have to feel alone.</p>
      <button type="button" class="intro-enter">Scroll or tap to step inside <span aria-hidden="true">↓</span></button>
    </div>`;

  const intro = document.createElement("div");
  intro.className = "intro";
  intro.setAttribute("role", "dialog");
  intro.setAttribute("aria-modal", "true");
  intro.setAttribute("aria-label", "Welcome");
  intro.innerHTML = `<div class="intro-face">${CONTENT}</div>`;
  document.body.appendChild(intro);
  root.classList.add("intro-ready");

  const enterBtn = intro.querySelector(".intro-enter");
  enterBtn.focus({ preventScroll: true });

  let broken = false;
  let pointer = null;

  function done() {
    intro.remove();
    root.classList.remove("show-intro", "intro-ready");
    try {
      sessionStorage.setItem(SEEN_KEY, "1"); // this tab only, until it is closed
      localStorage.removeItem(SEEN_KEY); // left over from the old "once ever" version
    } catch (e) { /* storage blocked */ }
    if (/[?&]intro\b/.test(location.search)) {
      const url = new URL(location.href);
      url.searchParams.delete("intro");
      history.replaceState(null, "", url);
    }
    // Start keyboard users back at the top of the page, without showing the skip link.
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  }

  function shatter(x, y) {
    if (broken) return;
    broken = true;
    removeListeners();

    if (reduceMotion) {
      intro.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, easing: "ease" }).onfinish = done;
      return;
    }

    const W = window.innerWidth;
    const H = window.innerHeight;
    if (x == null) { x = W / 2; y = H / 2; }

    // Glass breaks as rays from the point of impact, crossed by rough rings.
    const diag = Math.hypot(W, H);
    const RAYS = W < 600 ? 11 : 15;
    const RINGS = [0.06, 0.16, 0.3, 0.5, 1.6].map((f) => f * diag);
    const rand = (a, b) => a + Math.random() * (b - a);

    const angles = [];
    const start = Math.random() * Math.PI * 2;
    for (let i = 0; i < RAYS; i++) angles.push(start + ((i + rand(-0.3, 0.3)) / RAYS) * Math.PI * 2);

    // points[k][i]: where ray i crosses ring k (ring -1 is the impact point itself)
    const points = RINGS.map((r, k) =>
      angles.map((a) => {
        const rr = k === RINGS.length - 1 ? r : r * rand(0.8, 1.2);
        return [x + Math.cos(a) * rr, y + Math.sin(a) * rr];
      })
    );

    const shards = [];
    for (let k = 0; k < RINGS.length; k++) {
      for (let i = 0; i < RAYS; i++) {
        const j = (i + 1) % RAYS;
        const poly = k === 0
          ? [[x, y], points[0][i], points[0][j]]
          : [points[k - 1][i], points[k][i], points[k][j], points[k - 1][j]];
        shards.push({ poly, ring: k });
      }
    }

    // Crack lines first, so the glass visibly breaks before it falls.
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "intro-cracks");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    let d = "";
    angles.forEach((_, i) => {
      d += `M${x},${y}`;
      points.forEach((ring) => { d += `L${ring[i][0]},${ring[i][1]}`; });
    });
    points.slice(0, -1).forEach((ring) => {
      d += `M${ring[0][0]},${ring[0][1]}`;
      ring.forEach((p) => { d += `L${p[0]},${p[1]}`; });
      d += "Z";
    });
    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
    intro.appendChild(svg);

    const face = intro.querySelector(".intro-face");
    face.animate(
      [{ transform: "translate(0,0)" }, { transform: "translate(-6px,3px)" }, { transform: "translate(5px,-4px)" }, { transform: "translate(0,0)" }],
      { duration: 220, easing: "ease-out" }
    );
    const len = path.getTotalLength ? path.getTotalLength() : 4000;
    path.style.strokeDasharray = len;
    path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 260, easing: "ease-out", fill: "forwards" });

    setTimeout(() => {
      const frag = document.createDocumentFragment();
      const pieces = shards.map((s) => {
        const el = document.createElement("div");
        el.className = "intro-shard";
        el.innerHTML = CONTENT;
        el.style.clipPath = `polygon(${s.poly.map((p) => `${p[0].toFixed(1)}px ${p[1].toFixed(1)}px`).join(",")})`;
        frag.appendChild(el);
        return { el, s };
      });
      face.remove();
      svg.remove();
      intro.classList.add("is-breaking");
      intro.appendChild(frag);

      let left = pieces.length;
      pieces.forEach(({ el, s }) => {
        const cx = s.poly.reduce((t, p) => t + p[0], 0) / s.poly.length;
        const cy = s.poly.reduce((t, p) => t + p[1], 0) / s.poly.length;
        const dx = cx - x;
        const dy = cy - y;
        const dist = Math.hypot(dx, dy) || 1;
        const push = rand(60, 220) + (1 - Math.min(dist / diag, 1)) * 260;
        const tx = (dx / dist) * push;
        const ty = (dy / dist) * push * 0.6 + rand(H * 0.6, H * 1.1); // outward, then falling
        const rot = rand(-50, 50);
        const tilt = rand(-70, 70);
        const origin = `${cx}px ${cy}px`;
        el.style.transformOrigin = origin;
        const anim = el.animate(
          [
            { transform: "translate3d(0,0,0) rotate(0deg)", opacity: 1 },
            { transform: `translate3d(${tx * 0.35}px,${ty * 0.12}px,0) rotate(${rot * 0.3}deg) rotateX(${tilt * 0.3}deg)`, opacity: 1, offset: 0.3 },
            { transform: `translate3d(${tx}px,${ty}px,0) rotate(${rot}deg) rotateX(${tilt}deg)`, opacity: 0 },
          ],
          {
            duration: rand(1000, 1500),
            delay: (dist / diag) * 260 + rand(0, 80),
            easing: "cubic-bezier(.45,0,.75,.6)",
            fill: "forwards",
          }
        );
        anim.onfinish = () => { if (--left === 0) done(); };
      });
    }, 300);
  }

  // ----- What breaks the glass: scroll, swipe, tap, click or any key -----
  const onPointer = (e) => { pointer = [e.clientX, e.clientY]; };
  const onClick = (e) => {
    e.preventDefault();
    const fromKeyboard = e.detail === 0;
    if (fromKeyboard) shatter();
    else shatter(e.clientX, e.clientY);
  };
  const onTouch = (e) => {
    const t = e.touches[0] || e.changedTouches[0];
    shatter(t ? t.clientX : null, t ? t.clientY : null);
  };
  const onWheel = (e) => {
    e.preventDefault();
    if (pointer) shatter(pointer[0], pointer[1]);
    else shatter();
  };
  const onKey = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Enter" || e.key === " ") return; // the focused button's click handles these
    e.preventDefault();
    shatter();
  };

  intro.addEventListener("pointermove", onPointer);
  intro.addEventListener("click", onClick);
  intro.addEventListener("touchstart", onTouch, { passive: true });
  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKey);

  function removeListeners() {
    intro.removeEventListener("pointermove", onPointer);
    intro.removeEventListener("click", onClick);
    intro.removeEventListener("touchstart", onTouch);
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("keydown", onKey);
  }
})();
