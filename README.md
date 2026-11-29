# Maries Adventskalender

Offline-fähige Web-App (PWA) für den Advent 2026.

- `index.html` – der Kalender für Marie. Einmal in Safari öffnen, „Zum Home-Bildschirm“, Zauberwort eingeben. Danach läuft er ohne Netz.
- `editor.html` – die Werkstatt für Robin zum Befüllen (Mac oder iPhone). Speichert per GitHub-API direkt in dieses Repository.
- `data/` – Inhalte und Medien, mit dem Zauberwort verschlüsselt (AES-GCM). Ohne Zauberwort ist hier nichts lesbar.

Testen mit anderem Datum: `index.html?heute=2026-12-10`
