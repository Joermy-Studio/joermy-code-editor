# Joermy Code Editor

![Joermy Code Editor – Übersicht](docs/bilder/uebersicht.png)

Joermy ist ein lokaler KI-Coding-Agent als Desktop-App. Man öffnet die App, wählt ein
Modell und einen Projektordner und beschreibt die Aufgabe im Chat. Der Agent liest und
schreibt Dateien, führt Befehle aus, sucht im Web und zeigt jeden Schritt nachvollziehbar
als Gedanken- und Werkzeugkarte mit Diff an.

Die Oberfläche läuft mit Electron; die Modelle laufen wahlweise lokal über `llama-server`
(GGUF) oder über eine OpenAI-kompatible beziehungsweise Anthropic-API. Es gibt kein fest
eingebautes Konto und kein Abo.

## Funktionen

- **Lokale Modelle:** GGUF-Dateien über `llama-server`. Die Automatik legt alle Layer auf
  die GPU und wählt den größten passenden Kontext. Der Server-Pfad lässt sich über
  `JORMY_LLAMA_SERVER` setzen; zusätzlich werden lokale Installationen und LM Studio
  erkannt.
- **Modell-Einstellungen:** GPU-Layer, Kontextlänge, K- und V-Cache-Typ, Batch-Größe,
  spekulatives Dekodieren, Temperatur, Denk-Budget und eigene `llama-server`-Argumente.
- **Anbieter:** OpenAI-kompatible APIs (zum Beispiel OpenRouter, Ollama oder LM Studio)
  und die native Anthropic-API. Basis-URL, Schlüssel und Modell werden pro Verbindung
  gespeichert.
- **Werkzeuge:** Dateien lesen, schreiben und bearbeiten, Websuche, PDF-Export, Skills,
  MCP-Server und optional Shell, Browser, Computer Use, E-Mail, Obsidian-Vault, Video-
  Transkription, ComfyUI und Roblox Studio MCP.
- **Mehrere Chats:** Jeder Chat hat eigenes Modell, eigenen Projektordner und eigene
  Einstellungen. Chats können parallel laufen, während ein anderes Modell noch lädt.
- **Nachvollziehbar:** Gedanken und Antworten streamen live; jede Dateiänderung erscheint
  als Karte mit Zeilen, Diff und Dauer. Unter jeder Antwort stehen Zeit, Tempo, Tokens
  und Kontextgröße.
- **Lange Aufgaben:** Auto-Compact fasst ältere Nachrichten für das Modell zusammen;
  „Unendlicher Output“ schreibt über das Token-Limit hinaus weiter.
- **Gesprächsmodus:** Spracheingabe über lokales Whisper und Sprachausgabe über lokales TTS.

## Vorschau

| Chat mit Werkzeugkarten | Einstellungen |
| --- | --- |
| ![Chat mit Gedanken- und Werkzeugkarten](docs/bilder/chat.png) | ![Verbindungen und Einstellungen](docs/bilder/einstellungen.png) |

![Architektur des Joermy Code Editors](docs/bilder/architektur.png)

## Starten

Voraussetzungen:

- Node.js 20 oder neuer mit npm
- Windows für die Desktop-Werkzeuge (Shell, Computer Use, PowerShell-basierte Funktionen);
  die reine Chat-Oberfläche läuft auch auf Linux und macOS
- Für lokale Modelle: `llama-server` aus llama.cpp, erreichbar über `JORMY_LLAMA_SERVER`
  oder eine lokale Installation

```bash
npm install
npm start
```

Unter Windows startet `Start.bat` ebenfalls `npm start`.

Anwendung bauen:

```bash
npm run build
npm run build:portable
```

## Einrichten

1. **Einstellungen** öffnen und unter *Connections* eine Verbindung anlegen:
   - *Lokales GGUF-Modell*: Ordner mit den `.gguf`-Dateien wählen.
   - *OpenAI-kompatibel*: Basis-URL, API-Schlüssel und Modell eintragen.
   - *Anthropic*: API-Schlüssel und Modell eintragen.
2. Oben im Chat Connection, Modell und Projektordner wählen.
3. Unter *Tools* die gewünschten Werkzeuge aktivieren.
4. Optional unter *Vault* einen Obsidian-Ordner hinterlegen.

Ein Abo bei einem Chat-Anbieter ersetzt keinen API-Schlüssel: API-Zugriff wird getrennt
abgerechnet und braucht einen eigenen Schlüssel.

## Sicherheit

- API-Schlüssel, E-Mail-Zugang und Einstellungen liegen unverschlüsselt im Benutzerordner
  der App. Die Datei gehört nicht ins Repository.
- Shell, Browser, Computer Use, E-Mail, ComfyUI und Studio MCP sind standardmäßig aus.
- Der Projektordner ist bei aktiviertem Shell-Werkzeug ein Startpunkt, keine Sandbox.
- Computer Use lehnt Passwortfelder ab.
- `email_send` verschickt nur, wenn in einer vorherigen Nachricht genau derselbe Entwurf
  bestätigt wurde; das ist im Code erzwungen.
- Browser-Werkzeuge nutzen ein eigenes Profil ohne persönliche Logins.

## Dokumentation

- [Architektur](docs/ARCHITEKTUR.md): Prozesse, Agent-Loop, Anbieter, Werkzeuge, Datenfluss
- [Werkzeuge](docs/WERKZEUGE.md): alle Werkzeuggruppen und ihre Schalter
- [Lizenz](LICENSE): MIT

## Aufbau

```text
main.js                 Electron-Hauptprozess: Fenster, Konfiguration, IPC, Läufe
preload.js              Brücke zwischen Hauptprozess und Oberfläche
renderer/               Oberfläche: HTML, CSS, Chat- und Modelleinstellungen
src/agentLoop.js        Agent-Loop: Anfrage, Werkzeugaufruf, Antwort, Auto-Compact
src/providers/          Lokal (llama-server), OpenAI-kompatibel, Anthropic
src/tools/              Datei-, Web-, Shell-, Browser-, Desktop-, E-Mail- und weitere Werkzeuge
src/speech/             Lokales Whisper und TTS
scripts/                Hilfsskript für Batch-Transkriptionen
docs/                   Dokumentation und Bilder
```

## Lizenz

MIT, siehe [LICENSE](LICENSE).
