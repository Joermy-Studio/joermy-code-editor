const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const openai = require('./openaiCompatible');
const legacy = require('./localGguf');
const engine = require('./localGgufEngine');
const { getSystemSpecs } = require('../systemSpecs');
const { readGgufInfo } = require('./ggufInfo');
const { OPTIONS, manualArgs, isSet } = require('../../renderer/modelOptions');

const COMFY = path.join(__dirname, '..', '..', '..', '..');
const SHARED_SERVER_PORT = 8080;
const FIRST_PORT = 8092;
const IDLE_UNLOAD_MS = 10 * 60 * 1000;
const LOAD_TIMEOUT_MS = 10 * 60 * 1000;
const SMALL_MODEL_CONTEXT = 131072;
const DEFAULT_MAX_TOKENS = 16384;
const AUTO_KV_TYPE = 'q4_0';
const AUTO_MIN_CONTEXT = 32768;
const VRAM_SPARE_FOR_CONTEXT_BYTES = 6 * 1024 ** 3;

let server = null;
let idleTimer = null;
let queueTail = Promise.resolve();
let queued = 0;
const noSpeculation = new Set();

function abortError() {
  return Object.assign(new Error('Vom Nutzer gestoppt.'), { name: 'AbortError' });
}

function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pb[i] || 0) - (pa[i] || 0);
  return 0;
}

function findServerBinary() {
  const candidates = [process.env.JORMY_LLAMA_SERVER, path.join(COMFY, 'Programme', 'llama-server', 'llama-server.exe')];
  const backends = path.join(os.homedir(), '.lmstudio', 'extensions', 'backends');
  try {
    const found = fs
      .readdirSync(backends)
      .map((name) => ({ name, m: /nvidia-cuda\d*-avx2-(\d+\.\d+\.\d+)$/.exec(name) }))
      .filter((e) => e.m)
      .sort((a, b) => compareVersions(a.m[1], b.m[1]));
    for (const e of found) candidates.push(path.join(backends, e.name, 'llama-server.exe'));
  } catch {
  }
  return candidates.find((c) => c && fs.existsSync(c)) || null;
}

const headerCache = new Map();
function hasSpeculativeHead(modelPath) {
  if (headerCache.has(modelPath)) return headerCache.get(modelPath);
  let result = /mtp/i.test(path.basename(modelPath));
  if (!result) {
    let fd;
    try {
      fd = fs.openSync(modelPath, 'r');
      const buffer = Buffer.alloc(128 * 1024 * 1024);
      const read = fs.readSync(fd, buffer, 0, buffer.length, 0);
      result = buffer.subarray(0, read).indexOf('.nextn.eh_proj') !== -1;
    } catch {
      result = false;
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }
  headerCache.set(modelPath, result);
  return result;
}

function findMmproj(modelPath) {
  try {
    const dir = path.dirname(modelPath);
    const name = fs.readdirSync(dir).find((f) => /mmproj/i.test(f) && f.toLowerCase().endsWith('.gguf'));
    return name ? path.join(dir, name) : null;
  } catch {
    return null;
  }
}

function buildArgs(modelPath, sampling, { port, vision, totalVramBytes } = {}) {
  const s = sampling || {};
  const physicalCores = Math.max(4, Math.floor(os.cpus().length / 2));
  const args = [
    '-m', modelPath,
    '--host', '127.0.0.1',
    '--port', String(port),
    '--jinja',
    '--metrics',
    '--no-webui',
    '-lv', '4',
    '-np', '1',
    '-fa', 'on',
    '-kvu',
    '--ctx-checkpoints', '32',
    '-t', String(physicalCores),
    '-b', '2048',
    '-ub', '512',
    '-ctk', AUTO_KV_TYPE,
    '-ctv', AUTO_KV_TYPE,
    '-fit', 'on',
    '-fitt', '256',
    '-fitc', String(AUTO_MIN_CONTEXT)
  ];
  const manual = !!s.manualHardware;
  if (!(manual && isSet(s.contextSize))) {
    let size = Infinity;
    try {
      size = fs.statSync(modelPath).size;
    } catch {
    }
    if (totalVramBytes && size + VRAM_SPARE_FOR_CONTEXT_BYTES < totalVramBytes) args.push('-c', String(SMALL_MODEL_CONTEXT));
  }
  const speculation = isSet(s.speculation) ? s.speculation : 'auto';
  if (speculation === 'auto' && !noSpeculation.has(modelPath) && hasSpeculativeHead(modelPath)) {
    args.push('--spec-type', 'draft-mtp', '--spec-draft-n-max', '2');
  }
  if (vision) {
    const mmproj = findMmproj(modelPath);
    if (mmproj) args.push('--mmproj', mmproj);
  }
  const chosen = {};
  for (const o of OPTIONS) {
    if (!o.server) continue;
    if (o.section === 'leistung' && !manual) continue;
    if (isSet(s[o.key])) chosen[o.key] = s[o.key];
  }
  args.push(...manualArgs(chosen));
  return args;
}

function freePort(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(freePort(port + 1)));
    probe.once('listening', () => probe.close(() => resolve(port)));
    probe.listen(port, '127.0.0.1');
  });
}

function killServer() {
  clearTimeout(idleTimer);
  if (!server) return;
  const { proc } = server;
  server = null;
  if (proc && proc.exitCode == null) {
    spawn('taskkill.exe', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  }
}

function armIdleUnload(onEvent) {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    killServer();
    if (onEvent) onEvent({ type: 'notice', level: 'info', message: 'Lokales Modell nach 10 Minuten ohne Anfrage entladen, VRAM ist frei.' });
  }, IDLE_UNLOAD_MS);
  if (idleTimer.unref) idleTimer.unref();
}

function readLayers(log) {
  const line = log.find((l) => /offloaded \d+\/\d+ layers/i.test(l));
  const m = line && /offloaded (\d+)\/(\d+) layers/i.exec(line);
  return m ? { layers: Number(m[1]), totalLayers: Number(m[2]) } : { layers: null, totalLayers: null };
}

async function readProps(base) {
  try {
    const r = await fetch(`${base}/props`, { signal: AbortSignal.timeout(3000) });
    const body = await r.json();
    const gen = body.default_generation_settings || {};
    return { nCtx: gen.n_ctx || (gen.params && gen.params.n_ctx) || null, vision: !!(body.modalities && body.modalities.vision) };
  } catch {
    return { nCtx: null, vision: false };
  }
}

async function findSharedServer(modelPath) {
  const base = `http://127.0.0.1:${SHARED_SERVER_PORT}`;
  try {
    const r = await fetch(`${base}/v1/models`, { signal: AbortSignal.timeout(800) });
    if (!r.ok) return null;
    const body = await r.json();
    const id = body.data && body.data[0] && body.data[0].id;
    if (!id || path.basename(id).toLowerCase() !== path.basename(modelPath).toLowerCase()) return null;
    const props = await readProps(base);
    return { shared: true, key: `shared:${modelPath}`, modelPath, base, port: SHARED_SERVER_PORT, nCtx: props.nCtx, vision: props.vision, layers: null, totalLayers: null };
  } catch {
    return null;
  }
}

function serverEnv(bin) {
  const vendor = path.join(os.homedir(), '.lmstudio', 'extensions', 'backends', 'vendor');
  if (!bin.toLowerCase().includes('.lmstudio')) return process.env;
  let dirs = [];
  try {
    dirs = fs.readdirSync(vendor).filter((d) => /cuda/i.test(d)).map((d) => path.join(vendor, d));
  } catch {
  }
  return { ...process.env, PATH: [...dirs, process.env.PATH].join(path.delimiter) };
}

function startProcess(bin, args, port) {
  const logFile = path.join(os.tmpdir(), `joermy-llama-${port}.log`);
  const fd = fs.openSync(logFile, 'w');
  const proc = spawn(bin, args, { cwd: path.dirname(bin), windowsHide: true, stdio: ['ignore', fd, fd], env: serverEnv(bin) });
  fs.closeSync(fd);
  const readLog = () => {
    let handle;
    try {
      handle = fs.openSync(logFile, 'r');
      const size = fs.fstatSync(handle).size;
      const head = Buffer.alloc(Math.min(size, 1024 * 1024));
      fs.readSync(handle, head, 0, head.length, 0);
      const tail = Buffer.alloc(Math.min(size, 256 * 1024));
      fs.readSync(handle, tail, 0, tail.length, size - tail.length);
      return `${head.toString('utf8')}\n${tail.toString('utf8')}`
        .split(/\r?\n/)
        .filter((l) => /offloaded \d+\/\d+ layers|\sE\s|error|failed|unknown/i.test(l))
        .map((l) => l.slice(0, 300));
    } catch {
      return [];
    } finally {
      if (handle !== undefined) fs.closeSync(handle);
    }
  };
  return { proc, readLog };
}

async function waitForReady(base, proc, signal) {
  const started = Date.now();
  while (Date.now() - started < LOAD_TIMEOUT_MS) {
    if (signal && signal.aborted) throw abortError();
    if (proc.exitCode != null) return false;
    try {
      const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(1500) });
      if (r.status === 200) return true;
    } catch {
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error('llama-server war nach 10 Minuten nicht bereit.');
}

function explainStartFailure(log, bin, specs) {
  const tail = log.slice(-14).filter((l) => /\bE\b|error|failed|unknown/i.test(l)).slice(-4).join('\n');
  const outOfMemory = /out of memory|unable to allocate|failed to allocate/i.test(log.join('\n'));
  const consumers = specs && specs.vramConsumers && specs.vramConsumers.length ? ` Belegt gerade von: ${specs.vramConsumers.join(', ')}.` : '';
  const gpu = specs && specs.gpus && specs.gpus[0];
  const free = gpu ? ` Frei: ${(gpu.freeMb / 1024).toFixed(1)} von ${(gpu.totalMb / 1024).toFixed(1)} GB.` : '';
  if (outOfMemory) {
    return `Zu wenig Grafikspeicher für dieses Modell.${free}${consumers} Modell in Bionic/LM Studio/ComfyUI entladen und nochmal senden.\n${tail}`;
  }
  return `llama-server konnte das Modell nicht laden (${path.basename(path.dirname(bin))}).\n${tail}`;
}

async function ensureServer(modelPath, sampling, { vision, onEvent, signal }) {
  const bin = findServerBinary();
  let specs = null;
  try {
    specs = await getSystemSpecs();
  } catch {
  }
  const gpu = specs && specs.gpus && specs.gpus[0];
  const totalVramBytes = gpu ? gpu.totalMb * 1024 * 1024 : 0;
  const key = JSON.stringify(buildArgs(modelPath, sampling, { port: 0, vision, totalVramBytes }));
  if (server && server.key === key && server.proc && server.proc.exitCode == null) return server;
  if (!vision || !findMmproj(modelPath)) {
    const shared = await findSharedServer(modelPath);
    if (shared) {
      killServer();
      server = shared;
      return server;
    }
  }
  killServer();

  const fileSizeBytes = fs.statSync(modelPath).size;
  if (onEvent) {
    onEvent({ type: 'local_model_status', message: `Lade ${path.basename(modelPath)}...` });
    onEvent({ type: 'model_load_start', modelName: path.basename(modelPath), fileSizeBytes, specs });
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    const port = await freePort(FIRST_PORT);
    const args = buildArgs(modelPath, sampling, { port, vision, totalVramBytes });
    const { proc, readLog } = startProcess(bin, args, port);
    const base = `http://127.0.0.1:${port}`;
    const current = { proc, key, modelPath, base, port, readLog, args, bin };
    server = current;
    proc.once('exit', () => {
      if (server === current) server = null;
    });
    const started = Date.now();
    const ok = await waitForReady(base, proc, signal);
    if (ok) {
      const props = await readProps(base);
      Object.assign(current, { nCtx: props.nCtx, vision: props.vision, loadSec: (Date.now() - started) / 1000 }, readLayers(readLog()));
      if (onEvent) {
        onEvent({ type: 'model_load_progress', progress: 1 });
        onEvent({ type: 'local_model_status', message: 'Modell geladen, generiere Antwort...' });
        const { layers, totalLayers } = current;
        if (layers != null && totalLayers && layers < totalLayers) {
          const consumers = specs && specs.vramConsumers && specs.vramConsumers.length ? ` Belegt von: ${specs.vramConsumers.join(', ')}.` : '';
          onEvent({
            type: 'notice',
            level: 'warn',
            message: `Nur ${layers} von ${totalLayers} Layern passen auf die GPU, der Rest läuft auf der CPU und ist deutlich langsamer.${consumers} Anderes Modell entladen und neu laden für volles Tempo.`
          });
        }
      }
      return current;
    }
    if (args.includes('--spec-type') && attempt === 0) {
      noSpeculation.add(modelPath);
      continue;
    }
    server = null;
    throw new Error(explainStartFailure(readLog(), bin, specs));
  }
  throw new Error('llama-server konnte nicht gestartet werden.');
}

function toolCallFromText(response, tools) {
  if ((response.toolCalls && response.toolCalls.length) || !response.content) return response;
  const text = response.content.trim();
  const tagged = /<tool_call>\s*([\s\S]*?)\s*(?:<\/tool_call>|$)/.exec(text);
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(text);
  const candidate = tagged ? tagged[1] : fenced ? fenced[1] : text.replace(/^<\|python_tag\|>/, '');
  if (!candidate.trim().startsWith('{')) return response;
  let parsed;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return response;
  }
  const name = parsed.name || (parsed.function && parsed.function.name);
  if (!name || !(tools || []).some((t) => t.name === name)) return response;
  const raw = parsed.arguments ?? parsed.parameters ?? (parsed.function && parsed.function.arguments) ?? {};
  let args = raw;
  if (typeof raw === 'string') {
    try {
      args = JSON.parse(raw);
    } catch {
      args = {};
    }
  }
  return { ...response, content: '', stopReason: 'tool_calls', toolCalls: [{ id: `text-${Date.now()}`, name, arguments: args }] };
}

function requestBody(reasoningEffort) {
  return {
    cache_prompt: true,
    return_progress: true,
    chat_template_kwargs: { enable_thinking: reasoningEffort !== 'off' }
  };
}

async function runChat(args) {
  const { modelsFolder, model, tools, sampling, onEvent, signal, reasoningEffort } = args;
  if (!modelsFolder) throw new Error('Für diese Connection ist kein Modell-Ordner konfiguriert.');
  const modelPath = engine.resolveModel(modelsFolder, model);
  if (!fs.existsSync(modelPath)) throw new Error(`Modell-Datei nicht gefunden: ${modelPath}`);
  const vision = (tools || []).some((t) => t.name === 'desktop_screenshot');

  for (let attempt = 0; ; attempt++) {
    const current = await ensureServer(modelPath, sampling, { vision, onEvent, signal });
    clearTimeout(idleTimer);
    try {
      const response = await openai.chat({
        ...args,
        sampling: { maxTokens: DEFAULT_MAX_TOKENS, ...(sampling || {}) },
        baseUrl: `${current.base}/v1`,
        apiKey: null,
        model: path.basename(modelPath),
        extraBody: requestBody(reasoningEffort),
        visionInput: !!current.vision
      });
      armIdleUnload(onEvent);
      return { ...toolCallFromText(response, tools), contextSize: current.nCtx || undefined };
    } catch (err) {
      armIdleUnload(onEvent);
      if ((signal && signal.aborted) || (err && err.name === 'AbortError')) throw err;
      const died = current.proc && current.proc.exitCode != null;
      if (died && attempt === 0) {
        if (onEvent) onEvent({ type: 'notice', level: 'warn', message: 'llama-server ist abgestürzt, lade das Modell neu und versuche es nochmal...' });
        continue;
      }
      if (died) throw new Error(`llama-server ist zweimal abgestürzt.\n${(current.readLog ? current.readLog() : []).slice(-6).join('\n')}`);
      throw err;
    }
  }
}

async function chat(args) {
  if (!findServerBinary()) return legacy.chat(args);
  if (queued > 0 && args.onEvent) {
    args.onEvent({ type: 'local_model_status', message: 'Wartet auf das lokale Modell, ein anderer Chat nutzt es gerade...' });
  }
  queued++;
  const run = queueTail.then(() => {
    if (args.signal && args.signal.aborted) throw abortError();
    return runChat(args);
  });
  queueTail = run.catch(() => {}).finally(() => {
    queued--;
  });
  return run;
}

const listCache = new Map();
const LIST_FRESH_MS = 5 * 60 * 1000;
async function listModels({ modelsFolder }) {
  const key = String(modelsFolder || '');
  const hit = listCache.get(key);
  if (hit && Date.now() - hit.at < LIST_FRESH_MS) return hit.list;
  const refresh = engine.listGgufFilesAsync(modelsFolder).then((list) => {
    listCache.set(key, { at: Date.now(), list });
    return list;
  });
  if (hit) {
    refresh.catch(() => {});
    return hit.list;
  }
  return refresh;
}

async function prepare({ modelsFolder, model, sampling, tools, onEvent, signal }) {
  if (!findServerBinary()) return null;
  const modelPath = engine.resolveModel(modelsFolder, model);
  if (!fs.existsSync(modelPath)) throw new Error(`Modell-Datei nicht gefunden: ${modelPath}`);
  const vision = (tools || []).some((t) => t.name === 'desktop_screenshot');
  const current = await ensureServer(modelPath, sampling, { vision, onEvent, signal });
  return { contextSize: current.nCtx || null };
}

async function modelInfo({ modelsFolder, model }) {
  const modelPath = engine.resolveModel(modelsFolder, model);
  const info = readGgufInfo(modelPath);
  const running = server && server.modelPath === modelPath ? server : null;
  return {
    ...info,
    cpuThreads: os.cpus().length,
    currentContext: running ? running.nCtx : null,
    currentLayers: running ? running.layers : null
  };
}

async function recommendSettings({ modelsFolder, model, sampling }) {
  if (!findServerBinary()) return legacy.recommendSettings({ modelsFolder, model });
  const modelPath = engine.resolveModel(modelsFolder, model);
  const current = await ensureServer(modelPath, sampling, { vision: false });
  const r = await fetch(`${current.base}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'local',
      messages: [{ role: 'user', content: 'Erkläre in etwa 120 Wörtern auf Deutsch, was ein Kontextfenster ist.' }],
      max_tokens: 200,
      temperature: 0.6,
      chat_template_kwargs: { enable_thinking: false }
    }),
    signal: AbortSignal.timeout(300000)
  });
  const body = await r.json();
  if (!r.ok) throw new Error((body.error && body.error.message) || `HTTP ${r.status}`);
  armIdleUnload();
  const t = body.timings || {};
  const allOnGpu = current.layers != null && current.layers >= current.totalLayers;
  const lines = [
    `Modell: ${path.basename(modelPath)}`,
    current.layers != null ? `GPU: ${current.layers} von ${current.totalLayers} Layern${allOnGpu ? '' : ' (Rest auf der CPU, gebremst)'}` : 'GPU: läuft im Modell-Server des Agentic OS',
    `Kontext: ${current.nCtx || '?'} Tokens`,
    `Tempo: ${t.predicted_per_second ? t.predicted_per_second.toFixed(1) : '?'} Tokens/s Antwort, ${t.prompt_per_second ? Math.round(t.prompt_per_second) : '?'} Tokens/s Prompt`
  ];
  if (current.loadSec) lines.push(`Ladezeit: ${current.loadSec.toFixed(0)} s`);
  if (current.args) lines.push(`Start: llama-server ${current.args.slice(4).join(' ')}`);
  return {
    gpuLayers: current.layers,
    totalLayers: current.totalLayers,
    contextSize: current.nCtx,
    genTokensPerSec: t.predicted_per_second || null,
    promptTokensPerSec: t.prompt_per_second || null,
    compatibilityScore: allOnGpu ? 1 : 0.4,
    measured: true,
    reasoning: lines.join('\n')
  };
}

function disposeWorker() {
  killServer();
  legacy.disposeWorker();
}

function status() {
  if (!server) return { state: 'aus' };
  return { state: 'an', model: path.basename(server.modelPath), layers: server.layers, totalLayers: server.totalLayers, nCtx: server.nCtx, shared: !!server.shared };
}

module.exports = { toolCallFromText, chat, prepare, listModels, modelInfo, recommendSettings, disposeWorker, status, buildArgs, findServerBinary };
