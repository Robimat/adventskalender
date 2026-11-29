// Verschlüsselung für Inhalte und Medien (AES-GCM, Schlüssel per PBKDF2 aus dem Passwort).
// Wird von der Kalender-App und vom Editor gemeinsam benutzt.
const AdventCrypto = (() => {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const ITER = 210000;

  const b64 = buf => {
    const bytes = new Uint8Array(buf); let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const unb64 = str => Uint8Array.from(atob(str), c => c.charCodeAt(0));

  async function deriveKey(password, saltB64) {
    const base = await crypto.subtle.importKey("raw", enc.encode(password.trim().toLowerCase()), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt: unb64(saltB64), iterations: ITER, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  }
  const exportKey = async key => b64(await crypto.subtle.exportKey("raw", key));
  const importKey = raw => crypto.subtle.importKey("raw", unb64(raw), { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
  const newSalt = () => b64(crypto.getRandomValues(new Uint8Array(16)));

  async function encryptJSON(key, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(obj)));
    return { iv: b64(iv), ct: b64(ct) };
  }
  async function decryptJSON(key, env) {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(env.iv) }, key, unb64(env.ct));
    return JSON.parse(dec.decode(pt));
  }
  // Medien: 12 Byte IV + Ciphertext in einer Datei
  async function encryptBytes(key, buf) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, buf));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return out;
  }
  async function decryptBytes(key, buf) {
    const u = new Uint8Array(buf);
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: u.subarray(0, 12) }, key, u.subarray(12));
  }
  return { b64, unb64, deriveKey, exportKey, importKey, newSalt, encryptJSON, decryptJSON, encryptBytes, decryptBytes };
})();
