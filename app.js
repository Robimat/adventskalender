(() => {
const YEAR = 2026;
const ORDER = [7,1,15,21,3,24,12,18,10,4,22,9,16,5,13,2,19,11,6,23,14,8,20,17];
const SPAN = {24:"w2 h2 big",6:"h2",13:"h2",18:"w2",1:"w2",10:"w2"};
const NOPE = ["Nicht schummeln!","Netter Versuch!","Psst, noch nicht gucken.","Hier wird noch gebastelt.","Geduld, Schwesbert!","Neugierig, was?","Die Tür klemmt. Absichtlich.","Nix da!","Erwischt!","Der Wichtel sagt nein.","Zu früh, Freundinbert.","Hände weg vom Türchen!"];
const CHEEKY = ["Frechbert!","Frechi McFrechensen!","Okay, jetzt reicht's aber.","Ich sag's dem Weihnachtsmann!","Die Tür bleibt zu. Für immer. Na gut, bis zum richtigen Tag."];
const LOCK = '<svg class="lock" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>';
const MEDIA_CACHE = "advent-media-v1", DATA_CACHE = "advent-data-v1";
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const REDUCE = matchMedia("(prefers-reduced-motion: reduce)").matches;

let key = null, content = { days: {} }, opened = new Set(store.get("opened", []));
const blobUrls = new Map();

// ---------- Datum ----------
// ?heute=2026-12-10 simuliert ein Datum (nur zum Testen)
function now() {
  const p = new URLSearchParams(location.search).get("heute");
  if (p && /^\d{4}-\d{2}-\d{2}$/.test(p)) { const [y, m, d] = p.split("-").map(Number); return new Date(y, m - 1, d, 12); }
  return new Date();
}
function todayIndex() {
  const d = now();
  if (d.getFullYear() > YEAR || (d.getFullYear() === YEAR && d.getMonth() === 11 && d.getDate() > 24)) return 24;
  if (d.getFullYear() === YEAR && d.getMonth() === 11) return d.getDate();
  return 0;
}

// ---------- Daten laden ----------
async function fetchFresh(path) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(`${path}?t=${Date.now()}`, { cache: "no-store", signal: ctrl.signal });
    if (!r.ok) throw new Error(r.status);
    const txt = await r.text();
    try { const c = await caches.open(DATA_CACHE); await c.put(path, new Response(txt, { headers: { "content-type": "application/json" } })); } catch (e) {}
    return JSON.parse(txt);
  } finally { clearTimeout(t); }
}
async function fetchCached(path) {
  try { const c = await caches.open(DATA_CACHE); const r = await c.match(path); if (r) return r.json(); } catch (e) {}
  return null;
}
async function loadJSON(path) {
  try { return { data: await fetchFresh(path), online: navigator.onLine !== false }; }
  catch (e) { return { data: await fetchCached(path), online: false }; }
}

async function getMediaBytes(path) {
  const url = new URL("data/" + path, location.href).href;
  const c = await caches.open(MEDIA_CACHE);
  let r = await c.match(url);
  if (!r) {
    r = await fetch(url);
    if (!r.ok) throw new Error("media " + r.status);
    await c.put(url, r.clone());
  }
  return r.arrayBuffer();
}
async function getMedia(path, mime) {
  if (blobUrls.has(path)) return blobUrls.get(path);
  const plain = await AdventCrypto.decryptBytes(key, await getMediaBytes(path));
  const u = URL.createObjectURL(new Blob([plain], { type: mime || "application/octet-stream" }));
  blobUrls.set(path, u); return u;
}

// Alle Medien vorab offline speichern
async function syncMedia(online) {
  const el = $("sync");
  const paths = Object.values(content.days || {}).filter(d => d && d.media).map(d => d.media);
  let missing = [];
  try {
    const c = await caches.open(MEDIA_CACHE);
    for (const p of paths) if (!(await c.match(new URL("data/" + p, location.href).href))) missing.push(p);
  } catch (e) { el.className = "sync"; el.textContent = "Offline-Speicher nicht verfügbar."; return; }
  if (!missing.length) {
    el.className = "sync ok";
    el.textContent = online ? "Alles da, auch ohne Netz." : "Offline unterwegs. Alles gespeichert.";
    return;
  }
  if (!online) { el.className = "sync"; el.textContent = `Noch ${missing.length} Überraschung${missing.length > 1 ? "en" : ""} nicht geladen. Einmal mit Netz öffnen.`; return; }
  el.className = "sync busy";
  let done = 0, failed = 0;
  for (const p of missing) {
    el.textContent = `Packe Überraschungen für unterwegs ein … ${done}/${missing.length}`;
    try { await getMediaBytes(p); } catch (e) { failed++; }
    done++;
  }
  el.className = failed ? "sync" : "sync ok";
  el.textContent = failed ? `${failed} Datei${failed > 1 ? "en" : ""} fehlen noch. Später nochmal mit Netz öffnen.` : "Alles da, auch ohne Netz.";
}

async function cleanupMedia() {
  try {
    const keep = new Set(Object.values(content.days || {}).filter(d => d && d.media).map(d => new URL("data/" + d.media, location.href).href));
    const c = await caches.open(MEDIA_CACHE);
    for (const req of await c.keys()) if (!keep.has(req.url)) await c.delete(req);
  } catch (e) {}
}

// ---------- Start ----------
async function start() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  try { navigator.storage?.persist?.(); } catch (e) {}
  snow();

  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  if (isIOS && !standalone && !store.get("skipInstall", false) && !new URLSearchParams(location.search).has("heute")) {
    $("install").hidden = false;
    await new Promise(res => $("skipInstall").onclick = () => { store.set("skipInstall", true); $("install").hidden = true; res(); });
  }

  const raw = store.get("key", null);
  if (raw) { try { key = await AdventCrypto.importKey(raw); } catch (e) { key = null; } }
  const { data: env, online } = await loadJSON("data/content.json");
  if (!env) { showMessage("Noch nichts da", "Der Kalender wird gerade noch gepackt. Schau später nochmal rein, am besten mit Internet."); return; }

  if (key) {
    try { content = await AdventCrypto.decryptJSON(key, env); }
    catch (e) { key = null; }
  }
  if (!key) {
    const { data: meta } = await loadJSON("data/meta.json");
    content = await askPassword(env, meta);
  }
  $("main").hidden = false;
  build();
  syncMedia(online).then(() => online && cleanupMedia());
}

function showMessage(title, text) {
  $("gate").hidden = false; $("gateForm").hidden = true;
  $("gate").querySelector("h1").textContent = title;
  $("gate").querySelector(".sub").textContent = text;
}

function askPassword(env, meta) {
  return new Promise(resolve => {
    $("gate").hidden = false;
    if (meta && meta.hint) { $("hint").hidden = false; $("hint").textContent = "Tipp: " + meta.hint; }
    if (!meta || !meta.salt) { showMessage("Kurz Netz, bitte", "Für den allerersten Start braucht der Kalender einmal Internet."); return; }
    let tries = 0;
    $("gateForm").onsubmit = async e => {
      e.preventDefault();
      const pw = $("pw").value; if (!pw.trim()) return;
      $("pwBtn").disabled = true; $("pwBtn").textContent = "Moment …"; $("pwErr").hidden = true;
      try {
        const k = await AdventCrypto.deriveKey(pw, meta.salt);
        const c = await AdventCrypto.decryptJSON(k, env);
        key = k; store.set("key", await AdventCrypto.exportKey(k));
        $("gate").hidden = true; resolve(c);
      } catch (err) {
        tries++;
        $("pwErr").hidden = false;
        $("pwErr").textContent = tries > 2 ? "Immer noch nicht. Frag Robin!" : "Nope, das war's nicht. Nochmal?";
      }
      $("pwBtn").disabled = false; $("pwBtn").textContent = "Rein da";
    };
    setTimeout(() => $("pw").focus(), 100);
  });
}

// ---------- Kalender ----------
function build() {
  const g = $("grid"); g.innerHTML = "";
  ORDER.forEach((day, i) => {
    const c = content.days?.[day];
    const b = document.createElement("button");
    b.type = "button"; b.className = "door " + (SPAN[day] || ""); b.dataset.day = day;
    b.innerHTML = `<div class="inside">${AdventRender.icon(c?.type)}</div><div class="leaf c${(i * 5 + day) % 6}">${day}${LOCK}</div>`;
    b.addEventListener("click", () => tap(b, day));
    g.appendChild(b);
  });
  refresh();
}
function refresh() {
  const t = todayIndex(), left = 24 - t;
  $("sub").innerHTML = t === 0 ? `Am 1. Dezember geht's los. Bis dahin: Finger weg!`
    : t >= 24 ? `Heiligabend! Frohe Weihnachten, Schwesbert!`
    : left === 1 ? `Nur noch <span class="count">einmal</span> schlafen bis Heiligabend.`
    : `Noch <span class="count">${left}</span> Mal schlafen bis Heiligabend.`;
  document.querySelectorAll(".door").forEach(b => {
    const day = +b.dataset.day;
    b.classList.toggle("locked", day > t);
    b.classList.toggle("today", day === t && !opened.has(day));
    b.classList.toggle("open", opened.has(day) && day <= t);
    b.setAttribute("aria-label", `Türchen ${day}${day > t ? ", noch verschlossen" : opened.has(day) ? ", geöffnet" : ""}`);
  });
}
// neuer Tag, während die App offen ist
let lastT = todayIndex();
setInterval(() => { const t = todayIndex(); if (t !== lastT) { lastT = t; refresh(); } }, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });

function toast(msg) { const el = $("toast"); el.textContent = msg; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 2000); }
const nag = { day: 0, n: 0, t: 0, last: -1 };
function tap(b, day) {
  const t = todayIndex();
  if (day > t) {
    const n = day - t;
    b.classList.remove("shake"); void b.offsetWidth; b.classList.add("shake");
    const ts = Date.now();
    if (nag.day === day && ts - nag.t < 5000) nag.n++; else nag.n = 0;
    nag.day = day; nag.t = ts;
    if (nag.n === 0) {
      let i; do { i = Math.floor(Math.random() * NOPE.length); } while (i === nag.last);
      nag.last = i;
      toast(n === 1 ? `${NOPE[i]} Morgen darfst du.` : `${NOPE[i]} Noch ${n} Tage.`);
    } else toast(CHEEKY[Math.min(nag.n - 1, CHEEKY.length - 1)]);
    return;
  }
  const first = !opened.has(day);
  opened.add(day); store.set("opened", [...opened]); refresh();
  setTimeout(() => openSheet(day, b), first ? 380 : 0);
}

// ---------- Aufspringende Karte ----------
let stopFx = null, fromDoor = null;
function fromRect(door) {
  const s = $("sheet"), r = door.getBoundingClientRect(), f = s.getBoundingClientRect();
  const dx = (r.left + r.width / 2) - (f.left + f.width / 2), dy = (r.top + r.height / 2) - (f.top + f.height / 2);
  const k = Math.max(.08, Math.min(r.width / f.width, r.height / f.height));
  return `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(${k})`;
}
function sparks(door) {
  if (REDUCE) return;
  const r = door.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const cols = ["#ff8a3d", "#ffbf7a", "#c9a7ff", "#e0479e", "#fff5ea"];
  for (let i = 0; i < 18; i++) {
    const el = document.createElement("i"); el.className = "spark"; el.style.left = cx + "px"; el.style.top = cy + "px";
    el.style.background = cols[i % cols.length]; if (i % 3 === 0) el.style.borderRadius = "50%";
    document.body.appendChild(el);
    const a = Math.random() * Math.PI * 2, d = 60 + Math.random() * 90;
    el.animate([{ transform: "translate(-50%,-50%) scale(1) rotate(0)", opacity: 1 },
      { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d - 30}px)) scale(.4) rotate(${Math.random() * 360}deg)`, opacity: 0 }],
      { duration: 700 + Math.random() * 300, easing: "cubic-bezier(.2,.8,.3,1)" }).onfinish = () => el.remove();
  }
}
async function openSheet(day, door) {
  const c = content.days?.[day], s = $("sheet"); fromDoor = door;
  $("sheetDay").textContent = day + ". Dezember";
  $("sheetType").textContent = c?.type ? AdventRender.TYPES[c.type] : "Psst";
  $("sheetBody").innerHTML = AdventRender.html(c);
  s.scrollTop = 0;
  s.classList.add("on"); $("scrim").classList.add("on");
  if (!REDUCE) {
    s.animate([{ transform: fromRect(door), opacity: .2, offset: 0 },
      { transform: "translate(-50%,-50%) scale(1.06) rotate(-1.5deg)", opacity: 1, offset: .65 },
      { transform: "translate(-50%,-50%) scale(.98) rotate(.5deg)", offset: .85 },
      { transform: "translate(-50%,-50%) scale(1)", offset: 1 }],
      { duration: 620, easing: "cubic-bezier(.25,.9,.35,1)" });
    sparks(door);
  }
  $("closeBtn").focus({ preventScroll: true });
  if (c) stopFx = await AdventRender.wire($("sheetBody"), c, getMedia);
}
function closeSheet() {
  const s = $("sheet"); if (!s.classList.contains("on")) return;
  $("scrim").classList.remove("on"); if (stopFx) { stopFx(); stopFx = null; }
  $("sheetBody").querySelectorAll("iframe").forEach(f => f.remove()); // YouTube stoppen
  if (REDUCE || !fromDoor) { s.classList.remove("on"); return; }
  s.animate([{ transform: "translate(-50%,-50%) scale(1)", opacity: 1 }, { transform: fromRect(fromDoor), opacity: 0 }],
    { duration: 320, easing: "cubic-bezier(.5,0,.75,0)" }).onfinish = () => s.classList.remove("on");
}
$("closeBtn").onclick = closeSheet; $("scrim").onclick = closeSheet;
document.addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });

// ---------- Schnee ----------
function snow() {
  const cv = $("snow"), ctx = cv.getContext("2d");
  let w, h; const fs = Array.from({ length: 60 }, () => ({ x: Math.random(), y: Math.random(), r: .6 + Math.random() * 1.8, s: .0004 + Math.random() * .0012, d: Math.random() * 6 }));
  const fit = () => { w = cv.width = innerWidth * devicePixelRatio; h = cv.height = innerHeight * devicePixelRatio; }; fit(); addEventListener("resize", fit);
  const draw = t => {
    ctx.clearRect(0, 0, w, h); ctx.fillStyle = "rgba(255,245,234,.7)";
    fs.forEach(f => { if (!REDUCE) { f.y += f.s; if (f.y > 1) f.y = 0; } ctx.beginPath(); ctx.arc((f.x + Math.sin(t / 3000 + f.d) * .01) * w, f.y * h, f.r * devicePixelRatio, 0, 7); ctx.fill(); });
    if (!REDUCE && !document.hidden) requestAnimationFrame(draw); else if (!REDUCE) document.addEventListener("visibilitychange", () => requestAnimationFrame(draw), { once: true });
  };
  requestAnimationFrame(draw);
}

start();
})();
