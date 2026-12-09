(function () {
  "use strict";

  const DATA = window.AFRICA;
  const STORE_KEY = "africa-airmail-v1";
  const $ = (id) => document.getElementById(id);

  // ---------- Handwriting pad ----------
  const canvas = $("pad");
  const ctx = canvas.getContext("2d");
  const pad = {
    strokes: [],
    current: null,
    penSeen: false,
    penOnly: false,
    size: 5,
    color: "#1a2a5a"
  };

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redraw();
  }

  function drawGuides() {
    const w = canvas.width / (window.devicePixelRatio || 1);
    const h = canvas.height / (window.devicePixelRatio || 1);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    const gap = Math.max(70, Math.min(110, h / 3));
    ctx.lineWidth = 1;
    for (let y = gap; y < h; y += gap) {
      ctx.strokeStyle = "#c9d6ee";
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(16, y); ctx.lineTo(w - 16, y); ctx.stroke();
      ctx.strokeStyle = "#e6ecf7";
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.moveTo(16, y - gap / 2); ctx.lineTo(w - 16, y - gap / 2); ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  function widthFor(stroke, p) {
    return stroke.size * (0.35 + p * 1.3);
  }

  function drawSegment(stroke, a, b, c) {
    // Quadratic curve through midpoints keeps fast pen strokes smooth.
    const m1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const m2 = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
    ctx.lineWidth = widthFor(stroke, b.p);
    ctx.beginPath();
    ctx.moveTo(m1.x, m1.y);
    ctx.quadraticCurveTo(b.x, b.y, m2.x, m2.y);
    ctx.stroke();
  }

  function drawStroke(stroke) {
    const pts = stroke.points;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, widthFor(stroke, pts[0].p) / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1];
      drawSegment(stroke, i === 0 ? b : a, b, c);
    }
    const last = pts[pts.length - 1], prev = pts[pts.length - 2];
    ctx.lineWidth = widthFor(stroke, last.p);
    ctx.beginPath();
    ctx.moveTo((prev.x + last.x) / 2, (prev.y + last.y) / 2);
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }

  function redraw() {
    drawGuides();
    pad.strokes.forEach(drawStroke);
    if (pad.current) drawStroke(pad.current);
  }

  function pressureOf(e) {
    // Mouse and many touchscreens report 0 or 0.5; only trust pen pressure.
    if (e.pointerType === "pen" && e.pressure > 0) return e.pressure;
    return 0.5;
  }

  function pointFrom(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, p: pressureOf(e) };
  }

  function acceptPointer(e) {
    if (e.pointerType === "pen") {
      if (!pad.penSeen) {
        pad.penSeen = true;
        setPenOnly(true);
      }
      return true;
    }
    if (e.pointerType === "touch" && pad.penOnly) return false;
    return true;
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (!acceptPointer(e)) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (pad.current) return; // ignore a second finger while writing
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* pointer already gone */ }
    pad.current = { id: e.pointerId, size: pad.size, color: pad.color, points: [pointFrom(e)] };
    redraw();
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!pad.current || e.pointerId !== pad.current.id) return;
    e.preventDefault();
    const events = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
    (events.length ? events : [e]).forEach((ev) => pad.current.points.push(pointFrom(ev)));
    redraw();
  });

  function endStroke(e) {
    if (!pad.current || e.pointerId !== pad.current.id) return;
    const s = pad.current;
    pad.current = null;
    delete s.id;
    pad.strokes.push(s);
    redraw();
  }
  canvas.addEventListener("pointerup", endStroke);
  canvas.addEventListener("pointercancel", endStroke);
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  function undo() { pad.strokes.pop(); redraw(); }
  function clearPad() { pad.strokes = []; pad.current = null; redraw(); }
  function setPenOnly(on) { pad.penOnly = on; $("penonly").checked = on; }

  $("undo").addEventListener("click", undo);
  $("clear").addEventListener("click", clearPad);
  $("penonly").addEventListener("change", (e) => { pad.penOnly = e.target.checked; });
  $("size").addEventListener("input", (e) => { pad.size = Number(e.target.value); });
  if ("ResizeObserver" in window) new ResizeObserver(resizeCanvas).observe(canvas);
  else window.addEventListener("resize", resizeCanvas);

  // ---------- Drill ----------
  const state = {
    mode: "c2cap",
    region: "All",
    deck: [],
    index: 0,
    revealed: false,
    right: 0,
    wrong: 0,
    missed: new Set()
  };

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
      (saved.missed || []).forEach((c) => state.missed.add(c));
      if (saved.mode) state.mode = saved.mode;
    } catch (_) { /* private mode or blocked storage: run without saving */ }
  }
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ missed: [...state.missed], mode: state.mode }));
    } catch (_) { /* ignore */ }
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function pool() {
    if (state.region === "Missed") return DATA.filter((d) => state.missed.has(d.country));
    if (state.region === "All") return DATA.slice();
    return DATA.filter((d) => d.region === state.region);
  }

  function newDeck() {
    state.deck = shuffle(pool());
    state.index = 0;
    state.right = 0;
    state.wrong = 0;
    $("finish").hidden = true;
    document.querySelector(".letter").classList.remove("done");
    show();
  }

  function card() { return state.deck[state.index]; }

  function show() {
    const c = card();
    state.revealed = false;
    state.marked = false;
    clearPad();
    $("answer").hidden = true;
    $("hook").hidden = true;
    $("nextCard").hidden = true;
    $("gotit").hidden = true;
    $("missed").hidden = true;
    $("reveal").hidden = false;
    $("skip").hidden = false;
    $("hint").hidden = false;
    $("reveal").disabled = !c;
    $("skip").disabled = !c;
    $("hint").disabled = !c;
    if (!c) {
      $("ask").textContent = state.region === "Missed" ? "Nothing to review yet." : "No countries here.";
      $("target").textContent = state.region === "Missed" ? "Great work!" : "";
    } else if (state.mode === "c2cap") {
      $("ask").textContent = "Write the capital of";
      $("target").textContent = c.country;
    } else {
      $("ask").textContent = "Which country has the capital";
      $("target").textContent = c.capital;
    }
    updateScore();
  }

  function reveal() {
    const c = card();
    if (!c || state.revealed) return;
    state.revealed = true;
    $("answerText").textContent = state.mode === "c2cap" ? c.capital : c.country;
    $("answerNote").textContent = c.note || "";
    $("answer").hidden = false;
    $("reveal").hidden = true;
    $("skip").hidden = true;
    $("gotit").hidden = false;
    $("missed").hidden = false;
  }

  const HOOKS = window.HOOKS || {};
  const LOOKS = window.LOOKALIKES || [];

  function lookalikesFor(country) {
    const others = [];
    LOOKS.forEach((g) => {
      if (g.items.length < 2 || !g.items.some((i) => i.country === country)) return;
      g.items.forEach((i) => { if (i.country !== country && !others.includes(i.country)) others.push(i.country); });
    });
    return others;
  }

  function showHook() {
    const c = card();
    if (!c) return;
    const h = HOOKS[c.country] || [c.country, ""];
    $("hookCountry").textContent = c.country;
    $("hookSyl").textContent = h[0];
    $("hookText").textContent = h[1];
    const others = lookalikesFor(c.country);
    $("hookLook").textContent = others.length ? "Easy to mix up with " + others.join(" and ") + ". See Look-alikes." : "";
    $("hook").hidden = false;
    $("hint").hidden = true;
  }

  function mark(correct) {
    const c = card();
    if (!c || !state.revealed || state.marked) return;
    state.marked = true;
    if (correct) {
      state.right++;
      state.missed.delete(c.country);
      save();
      next();
    } else {
      state.wrong++;
      state.missed.add(c.country);
      save();
      updateScore();
      // Stay on this card and teach the spelling before moving on.
      showHook();
      $("gotit").hidden = true;
      $("missed").hidden = true;
      $("nextCard").hidden = false;
      $("nextCard").focus();
    }
  }

  function skip() {
    if (!card()) return;
    // Move the card to the end so it comes back later in this round.
    state.deck.push(state.deck.splice(state.index, 1)[0]);
    show();
  }

  function next() {
    state.index++;
    if (state.index >= state.deck.length) finish();
    else show();
  }

  function finish() {
    updateScore();
    const total = state.deck.length;
    $("finishText").textContent =
      "You got " + state.right + " of " + total + " right. " +
      (state.missed.size ? state.missed.size + " to review." : "Nothing left to review!");
    $("reviewMissed").hidden = state.missed.size === 0;
    $("finish").hidden = false;
    document.querySelector(".letter").classList.add("done");
    $("hint").hidden = true;
    $("nextCard").hidden = true;
    $("hook").hidden = true;
    $("reveal").hidden = true;
    $("skip").hidden = true;
    $("gotit").hidden = true;
    $("missed").hidden = true;
  }

  function updateScore() {
    const total = state.deck.length;
    const done = Math.min(state.right + state.wrong, total);
    $("done").textContent = done;
    $("total").textContent = total;
    $("right").textContent = state.right;
    $("wrong").textContent = state.missed.size;
    $("bar").style.transform = "scaleX(" + (total ? done / total : 0) + ")";
  }

  $("mode").addEventListener("change", (e) => { state.mode = e.target.value; save(); newDeck(); });
  $("region").addEventListener("change", (e) => { state.region = e.target.value; newDeck(); });
  $("shuffle").addEventListener("click", newDeck);
  $("reveal").addEventListener("click", reveal);
  $("gotit").addEventListener("click", () => mark(true));
  $("missed").addEventListener("click", () => mark(false));
  $("skip").addEventListener("click", skip);
  $("hint").addEventListener("click", showHook);
  $("nextCard").addEventListener("click", next);

  function renderLookalikes() {
    const byName = Object.fromEntries(DATA.map((d) => [d.country, d]));
    const wrap = $("lookCards");
    wrap.textContent = "";
    LOOKS.forEach((g) => {
      const cardEl = document.createElement("article");
      cardEl.className = "look-card";
      const h = document.createElement("h3");
      h.textContent = g.title;
      cardEl.appendChild(h);
      const pair = document.createElement("div");
      pair.className = "look-pair";
      g.items.forEach((it) => {
        const d = byName[it.country] || {};
        const box = document.createElement("div");
        box.className = "look-item";
        box.innerHTML = "<div class=\"look-name\"></div><div class=\"look-meta\">Region: <b class=\"r\"></b><br>Capital: <b class=\"c\"></b></div><div class=\"look-hook\"></div>";
        box.querySelector(".look-name").textContent = it.country;
        box.querySelector(".r").textContent = d.region ? d.region + " Africa" : "";
        box.querySelector(".c").textContent = d.capital || "";
        box.querySelector(".look-hook").textContent = it.hook;
        pair.appendChild(box);
      });
      cardEl.appendChild(pair);
      if (g.note) {
        const n = document.createElement("p");
        n.className = "look-note";
        n.textContent = g.note;
        cardEl.appendChild(n);
      }
      wrap.appendChild(cardEl);
    });
  }

  function setView(look) {
    $("lookView").hidden = !look;
    $("practiceView").hidden = look;
    $("tabLook").classList.toggle("active", look);
    $("tabPractice").classList.toggle("active", !look);
    $("tabLook").setAttribute("aria-pressed", String(look));
    $("tabPractice").setAttribute("aria-pressed", String(!look));
    if (!look) resizeCanvas();
  }
  $("tabPractice").addEventListener("click", () => setView(false));
  $("tabLook").addEventListener("click", () => setView(true));
  $("hookLook").addEventListener("click", () => setView(true));
  $("again").addEventListener("click", newDeck);
  $("reviewMissed").addEventListener("click", () => {
    state.region = "Missed";
    $("region").value = "Missed";
    newDeck();
  });
  $("reset").addEventListener("click", () => {
    if (!confirm("Reset all scores on this device?")) return;
    state.missed.clear();
    save();
    newDeck();
  });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); return; }
    if (e.target.tagName === "SELECT" || e.target.tagName === "INPUT") return;
    if (state.marked && !$("nextCard").hidden && (e.key === " " || e.key === "Enter" || e.key === "ArrowRight")) {
      if (e.target.tagName === "BUTTON") return;
      e.preventDefault();
      next();
    } else if (e.key === " " || e.key === "Enter") {
      if (e.target.tagName === "BUTTON") return;
      e.preventDefault();
      reveal();
    } else if (e.key === "h" && !state.revealed) showHook(); else if (state.revealed && (e.key === "y" || e.key === "ArrowRight")) mark(true);
    else if (state.revealed && (e.key === "n" || e.key === "ArrowLeft")) mark(false);
  });

  renderLookalikes();
  load();
  $("mode").value = state.mode;
  resizeCanvas();
  newDeck();

  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  // Small hook for automated checks.
  window.__airmail = { pad, state, undo, clearPad, reveal, mark, newDeck, showHook, setView };
})();
