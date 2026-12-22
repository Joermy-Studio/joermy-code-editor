# Werkzeuge

Die Werkzeugliste hängt vom Chat und von den aktivierten Schaltern ab. Immer verfügbare
Werkzeuge benötigen keine Freigabe; optionale Werkzeuge werden im Header unter *Tools*
eingeschaltet.

## Dateien

Immer aktiv und auf den Projektordner begrenzt:

| Werkzeug | Aufgabe |
| --- | --- |
| `list_dir` | Ordner auflisten |
| `read_file` | Datei lesen, optional mit Zeilenbereich |
| `write_file` | Datei schreiben oder anlegen |
| `str_replace_in_file` | Textabschnitt ersetzen |
| `make_dir` | Ordner anlegen |

## Web, PDF und Skills

| Werkzeug | Aufgabe |
| --- | --- |
| `web_search` | Websuche |
| `web_fetch` | Webseite abrufen und als Text lesen |
| `export_pdf` | Inhalt als PDF im Projektordner speichern |
| `skill_read` | Skill aus dem Skill-Verzeichnis lesen |

## MCP-Server

Immer verfügbar, sofern eine gemeinsame MCP-Konfiguration vorhanden ist:

| Werkzeug | Aufgabe |
| --- | --- |
| `mcp_list_tools` | Werkzeuge der konfigurierten MCP-Server anzeigen |
| `mcp_call_tool` | Werkzeug eines MCP-Servers aufrufen |

## Obsidian-Vault

Nur verfügbar, wenn in den Einstellungen ein Vault-Ordner hinterlegt ist. Alle Zugriffe sind
auf diesen Ordner begrenzt.

| Werkzeug | Aufgabe |
| --- | --- |
| `obsidian_search_notes` | Notizen durchsuchen |
| `obsidian_read_note` | Notiz lesen |
| `obsidian_write_note` | Notiz anlegen oder schreiben |
| `obsidian_edit_note` | Notiz bearbeiten |
| `obsidian_move_note` | Notiz verschieben |
| `obsidian_list_links` | Wikilinks einer Notiz anzeigen |
| `obsidian_list_by_tag` | Notizen nach Tag finden |
| `obsidian_save_video_note` | Video laden, lokal transkribieren und als Notiz speichern |

## Optionale Werkzeuge

### Shell

| Werkzeug | Aufgabe |
| --- | --- |
| `run_command` | Befehl im Projektordner starten, asynchron stoppbar |

Standardmäßig aus. Der Projektordner ist nur der Startpunkt, keine Sandbox.

### Browser

Eigenes Browserprofil ohne persönliche Anmeldungen. Standardmäßig aus.

| Werkzeug | Aufgabe |
| --- | --- |
| `browser_navigate` | Seite öffnen |
| `browser_read_page` | Seiteninhalt lesen |
| `browser_click` | Element anklicken |
| `browser_type` | Text eingeben |

### Computer Use

Steuert den Windows-Desktop. Standardmäßig aus; Passwortfelder werden abgelehnt.

| Werkzeug | Aufgabe |
| --- | --- |
| `desktop_windows` | Offene Fenster auflisten |
| `desktop_focus_window` | Fenster in den Vordergrund holen |
| `desktop_screenshot` | Bildschirmfoto aufnehmen |
| `desktop_read` | Bedienelemente und Text lesen |
| `desktop_click` | Mausklick ausführen |
| `desktop_type` | Text tippen |
| `desktop_key` | Taste drücken |
| `desktop_scroll` | Scrollen |
| `desktop_open` | Datei oder URL öffnen |

### E-Mail

Standardmäßig aus; benötigt ein SMTP-Konto in den Einstellungen.

| Werkzeug | Aufgabe |
| --- | --- |
| `email_preview` | Entwurf anzeigen und bestätigen lassen |
| `email_send` | Bestätigten Entwurf versenden |

`email_send` prüft, ob in einer vorherigen Nachricht genau derselbe Entwurf bestätigt wurde.

### ComfyUI

Standardmäßig aus; benötigt die Adresse eines laufenden ComfyUI-Servers und einen
Workflow-Ordner.

| Werkzeug | Aufgabe |
| --- | --- |
| `comfyui_list_workflows` | Workflows im Ordner auflisten |
| `comfyui_inspect_workflow` | Workflow prüfen |
| `comfyui_queue_batch` | Workflow mehrfach einreihen |
| `comfyui_queue_status` | Status der Warteschlange abfragen |

### Roblox Studio MCP

Standardmäßig aus; verbindet sich mit dem eingebauten MCP-Server einer offenen
Roblox-Studio-Sitzung.

| Werkzeug | Aufgabe |
| --- | --- |
| `studio_mcp_list_tools` | Werkzeuge der Studio-Sitzung auflisten |
| `studio_mcp_call_tool` | Werkzeug in Studio aufrufen |

## Modi

- **Auto-Compact:** Fasst ältere Nachrichten zusammen, wenn der Kontext knapp wird.
- **Unendlicher Output:** Setzt eine Antwort fort, die am Token-Limit abgebrochen ist.
- **Autopilot:** Plant größere Aufgaben mit einer Roadmap und arbeitet Punkte nacheinander ab.
- **Gesprächsmodus:** Spracheingabe und Sprachausgabe, lokal über Whisper und TTS.
