(() => {
const $ = id => document.getElementById(id);
const esc = AdventRender.esc;
const CFG_KEY = "advent-editor-cfg";
const TYPE_LABEL = { "": "Leer", quote: "Spruch", photo: "Foto", video: "Video", memo: "Sprachmemo", song: "Song", voucher: "Gutschein" };
const MAX_VIDEO = 45 * 1024 * 1024, MAX_AUDIO = 20 * 1024 * 1024;

const store = {
  get() { try { return JSON.parse(localStorage.getItem(CFG_KEY) || "null"); } catch (e) { return null; } },
  set(v) { try { localStorage.setItem(CFG_KEY, JSON.stringify(v)); } catch (e) {} },
  clear() { try { localStorage.removeItem(CFG_KEY); } catch (e) {} }
};

let cfg = null, key = null, meta = null, content = { days: {} };
const pending = new Map();   // Pfad -> { enc: Uint8Array, url }
const mediaUrls = new Map(); // Pfad -> Blob-URL (schon hochgeladene Medien)
const dirty = new Set();
let publishing = false;

function toast(msg, ms = 2200) { const el = $("toast"); el.textContent = msg; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), ms); }
const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";
const rid = () => [...crypto.getRandomValues(new Uint8Array(10))].map(b => b.toString(16).padStart(2, "0")).join("");

// ---------- GitHub ----------
function api(path, opts = {}) {
  const base = cfg.api || "https://api.github.com";
  return fetch(`${base}/repos/${cfg.owner}/${cfg.repo}${path ? "/" + path : ""}`, {
    ...opts,
    headers: { Authorization: `Bearer ${cfg.token}`, Accept: opts.raw ? "application/vnd.github.raw" : "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(opts.body ? { "Content-Type": "application/json" } : {}) }
  });
}
async function ghError(r) {
  if (r.status === 401) return "Der Token stimmt nicht oder ist abgelaufen.";
  if (r.status === 403) return "Der Token darf hier nichts schreiben. Braucht Zugriff auf Inhalte (Lesen und Schreiben).";
  if (r.status === 404) return "Repository nicht gefunden. Benutzername, Repo-Name und Token-Zugriff prüfen.";
  let m = ""; try { m = (await r.json()).message; } catch (e) {}
  return `GitHub sagt: ${r.status} ${m}`;
}
async function getFile(path) {
  const r = await api(`contents/${path}?ref=${cfg.branch}&t=${Date.now()}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(await ghError(r));
  const j = await r.json();
  const bin = atob((j.content || "").replace(/\n/g, ""));
  return { sha: j.sha, text: new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))) };
}
async function getSha(path) {
  const r = await api(`contents/${path}?ref=${cfg.branch}&t=${Date.now()}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(await ghError(r));
  return (await r.json()).sha;
}
async function getRaw(path) {
  const r = await api(`contents/${path}?ref=${cfg.branch}`, { raw: true });
  if (!r.ok) throw new Error(await ghError(r));
  return r.arrayBuffer();
}
async function putFile(path, b64, message, sha) {
  const r = await api(`contents/${path}`, { method: "PUT", body: JSON.stringify({ message, content: b64, branch: cfg.branch, ...(sha ? { sha } : {}) }) });
  if (!r.ok) throw new Error(await ghError(r));
  return (await r.json()).content.sha;
}
const putJSON = async (path, obj, message) => putFile(path, AdventCrypto.b64(new TextEncoder().encode(JSON.stringify(obj, null, 1))), message, await getSha(path));
async function listMedia() {
  const r = await api(`contents/data/m?ref=${cfg.branch}&t=${Date.now()}`);
  if (r.status === 404) return [];
  if (!r.ok) throw new Error(await ghError(r));
  return (await r.json()).filter(f => f.type === "file");
}
async function deleteFile(path, sha, message) {
  const r = await api(`contents/${path}`, { method: "DELETE", body: JSON.stringify({ message, sha, branch: cfg.branch }) });
  if (!r.ok && r.status !== 404) throw new Error(await ghError(r));
}

// ---------- Start / Verbinden ----------
async function boot() {
  cfg = store.get();
  const q = new URLSearchParams(location.search);
  if (!cfg) {
    $("setup").hidden = false;
    // GitHub-Pages-Adresse verrät meist den Benutzernamen
    const m = location.hostname.match(/^([^.]+)\.github\.io$/);
    if (m) $("sOwner").value = m[1];
    const seg = location.pathname.split("/").filter(Boolean)[0];
    if (m && seg && !seg.includes(".")) $("sRepo").value = seg;
    if (q.get("api")) $("setupForm").dataset.api = q.get("api");
    return;
  }
  try {
    key = await AdventCrypto.importKey(cfg.keyRaw);
    await loadAll();
    showMain();
  } catch (e) {
    $("setup").hidden = false; $("main").hidden = true;
    $("setupErr").hidden = false; $("setupErr").textContent = "Laden hat nicht geklappt: " + e.message;
    $("sOwner").value = cfg.owner; $("sRepo").value = cfg.repo; $("sToken").value = cfg.token;
  }
}

async function loadAll() {
  const m = await getFile("data/meta.json");
  if (!m) throw new Error("Im Repository ist noch kein Kalender angelegt.");
  meta = JSON.parse(m.text);
  const c = await getFile("data/content.json");
  if (!c) throw new Error("content.json fehlt.");
  content = await AdventCrypto.decryptJSON(key, JSON.parse(c.text));
  content.days = content.days || {};
}

$("setupForm").addEventListener("submit", async e => {
  e.preventDefault();
  const btn = $("setupBtn"), err = $("setupErr");
  err.hidden = true; btn.disabled = true; btn.textContent = "Verbinde …";
  cfg = { owner: $("sOwner").value.trim(), repo: $("sRepo").value.trim(), token: $("sToken").value.trim(), branch: "main", api: $("setupForm").dataset.api || undefined };
  const pw = $("sPw").value;
  try {
    const r = await api("");
    if (!r.ok) throw new Error(await ghError(r));
    cfg.branch = (await r.json()).default_branch || "main";
    const m = await getFile("data/meta.json");
    if (m) {
      meta = JSON.parse(m.text);
      key = await AdventCrypto.deriveKey(pw, meta.salt);
      const c = await getFile("data/content.json");
      try { content = await AdventCrypto.decryptJSON(key, JSON.parse(c.text)); }
      catch (x) { throw new Error("Das Zauberwort passt nicht zum vorhandenen Kalender."); }
      content.days = content.days || {};
    } else {
      if ($("sHintWrap").hidden) {
        $("sHintWrap").hidden = false;
        err.hidden = false; err.textContent = "Noch kein Kalender im Repository. Prüf dein Zauberwort (das muss Marie später eintippen), trag optional einen Tipp ein und tipp nochmal auf „Kalender anlegen“.";
        btn.disabled = false; btn.textContent = "Kalender anlegen"; return;
      }
      meta = { v: 1, salt: AdventCrypto.newSalt(), hint: $("sHint").value.trim() };
      key = await AdventCrypto.deriveKey(pw, meta.salt);
      content = { days: {}, updated: new Date().toISOString() };
      await putJSON("data/meta.json", meta, "Kalender anlegen");
      await putJSON("data/content.json", await AdventCrypto.encryptJSON(key, content), "Leeren Kalender anlegen");
    }
    cfg.keyRaw = await AdventCrypto.exportKey(key);
    store.set(cfg);
    $("setup").hidden = true; showMain();
  } catch (x) {
    err.hidden = false;
    err.textContent = x instanceof TypeError ? "Keine Verbindung zu GitHub. Internet prüfen und nochmal versuchen." : x.message;
  }
  btn.disabled = false; if (btn.textContent === "Verbinde …") btn.textContent = "Verbinden";
});

// ---------- Übersicht ----------
function summary(d) {
  if (!d || !d.type) return { t: "Noch leer", s: "" };
  const cut = s => (s || "").replace(/\s+/g, " ").slice(0, 80);
  switch (d.type) {
    case "quote": return { t: cut(d.text) || "Spruch ohne Text", s: cut(d.note) };
    case "photo": return { t: cut(d.caption) || "Foto", s: d.media ? fmtSize(d.size || 0) : "Noch kein Foto ausgewählt" };
    case "video": return { t: cut(d.caption) || "Video", s: d.media ? fmtSize(d.size || 0) : AdventRender.ytId(d.youtube) ? "YouTube-Link" : d.youtube ? "YouTube-Link nicht erkannt" : "Noch kein Video ausgewählt" };
    case "memo": return { t: cut(d.note) || "Sprachmemo", s: d.media ? fmtSize(d.size || 0) : "Noch nichts aufgenommen" };
    case "song": return { t: cut(d.title) || "Song", s: d.url ? cut(d.artist) || "Spotify-Link" : "Noch kein Link" };
    case "voucher": return { t: cut(d.title) || "Gutschein", s: cut(d.text) };
  }
  return { t: d.type, s: "" };
}
function showMain() {
  $("main").hidden = false;
  $("hintEdit").value = meta.hint || "";
  const d = new Date();
  $("lockNote").textContent = d < new Date(2026, 11, 16)
    ? "Bis zum 15.12. kannst du alles ändern und verschieben. Marie bekommt Änderungen, sobald sie den Kalender mit Netz öffnet."
    : "Ihr seid unterwegs. Änderungen kommen nur an, wenn Marie den Kalender mit Netz öffnet.";
  renderDays(); updateStatus();
}
function renderDays() {
  const box = $("days"); box.innerHTML = "";
  for (let n = 1; n <= 24; n++) {
    const d = content.days[n], s = summary(d);
    const b = document.createElement("button");
    b.type = "button"; b.className = "row" + (!d || !d.type ? " empty" : "") + (dirty.has(n) ? " dirty" : "");
    b.innerHTML = `<span class="num">${n}</span><span class="sum"><strong>${esc(s.t)}</strong>${s.s ? `<span>${esc(s.s)}</span>` : ""}</span><span class="chip">${TYPE_LABEL[d?.type || ""]}</span>`;
    b.onclick = () => openDay(n);
    box.appendChild(b);
  }
  const total = Object.values(content.days).reduce((a, d) => a + (d?.size || 0), 0);
  const filled = Object.values(content.days).filter(d => d && d.type).length;
  $("sizeInfo").textContent = `${filled} von 24 Türchen gefüllt · Medien zusammen ${fmtSize(total)} (alles unter etwa 300 MB ist fürs iPhone unproblematisch).`;
}
function updateStatus() {
  const n = dirty.size;
  $("publishBtn").disabled = publishing || n === 0;
  $("status").innerHTML = publishing ? "Wird veröffentlicht …"
    : n ? `<b>${n} Türchen geändert</b>, noch nicht veröffentlicht`
    : content.updated ? `Alles veröffentlicht, zuletzt ${new Date(content.updated).toLocaleString("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "Alles veröffentlicht";
}
window.addEventListener("beforeunload", e => { if (dirty.size || publishing) { e.preventDefault(); e.returnValue = ""; } });

// ---------- Türchen bearbeiten ----------
let cur = 0, stopPrev = null, recorder = null;
async function getMediaEditor(path, mime) {
  if (pending.has(path)) return pending.get(path).url;
  if (mediaUrls.has(path)) return mediaUrls.get(path);
  const plain = await AdventCrypto.decryptBytes(key, await getRaw("data/" + path));
  const u = URL.createObjectURL(new Blob([plain], { type: mime || "application/octet-stream" }));
  mediaUrls.set(path, u); return u;
}
function setDay(n, d) {
  if (!d || !d.type) delete content.days[n]; else content.days[n] = d;
  dirty.add(n); updateStatus();
}
function openDay(n) {
  cur = n; $("edDay").textContent = `${n}. Dezember`;
  $("dayEd").hidden = false; $("dayEd").scrollTop = 0;
  document.body.style.overflow = "hidden";
  drawEditor();
}
function closeDay() {
  if (recorder) { try { recorder.stop(); } catch (e) {} }
  if (stopPrev) { stopPrev(); stopPrev = null; }
  $("dayEd").hidden = true; document.body.style.overflow = "";
  renderDays();
}
$("edClose").onclick = closeDay;

const FIELDS = {
  quote: [["text", "Spruch oder Satz", "area"], ["note", "Kleiner Zusatz darunter (optional)", "line"]],
  photo: [["caption", "Bildunterschrift", "line"], ["note", "Text darunter (optional)", "area"]],
  video: [["youtube", "YouTube-Link (statt eigener Datei)", "url"], ["caption", "Text zum Video", "line"], ["note", "Noch mehr Text (optional)", "area"]],
  memo: [["note", "Text zur Sprachnachricht (optional)", "line"]],
  song: [["url", "Spotify-Link", "url"], ["title", "Titel", "line"], ["artist", "Interpret oder kleiner Satz", "line"], ["note", "Warum dieser Song? (optional)", "area"]],
  voucher: [["title", "Wofür ist der Gutschein?", "line"], ["text", "Details", "area"], ["code", "Rechts unten, z. B. „Gilt bis Silvester“", "line"], ["from", "Links unten (Standard: Von Robin, mit Liebe)", "line"], ["note", "Text unter dem Gutschein (optional)", "area"]]
};
const MEDIA_TYPES = { photo: "image/*", video: "video/*", memo: "audio/*" };

function drawEditor() {
  const n = cur, d = content.days[n] || {}, type = d.type || "";
  const p = $("edPanel");
  const others = Array.from({ length: 24 }, (_, i) => i + 1).filter(i => i !== n)
    .map(i => `<option value="${i}">${i}. Dezember${content.days[i]?.type ? " · " + TYPE_LABEL[content.days[i].type] : " · leer"}</option>`).join("");
  p.innerHTML = `
    <div class="types" role="group" aria-label="Art des Inhalts">
      ${Object.entries(TYPE_LABEL).map(([t, l]) => `<button type="button" data-t="${t}" aria-pressed="${t === type}">${l}</button>`).join("")}
    </div>
    ${type ? `<div class="panel" id="fields">${(FIELDS[type] || []).map(([f, l, kind]) => `<label class="l">${l}${kind === "area"
      ? `<textarea class="field" data-f="${f}" id="f-${f}">${esc(d[f])}</textarea>`
      : `<input class="field" data-f="${f}" id="f-${f}" ${kind === "url" ? `type="url" inputmode="url" autocapitalize="none" placeholder="${f === "youtube" ? "https://youtu.be/…" : "https://open.spotify.com/track/…"}"` : ""} value="${esc(d[f])}">`}</label>`).join("")}</div>` : `<p class="small">Wähle oben, was hinter diesem Türchen stecken soll.</p>`}
    ${MEDIA_TYPES[type] ? `<div class="box" id="mediaBox">
      <div class="row2">
        <label class="btn">${d.media ? "Andere Datei wählen" : "Datei wählen"}<input type="file" id="fileIn" accept="${MEDIA_TYPES[type]}" hidden></label>
        ${type === "memo" ? `<button class="btn ghost" type="button" id="recBtn">Jetzt aufnehmen</button>` : ""}
      </div>
      <div class="rec" id="recState" hidden><span class="recdot"></span><span id="recTime">0:00</span><button class="btn" type="button" id="recStop">Stopp</button></div>
      <p class="small" id="mediaInfo">${d.media ? `Gespeichert: ${fmtSize(d.size || 0)}${pending.has(d.media) ? " (noch nicht veröffentlicht)" : ""}` : "Noch keine Datei."}</p>
      ${d.media ? `<button class="btn ghost" type="button" id="rmMedia">Datei entfernen</button>` : ""}
      ${type === "video" ? `<p class="small">Statt einer Datei kannst du oben auch einen YouTube-Link eintragen. Ist eine Datei gewählt, wird die Datei gezeigt. YouTube-Videos laufen nur mit Netz.</p>` : ""}
      ${type === "video" ? `<p class="small">Tipp für Live Photos: In der Fotos-App das Live Photo öffnen, Teilen, dann „Als Video sichern“. Das Video kannst du hier auswählen. Kurz halten, ideal unter 20 Sekunden.</p>` : ""}
      ${type === "photo" ? `<p class="small">Fotos werden automatisch verkleinert, damit sie wenig Platz brauchen.</p>` : ""}
    </div>` : ""}
    ${type ? `<div class="preview"><h4>So sieht Marie das</h4><div id="prev" class="sheet" style="position:static;visibility:visible;transform:none;width:auto;max-height:none"></div></div>` : ""}
    <div class="box">
      <div class="row2"><label class="l" style="flex:1;min-width:180px">Mit anderem Tag tauschen<select class="field" id="swapSel">${others}</select></label>
      <button class="btn ghost" type="button" id="swapBtn" style="align-self:flex-end">Tauschen</button></div>
    </div>`;

  p.querySelectorAll(".types button").forEach(b => b.onclick = () => {
    const t = b.dataset.t, old = content.days[n] || {};
    if (t === (old.type || "")) return;
    const keep = {};
    ["note", "caption", "text", "title"].forEach(f => { if (old[f]) keep[f] = old[f]; });
    if (MEDIA_TYPES[t] && old.type === t) Object.assign(keep, { media: old.media, mime: old.mime, size: old.size });
    setDay(n, t ? { ...keep, type: t } : null);
    drawEditor();
  });
  p.querySelectorAll("[data-f]").forEach(inp => inp.addEventListener("input", () => {
    const dd = { ...(content.days[n] || {}) };
    const v = inp.value; if (v.trim()) dd[inp.dataset.f] = v; else delete dd[inp.dataset.f];
    setDay(n, dd); schedulePreview();
  }));
  const fi = $("fileIn"); if (fi) fi.onchange = () => fi.files[0] && takeFile(n, fi.files[0]);
  const rb = $("recBtn"); if (rb) rb.onclick = () => record(n);
  const rm = $("rmMedia"); if (rm) rm.onclick = () => {
    const dd = { ...(content.days[n] || {}) };
    if (dd.media && pending.has(dd.media)) { URL.revokeObjectURL(pending.get(dd.media).url); pending.delete(dd.media); }
    delete dd.media; delete dd.mime; delete dd.size;
    setDay(n, dd); drawEditor();
  };
  $("swapBtn").onclick = () => {
    const m = +$("swapSel").value, a = content.days[n], b = content.days[m];
    setDay(n, b ? { ...b } : null); setDay(m, a ? { ...a } : null);
    toast(`${n}. und ${m}. Dezember getauscht.`); drawEditor();
  };
  drawPreview();
}
let prevT = null;
function schedulePreview() { clearTimeout(prevT); prevT = setTimeout(drawPreview, 350); }
async function drawPreview() {
  const box = $("prev"); if (!box) return;
  if (stopPrev) { stopPrev(); stopPrev = null; }
  const d = content.days[cur];
  box.innerHTML = AdventRender.html(d);
  if (d) stopPrev = await AdventRender.wire(box, d, getMediaEditor);
}

async function processImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const max = 1800, s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement("canvas"); cv.width = Math.round(img.naturalWidth * s); cv.height = Math.round(img.naturalHeight * s);
    cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise(res => cv.toBlob(res, "image/jpeg", .85));
    if (!blob) throw new Error("toBlob");
    return blob.size < file.size || !/jpe?g|png|gif|webp/i.test(file.type) ? blob : file;
  } catch (e) {
    if (/heic|heif/i.test(file.type || file.name)) throw new Error("Dieses Foto kann der Browser nicht lesen. Am besten auf dem iPhone oder in Safari auswählen.");
    return file;
  } finally { URL.revokeObjectURL(url); }
}
async function takeFile(n, file, mimeOverride) {
  const d = { ...(content.days[n] || {}) }, info = $("mediaInfo");
  try {
    let blob = file;
    if (d.type === "photo") { info.textContent = "Verkleinere Foto …"; blob = await processImage(file); }
    if (d.type === "video" && file.size > MAX_VIDEO) throw new Error(`Das Video ist ${fmtSize(file.size)} groß. Bitte kürzer schneiden (unter ${fmtSize(MAX_VIDEO)}).`);
    if (d.type === "memo" && file.size > MAX_AUDIO) throw new Error(`Die Aufnahme ist zu groß (${fmtSize(file.size)}).`);
    info.textContent = "Verschlüssele …";
    const mime = mimeOverride || blob.type || (d.type === "video" ? "video/mp4" : d.type === "memo" ? "audio/mp4" : "image/jpeg");
    const enc = await AdventCrypto.encryptBytes(key, await blob.arrayBuffer());
    const path = `m/${rid()}.bin`;
    if (d.media && pending.has(d.media)) { URL.revokeObjectURL(pending.get(d.media).url); pending.delete(d.media); }
    pending.set(path, { enc, url: URL.createObjectURL(new Blob([blob], { type: mime })) });
    Object.assign(d, { media: path, mime, size: enc.length });
    setDay(n, d);
    if (n === cur) drawEditor();
    toast("Datei übernommen. Veröffentlichen nicht vergessen.");
  } catch (e) { info.textContent = e.message; }
}
async function record(n) {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) { toast("Kein Mikrofon-Zugriff. In den Browser-Einstellungen erlauben."); return; }
  const mime = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find(m => window.MediaRecorder?.isTypeSupported?.(m)) || "";
  const chunks = [];
  recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
  const t0 = Date.now(), tick = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); $("recTime") && ($("recTime").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`); }, 250);
  recorder.onstop = () => {
    clearInterval(tick); stream.getTracks().forEach(t => t.stop());
    const type = (recorder.mimeType || mime || "audio/mp4").split(";")[0];
    recorder = null;
    if (chunks.length) takeFile(n, new Blob(chunks, { type }), type);
  };
  recorder.start(1000);
  $("recState").hidden = false; $("recBtn").disabled = true;
  $("recStop").onclick = () => recorder && recorder.stop();
}

// ---------- Veröffentlichen ----------
$("publishBtn").onclick = async () => {
  if (publishing) return;
  publishing = true; updateStatus();
  const prog = $("prog"), bar = prog.querySelector("i"); prog.hidden = false; bar.style.width = "2%";
  try {
    const used = new Set(Object.values(content.days).filter(d => d?.media).map(d => d.media));
    const ups = [...pending.entries()].filter(([p]) => used.has(p));
    const total = ups.reduce((a, [, v]) => a + v.enc.length, 0) + 1000;
    let done = 0;
    for (const [p, v] of ups) {
      $("status").textContent = `Lade hoch … ${fmtSize(done)} von ${fmtSize(total)}`;
      await putFile("data/" + p, AdventCrypto.b64(v.enc), "Medien für den Kalender");
      done += v.enc.length; bar.style.width = Math.max(2, done / total * 95) + "%";
      mediaUrls.set(p, v.url); pending.delete(p);
    }
    content.updated = new Date().toISOString();
    await putJSON("data/content.json", await AdventCrypto.encryptJSON(key, content), "Kalender aktualisiert");
    bar.style.width = "100%";
    dirty.clear();
    // nicht mehr benutzte Medien aufräumen
    try {
      for (const f of await listMedia()) if (!used.has("m/" + f.name) && !pending.has("m/" + f.name)) await deleteFile(f.path, f.sha, "Alte Medien entfernen");
    } catch (e) {}
    toast("Veröffentlicht! In etwa einer Minute ist es online.", 3500);
  } catch (e) {
    toast("Hat nicht geklappt: " + e.message, 6000);
  }
  publishing = false; prog.hidden = true; renderDays(); updateStatus();
};

$("saveHint").onclick = async () => {
  try { meta.hint = $("hintEdit").value.trim(); await putJSON("data/meta.json", meta, "Tipp geändert"); toast("Tipp gespeichert."); }
  catch (e) { toast("Hat nicht geklappt: " + e.message, 5000); }
};
$("logout").onclick = () => {
  if (dirty.size && $("logout").dataset.sure !== "1") { $("logout").dataset.sure = "1"; $("logout").textContent = "Wirklich? Ungespeichertes geht verloren"; return; }
  store.clear(); location.reload();
};

boot();
})();
