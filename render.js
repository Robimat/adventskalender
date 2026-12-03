// Zeichnet den Inhalt eines Türchens. Von App und Editor-Vorschau gemeinsam benutzt.
// getMedia(path, mime) muss eine Promise auf eine Blob-URL liefern.
const AdventRender = (() => {
  const TYPES = { quote: "Kurz gesagt", photo: "Weißt du noch?", song: "Ohren auf", memo: "Hör mal", video: "Film ab", voucher: "Für dich, einlösbar" };
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ICON = {
    quote: '<path d="M7 7h4v4c0 3-2 5-4 6M15 7h4v4c0 3-2 5-4 6"/>',
    photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
    song: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    memo: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>',
    voucher: '<rect x="3" y="8" width="18" height="13" rx="1"/><path d="M12 8v13M3 12h18M12 8C10 4 6 4 7 7s5 1 5 1 4 2 5-1-3-3-5 1"/>',
    none: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>'
  };
  const icon = t => `<svg viewBox="0 0 24 24" fill="none" stroke="#ffbf7a" stroke-width="2">${ICON[t] || ICON.none}</svg>`;
  // YouTube-ID aus allen üblichen Link-Formen (watch, youtu.be, shorts, embed)
  const ytId = url => {
    if (!url) return "";
    const m = String(url).match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : "";
  };
  const note = c => c.note ? `<p class="note">${esc(c.note)}</p>` : "";

  function html(c) {
    if (!c || !c.type) return `<div class="empty">Hier wird noch gebastelt. Schau später nochmal rein!</div>`;
    switch (c.type) {
      case "quote": return `<div class="card"><p class="quote">${esc(c.text)}</p>${note(c)}</div>`;
      case "photo": return `<div class="stack"><div class="polaroid"><img data-media alt="${esc(c.caption || "Foto")}">${c.caption ? `<p>${esc(c.caption)}</p>` : ""}</div>${note(c)}</div>`;
      case "video": {
        const yt = !c.media && ytId(c.youtube);
        const player = yt
          ? `<div class="video yt"><iframe src="https://www.youtube-nocookie.com/embed/${yt}?playsinline=1&rel=0" title="YouTube-Video" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
             <a class="btn ghost" href="https://www.youtube.com/watch?v=${yt}" target="_blank" rel="noopener">Auf YouTube öffnen</a>`
          : `<div class="video"><video data-media playsinline loop muted autoplay preload="auto"></video><button class="mute" type="button">Ton an</button></div>`;
        return `<div class="stack">${player}${c.caption ? `<p class="note">${esc(c.caption)}</p>` : ""}${note(c)}</div>`;
      }
      case "memo": return `<div class="card"><div class="player"><button class="play" type="button" aria-label="Abspielen">
          <svg viewBox="0 0 24 24" fill="#1c0d34"><path d="M7 4l13 8-13 8z"/></svg></button>
          <div class="wave">${Array.from({ length: 28 }, (_, i) => `<i style="height:${20 + Math.abs(Math.sin(i * 1.7)) * 80}%"></i>`).join("")}</div></div>
          <span class="time">0:00</span>${note(c)}<audio data-media preload="auto"></audio></div>`;
      case "song": return `<div class="card"><div class="song"><div class="cover"></div><div><h3>${esc(c.title || "Ein Song für dich")}</h3>${c.artist ? `<p>${esc(c.artist)}</p>` : ""}</div></div>
          ${c.url ? `<a class="btn" href="${esc(c.url)}" target="_blank" rel="noopener">Ab zu Spotify</a>` : ""}${note(c)}</div>`;
      case "voucher": return `<div class="stack"><div class="voucher"><small>Gutschein</small><h3>${esc(c.title)}</h3>${c.text ? `<p>${esc(c.text)}</p>` : ""}
          <div class="code"><span>${esc(c.from || "Von Robin, mit Liebe")}</span><span>${esc(c.code || "")}</span></div></div>${note(c)}</div>`;
    }
    return `<div class="empty">Unbekannter Inhalt.</div>`;
  }

  // Medien laden und Steuerelemente verdrahten. Gibt eine Aufräumfunktion zurück.
  async function wire(root, c, getMedia) {
    const el = root.querySelector("[data-media]");
    let cleanup = () => {};
    if (!el || !c.media) return cleanup;
    try {
      const url = await getMedia(c.media, c.mime);
      el.src = url;
      if (c.type === "video") {
        const btn = root.querySelector(".mute");
        el.play?.().catch(() => {});
        btn.onclick = () => { el.muted = !el.muted; if (!el.muted) { el.currentTime = 0; el.play().catch(() => {}); } btn.textContent = el.muted ? "Ton an" : "Ton aus"; };
        cleanup = () => el.pause();
      }
      if (c.type === "memo") {
        const play = root.querySelector(".play"), bars = [...root.querySelectorAll(".wave i")], time = root.querySelector(".time");
        const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
        const PLAY = '<svg viewBox="0 0 24 24" fill="#1c0d34"><path d="M7 4l13 8-13 8z"/></svg>', PAUSE = '<svg viewBox="0 0 24 24" fill="#1c0d34"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
        play.onclick = () => { el.paused ? el.play().catch(() => {}) : el.pause(); };
        el.onplay = () => play.innerHTML = PAUSE;
        el.onpause = el.onended = () => play.innerHTML = PLAY;
        el.ontimeupdate = () => {
          const d = isFinite(el.duration) ? el.duration : 0, p = d ? el.currentTime / d : 0;
          bars.forEach((b, i) => b.classList.toggle("on", i / bars.length < p));
          time.textContent = d ? `${fmt(el.currentTime)} / ${fmt(d)}` : fmt(el.currentTime);
        };
        cleanup = () => el.pause();
      }
    } catch (e) {
      el.replaceWith(Object.assign(document.createElement("p"), { className: "note", textContent: "Das hier konnte gerade nicht geladen werden. Einmal mit Internet öffnen, dann klappt's." }));
    }
    return cleanup;
  }
  return { TYPES, html, wire, icon, esc, ytId };
})();
