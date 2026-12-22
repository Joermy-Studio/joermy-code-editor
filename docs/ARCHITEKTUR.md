# Architektur

![Aufbau des Joermy Code Editors](bilder/architektur.png)

Joermy besteht aus einem Electron-Hauptprozess, einer reinen DOM-Oberfläche und einem
Agent-Loop, der Werkzeugaufrufe ausführt und die Ergebnisse an das Modell zurückgibt.

## Prozesse und Schichten

| Bereich | Datei(en) | Aufgabe |
| --- | --- | --- |
| Hauptprozess | `main.js` | Fenster, Konfiguration, IPC, Start und Verwaltung der Agent-Läufe, Modellserver, Sprache |
| Brücke | `preload.js` | stellt der Oberfläche eine kleine API über `contextBridge` bereit |
| Oberfläche | `renderer/index.html`, `renderer/renderer.js`, `renderer/style.css` | Chats, Verlauf, Header-Popover, Tool-Karten, Einstellungen |
| Modelleinstellungen | `renderer/modelOptions.js`, `renderer/modelSettings.js` | Felder, Grenzen und Darstellung der Sampling- und llama-server-Optionen |
| Agent | `src/agentLoop.js` | ReAct-Schleife: Modell fragen, Werkzeug ausführen, Ergebnis zurückspielen |
| Anbieter | `src/providers/` | `openaiCompatible.js`, `anthropic.js`, `localServer.js`, `localGguf.js`, `ggufInfo.js` |
| Werkzeuge | `src/tools/` | Dateien, Shell, Web, Browser, Desktop, E-Mail, PDF, Obsidian, ComfyUI, MCP, Skills |
| Sprache | `src/speech/` | lokales Whisper für Spracheingabe und TTS für Sprachausgabe |
| Hilfsskript | `scripts/transcribe-to-vault.js` | Transkription von Videolinks in einen Obsidian-Vault ohne Fenster |

## Ein Agent-Lauf

1. Die Oberfläche sendet Aufgabe, aktive Werkzeuge, Projektordner und Chat-Einstellungen
   über die IPC-Brücke an `main.js`.
2. `main.js` bereitet die Verbindung vor. Bei einem lokalen Modell wird der passende
   `llama-server` gestartet und der Kontext ermittelt.
3. `systemPromptFor()` in `src/agentLoop.js` baut den Systemprompt aus Agent-Regeln,
   optionalem Vault-Index, Skills und der chat-eigenen Ergänzung.
4. Der Agent-Loop schickt Nachrichten und Werkzeugdefinitionen an den Anbieter. Die
   Antwort kann Gedanken, Text und Werkzeugaufrufe enthalten.
5. Jeder Werkzeugaufruf wird über `src/tools/` ausgeführt. Die Oberfläche erhält Ereignisse
   für Gedanken, Antworttext, Werkzeugstart, Fortschritt und Ergebnis.
6. Das Ergebnis geht als Werkzeugnachricht zurück an das Modell. Der Loop läuft weiter, bis
   das Modell keine Werkzeuge mehr aufruft, der Nutzer stoppt oder das Schrittlimit greift.

## Anbieter

- **`local-gguf`** (`localServer.js`): startet `llama-server` mit CUDA, verwaltet
  GPU-Layer, Kontext, Cache-Typen und Batch-Größen und spricht den Server über das
  OpenAI-kompatible Format an. Der ältere `localGguf.js`-Pfad bleibt als Rückfall.
- **`openai-compatible`** (`openaiCompatible.js`): übersetzt den internen Nachrichten- und
  Werkzeugaufruf in das OpenAI-Chat-Format. Unterstützt Streaming, Werkzeuge, Bilder und
  optionale Reasoning-Felder.
- **`anthropic`** (`anthropic.js`): nutzt das native Messages-Format mit Werkzeugdefinitionen
  und Streaming.

Eine Verbindung wird in der Oberfläche angelegt und lokal gespeichert. Der Agent-Loop
kennt nur das gemeinsame interne Format und ist damit anbieterunabhängig.

## Werkzeuge und Schalter

Die Werkzeugliste wird pro Chat in `src/tools/index.js` zusammengebaut:

- Immer verfügbar: Dateien, PDF-Export, Websuche, Skills und konfigurierte MCP-Server.
- Mit Vault-Pfad: Obsidian-Werkzeuge und Video-Transkription.
- Optional pro Chat: Shell, Browser, Computer Use, E-Mail, ComfyUI und Roblox Studio MCP.

Schreibende Dateiwerkzeuge sind auf den Projektordner begrenzt. Das Shell-Werkzeug startet
im Projektordner, ist aber ausdrücklich keine Sandbox. Das E-Mail-Werkzeug verlangt vor
jedem Versand einen zuvor bestätigten Entwurf mit identischem Inhalt.

## Speicherung

Die App speichert Konfiguration, Verbindungen, Chats und Einstellungen als JSON im
Benutzerordner der App (`freeagent-config.json`). Die portable Variante legt ihre Daten
neben der ausführbaren Datei unter `FAIG-Data` ab. Schlüssel werden im Klartext gespeichert;
die Datei ist nicht Teil des Repositories.

## Oberfläche

Die Oberfläche ist eine einzelne HTML-Seite mit eigenem CSS und JavaScript, ohne Framework
und ohne Build-Schritt. Gespeicherte Chats werden aus der Konfiguration neu aufgebaut:
Gedankenblöcke, Antwortblasen, Werkzeugkarten mit Diff oder Befehlsausgabe und die
Statistikzeile unter jeder Antwort.

## Erweitern

- Neues Werkzeug: Datei unter `src/tools/` ergänzen, in `src/tools/index.js` registrieren
  und bei Bedarf einen Schalter in `renderer/index.html` sowie in `chats:updateSettings`
  ergänzen.
- Neuer Anbieter: Adapter in `src/providers/` anlegen, in `src/providers/index.js`
  eintragen und in der Oberfläche eine Vorlage ergänzen.
- Neue Modelleinstellung: Option in `renderer/modelOptions.js` definieren und im Adapter
  auswerten.
