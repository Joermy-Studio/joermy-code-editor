const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const MAX_ELEMENTS = 80;
const SCREENSHOT_MAX_WIDTH = 1280;

let lastElements = [];
let lastScale = 1;

const COMMON_PS = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class JormyDesktop {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, int d, UIntPtr e);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int l, t, r, b; }
  [StructLayout(LayoutKind.Sequential)] public struct GUITHREADINFO { public int cbSize, flags; public IntPtr hwndActive, hwndFocus, hwndCapture, hwndMenuOwner, hwndMoveSize, hwndCaret; public RECT rcCaret; }
  [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint t, ref GUITHREADINFO i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
  [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit, Size = 40)] struct INPUT { [FieldOffset(0)] public uint type; [FieldOffset(8)] public KEYBDINPUT ki; }
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);
  static void Press(ushort vk, ushort scan, uint flags) {
    var down = new INPUT(); down.type = 1; down.ki.wVk = vk; down.ki.wScan = scan; down.ki.dwFlags = flags;
    var up = down; up.ki.dwFlags = flags | 2;
    SendInput(2, new[] { down, up }, Marshal.SizeOf(typeof(INPUT)));
  }
  // Unicode input: independent of the keyboard layout, SendKeys lost ^ and dead keys on German Windows.
  public static void TypeText(string text) {
    foreach (char c in text) {
      if (c == 13) continue;
      if (c == 10) Press(0x0D, 0, 0);
      else if (c == 9) Press(0x09, 0, 0);
      else Press(0, c, 4);
      System.Threading.Thread.Sleep(4);
    }
  }
  // Classic Windows edit fields: EM_GETPASSWORDCHAR tells, UI Automation does not see them.
  public static bool FocusIsPassword() {
    var g = new GUITHREADINFO(); g.cbSize = Marshal.SizeOf(g);
    if (!GetGUIThreadInfo(0, ref g) || g.hwndFocus == IntPtr.Zero) return false;
    var s = new System.Text.StringBuilder(128); GetClassName(g.hwndFocus, s, 128);
    return s.ToString().ToUpperInvariant().Contains("EDIT") && SendMessage(g.hwndFocus, 0xD2, IntPtr.Zero, IntPtr.Zero) != IntPtr.Zero;
  }
}
"@
[void][JormyDesktop]::SetProcessDPIAware()
`;

function runPowerShell(body, input, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const script = `${COMMON_PS}\n$in = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:JORMY_INPUT)) | ConvertFrom-Json\n${body}`;
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: 16 * 1024 * 1024,
        encoding: 'utf8',
        env: { ...process.env, JORMY_INPUT: Buffer.from(JSON.stringify(input || {}), 'utf8').toString('base64') }
      },
      (err, stdout, stderr) => {
        if (err) reject(new Error(String(stderr || err.message).trim().split(/\r?\n/).slice(0, 4).join(' ')));
        else resolve(String(stdout).trim());
      }
    );
  });
}

const PS_SCREENSHOT = `
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$full = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
$g = [System.Drawing.Graphics]::FromImage($full)
$g.CopyFromScreen($screen.Location, [System.Drawing.Point]::Empty, $screen.Size)
$g.Dispose()
$scale = [Math]::Min(1.0, [double]$in.maxWidth / $screen.Width)
$w = [int]($screen.Width * $scale); $h = [int]($screen.Height * $scale)
$small = New-Object System.Drawing.Bitmap $w, $h
$g2 = [System.Drawing.Graphics]::FromImage($small)
$g2.InterpolationMode = 'HighQualityBicubic'
$g2.DrawImage($full, 0, 0, $w, $h)
$g2.Dispose(); $full.Dispose()
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$params = New-Object System.Drawing.Imaging.EncoderParameters 1
$params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 80L
$small.Save($in.path, $codec, $params)
$small.Dispose()
@{ width = $w; height = $h; screenWidth = $screen.Width; screenHeight = $screen.Height; scale = $scale } | ConvertTo-Json -Compress
`;

const PS_WINDOWS = `
$fg = [JormyDesktop]::GetForegroundWindow().ToInt64()
$list = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | ForEach-Object {
  @{ pid = $_.Id; name = $_.ProcessName; title = $_.MainWindowTitle; active = ($_.MainWindowHandle.ToInt64() -eq $fg) }
}
if (-not $list) { $list = @() }
ConvertTo-Json -Compress -InputObject @($list)
`;

const PS_FOCUS = `
$needle = [string]$in.title
$p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -and ($_.MainWindowTitle -like "*$needle*" -or $_.ProcessName -like "*$needle*") } | Select-Object -First 1
if (-not $p) { throw "Kein Fenster mit '$needle' gefunden." }
$h = $p.MainWindowHandle
if ([JormyDesktop]::IsIconic($h)) { [void][JormyDesktop]::ShowWindow($h, 9) }
# Windows only lets the foreground process hand over focus; an ALT press unlocks that.
[System.Windows.Forms.SendKeys]::SendWait('%')
[void][JormyDesktop]::SetForegroundWindow($h)
Start-Sleep -Milliseconds 250
@{ title = $p.MainWindowTitle; active = ([JormyDesktop]::GetForegroundWindow() -eq $h) } | ConvertTo-Json -Compress
`;

const PS_READ = `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::FromHandle([JormyDesktop]::GetForegroundWindow())
$title = $root.Current.Name
$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
$wanted = 'Button','Edit','Hyperlink','MenuItem','ComboBox','CheckBox','RadioButton','ListItem','TabItem','TreeItem','Text','Document','Slider','SplitButton'
$items = New-Object System.Collections.ArrayList
$queue = New-Object System.Collections.Queue
$queue.Enqueue($root)
$seen = 0
$until = (Get-Date).AddSeconds(8)
while ($queue.Count -gt 0 -and $items.Count -lt [int]$in.max -and $seen -lt 4000 -and (Get-Date) -lt $until) {
  $node = $queue.Dequeue(); $seen++
  try {
    $c = $node.Current
    $type = $c.ControlType.ProgrammaticName -replace 'ControlType\\.', ''
    # Classic Windows controls arrive as anonymous panes: their window class says what they are.
    if ($type -eq 'Pane') {
      if ($c.ClassName -match 'EDIT|RichEdit') { $type = 'Edit' }
      elseif ($c.ClassName -match 'BUTTON') { $type = 'Button' }
      elseif ($c.ClassName -match 'COMBOBOX') { $type = 'ComboBox' }
      elseif ($c.ClassName -match 'LISTBOX|SysListView') { $type = 'ListItem' }
      elseif ($c.ClassName -match 'STATIC') { $type = 'Text' }
    }
    $r = $c.BoundingRectangle
    if ((($wanted -contains $type) -or ($type -eq 'Pane' -and $c.Name)) -and -not $c.IsOffscreen -and $r.Width -gt 1 -and $r.Height -gt 1 -and -not [double]::IsInfinity($r.X)) {
      $text = $c.Name
      if (-not $text) { $text = $c.HelpText }
      if ($text -or $type -eq 'Edit' -or $type -eq 'Document') {
        if ($text -and $text.Length -gt 90) { $text = $text.Substring(0, 90) }
        [void]$items.Add(@{ type = $type; text = $text; x = [int]($r.X + $r.Width / 2); y = [int]($r.Y + $r.Height / 2); enabled = $c.IsEnabled })
      }
    }
    $child = $walker.GetFirstChild($node)
    while ($child -ne $null) { $queue.Enqueue($child); $child = $walker.GetNextSibling($child) }
  } catch {}
}
@{ title = $title; elements = @($items) } | ConvertTo-Json -Compress -Depth 4
`;

const PS_CLICK = `
$left = 0x02, 0x04; $right = 0x08, 0x10
$pair = if ($in.button -eq 'right') { $right } else { $left }
[void][JormyDesktop]::SetCursorPos([int]$in.x, [int]$in.y)
Start-Sleep -Milliseconds 60
$times = if ($in.double) { 2 } else { 1 }
for ($i = 0; $i -lt $times; $i++) {
  [JormyDesktop]::mouse_event($pair[0], 0, 0, 0, [UIntPtr]::Zero)
  [JormyDesktop]::mouse_event($pair[1], 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 70
}
'ok'
`;

const PS_FOCUSED_IS_PASSWORD = `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$f = [System.Windows.Automation.AutomationElement]::FocusedElement
if (($f -and $f.Current.IsPassword) -or [JormyDesktop]::FocusIsPassword()) { 'ja' } else { 'nein' }
`;

const PS_SENDKEYS = `
[System.Windows.Forms.SendKeys]::SendWait([string]$in.keys)
Start-Sleep -Milliseconds 120
'ok'
`;

const PS_SCROLL = `
[void][JormyDesktop]::SetCursorPos([int]$in.x, [int]$in.y)
[JormyDesktop]::mouse_event(0x0800, 0, 0, [int]$in.delta, [UIntPtr]::Zero)
'ok'
`;

function escapeSendKeys(text) {
  return String(text)
    .replace(/[+^%~(){}[\]]/g, (c) => `{${c}}`)
    .replace(/\r?\n/g, '{ENTER}')
    .replace(/\t/g, '{TAB}');
}

const NAMED_KEYS = {
  enter: 'ENTER', return: 'ENTER', tab: 'TAB', esc: 'ESC', escape: 'ESC', space: ' ', backspace: 'BACKSPACE', delete: 'DELETE', entf: 'DELETE',
  up: 'UP', down: 'DOWN', left: 'LEFT', right: 'RIGHT', home: 'HOME', end: 'END', pageup: 'PGUP', pagedown: 'PGDN', insert: 'INSERT'
};
for (let i = 1; i <= 12; i++) NAMED_KEYS[`f${i}`] = `F${i}`;

function toSendKeysCombo(combo) {
  const parts = String(combo || '').toLowerCase().split('+').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) throw new Error('keys darf nicht leer sein.');
  const key = parts.pop();
  let prefix = '';
  for (const mod of parts) {
    if (mod === 'ctrl' || mod === 'strg' || mod === 'control') prefix += '^';
    else if (mod === 'shift' || mod === 'umschalt') prefix += '+';
    else if (mod === 'alt') prefix += '%';
    else throw new Error(`Unbekannte Sondertaste "${mod}". Erlaubt: ctrl, shift, alt.`);
  }
  const named = NAMED_KEYS[key];
  if (named) return `${prefix}${named === ' ' ? ' ' : `{${named}}`}`;
  if (key.length === 1) return `${prefix}${escapeSendKeys(key)}`;
  throw new Error(`Unbekannte Taste "${key}".`);
}

function resolvePoint({ index, x, y }) {
  if (index !== undefined && index !== null && index !== '') {
    const el = lastElements[Number(index)];
    if (!el) throw new Error(`Nummer ${index} gibt es nicht. Zuerst desktop_read aufrufen, die Nummern gelten nur für die letzte Liste.`);
    return { x: el.x, y: el.y, label: `[${index}] ${el.type} "${el.text || ''}"` };
  }
  if (x === undefined || y === undefined) throw new Error('Entweder index (aus desktop_read) oder x und y (aus dem Screenshot) angeben.');
  return { x: Math.round(Number(x) / lastScale), y: Math.round(Number(y) / lastScale), label: `Punkt ${x},${y}` };
}

function fail(err) {
  return `FEHLER: ${err.message || err}`;
}

function buildDesktopTools({ screenshotDir } = {}) {
  const dir = screenshotDir || path.join(os.tmpdir(), 'jormy-desktop');
  return [
    {
      name: 'desktop_screenshot',
      description:
        'Macht einen Screenshot des Hauptbildschirms. Modelle mit Bildeingabe sehen ihn direkt; x/y für desktop_click beziehen sich auf dieses Bild. Ohne Bildeingabe stattdessen desktop_read benutzen.',
      parameters: { type: 'object', properties: {} },
      execute: async () => {
        try {
          fs.mkdirSync(dir, { recursive: true });
          const file = path.join(dir, `bildschirm-${Date.now()}.jpg`);
          const info = JSON.parse(await runPowerShell(PS_SCREENSHOT, { path: file, maxWidth: SCREENSHOT_MAX_WIDTH }));
          lastScale = info.scale || 1;
          return {
            text: `Screenshot: ${info.width}x${info.height} Pixel (Bildschirm ${info.screenWidth}x${info.screenHeight}). Datei: ${file}`,
            imagePath: file
          };
        } catch (err) {
          return fail(err);
        }
      }
    },
    {
      name: 'desktop_windows',
      description: 'Listet alle offenen Fenster mit Titel und Programmname. Das aktive ist markiert.',
      parameters: { type: 'object', properties: {} },
      execute: async () => {
        try {
          const list = JSON.parse(await runPowerShell(PS_WINDOWS));
          if (!list.length) return 'Keine Fenster gefunden.';
          return list.map((w) => `${w.active ? '* ' : '  '}${w.title} (${w.name})`).join('\n');
        } catch (err) {
          return fail(err);
        }
      }
    },
    {
      name: 'desktop_focus_window',
      description: 'Holt ein Fenster nach vorne. title ist ein Teil des Fenstertitels oder Programmnamens.',
      parameters: { type: 'object', properties: { title: { type: 'string', description: 'Teil des Fenstertitels, z. B. "Editor"' } }, required: ['title'] },
      execute: async ({ title }) => {
        try {
          const r = JSON.parse(await runPowerShell(PS_FOCUS, { title }));
          return r.active ? `OK: "${r.title}" ist jetzt aktiv.` : `FEHLER: Windows hat den Fokus für "${r.title}" verweigert. Das Fenster einmal anklicken lassen oder mit desktop_screenshot prüfen.`;
        } catch (err) {
          return fail(err);
        }
      }
    },
    {
      name: 'desktop_read',
      description:
        'Liest die Bedienelemente des aktiven Fensters als nummerierte Liste (Knöpfe, Felder, Links, Text). Die Nummern sind für desktop_click. Geht auch ohne Bildeingabe. Nach jeder Änderung neu aufrufen.',
      parameters: { type: 'object', properties: {} },
      execute: async () => {
        try {
          const r = JSON.parse(await runPowerShell(PS_READ, { max: MAX_ELEMENTS }));
          lastElements = Array.isArray(r.elements) ? r.elements : r.elements ? [r.elements] : [];
          lastScale = lastScale || 1;
          const lines = lastElements.map((e, i) => `[${i}] ${e.type}${e.enabled === false ? ' (gesperrt)' : ''}${e.text ? ` "${e.text}"` : ''}`);
          return `Aktives Fenster: ${r.title || '(ohne Titel)'}\n${lines.length ? lines.join('\n') : '(keine lesbaren Elemente, dann desktop_screenshot nutzen)'}`;
        } catch (err) {
          return fail(err);
        }
      }
    },
    {
      name: 'desktop_click',
      description: 'Klickt auf ein Element. Entweder index aus desktop_read, oder x und y aus dem letzten Screenshot.',
      parameters: {
        type: 'object',
        properties: {
          index: { type: 'integer', description: 'Nummer aus desktop_read' },
          x: { type: 'integer', description: 'x im Screenshot' },
          y: { type: 'integer', description: 'y im Screenshot' },
          button: { type: 'string', enum: ['left', 'right'], description: 'Standard: left' },
          double: { type: 'boolean', description: 'Doppelklick' }
        }
      },
      execute: async (args) => {
        try {
          const p = resolvePoint(args);
          await runPowerShell(PS_CLICK, { x: p.x, y: p.y, button: args.button || 'left', double: !!args.double });
          return `OK: ${args.double ? 'Doppelklick' : 'Klick'} auf ${p.label}. Mit desktop_read prüfen, was sich geändert hat.`;
        } catch (err) {
          return fail(err);
        }
      }
    },
    {
      name: 'desktop_type',
      description: 'Tippt Text in das gerade fokussierte Feld. Vorher das Feld anklicken. Passwortfelder werden abgelehnt, die füllt der Nutzer selbst aus.',
      parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
      execute: async ({ text }) => {
        try {
          if ((await runPowerShell(PS_FOCUSED_IS_PASSWORD)) === 'ja') {
            return 'FEHLER: Das fokussierte Feld ist ein Passwortfeld. Dort tippe ich nicht, bitte den Nutzer, es selbst auszufüllen.';
          }
          await runPowerShell('Start-Sleep -Milliseconds 150; [JormyDesktop]::TypeText([string]$in.text); "ok"', { text }, 120000);
          return `OK: ${String(text).length} Zeichen getippt.`;
        } catch (err) {
          return fail(err);
        }
      }
    },
    {
      name: 'desktop_key',
      description: 'Drückt eine Taste oder Kombination, z. B. "enter", "ctrl+s", "alt+tab", "ctrl+shift+n", "f5", "pagedown".',
      parameters: { type: 'object', properties: { keys: { type: 'string' } }, required: ['keys'] },
      execute: async ({ keys }) => {
        try {
          await runPowerShell(PS_SENDKEYS, { keys: toSendKeysCombo(keys) });
          return `OK: ${keys} gedrückt.`;
        } catch (err) {
          return fail(err);
        }
      }
    },
    {
      name: 'desktop_scroll',
      description: 'Scrollt an einer Stelle. index oder x/y wie bei desktop_click; clicks positiv = nach oben, negativ = nach unten.',
      parameters: {
        type: 'object',
        properties: { index: { type: 'integer' }, x: { type: 'integer' }, y: { type: 'integer' }, clicks: { type: 'integer', description: 'z. B. -5' } },
        required: ['clicks']
      },
      execute: async (args) => {
        try {
          const p = resolvePoint(args);
          await runPowerShell(PS_SCROLL, { x: p.x, y: p.y, delta: Math.round(Number(args.clicks) * 120) });
          return `OK: ${args.clicks} Raster gescrollt.`;
        } catch (err) {
          return fail(err);
        }
      }
    },
    {
      name: 'desktop_open',
      description: 'Startet ein Programm, eine Datei oder einen Link wie über "Ausführen", z. B. "notepad", "calc", "https://example.com".',
      parameters: { type: 'object', properties: { target: { type: 'string' } }, required: ['target'] },
      execute: async ({ target }) => {
        try {
          await runPowerShell('Start-Process -FilePath ([string]$in.target); Start-Sleep -Milliseconds 800; "ok"', { target });
          return `OK: "${target}" gestartet. Mit desktop_windows prüfen, ob das Fenster da ist.`;
        } catch (err) {
          return fail(err);
        }
      }
    }
  ];
}

module.exports = { buildDesktopTools, toSendKeysCombo, escapeSendKeys };
