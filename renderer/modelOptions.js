(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ModelOptions = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const KV_TYPES = [
    ['', 'Automatik'], ['q4_0', 'Q4_0, kleinster Speicher'], ['q8_0', 'Q8_0'], ['f16', 'F16, Standard von llama.cpp'],
    ['bf16', 'BF16'], ['q4_1', 'Q4_1'], ['iq4_nl', 'IQ4_NL'], ['q5_0', 'Q5_0'], ['q5_1', 'Q5_1'], ['f32', 'F32']
  ];

  const SECTIONS = [
    { id: 'leistung', title: 'Kontext und Leistung' },
    { id: 'generierung', title: 'Generierung' },
    { id: 'nachdenken', title: 'Nachdenken' },
    { id: 'speicher', title: 'Arbeitsspeicher' },
    { id: 'spekulativ', title: 'Spekulatives Dekodieren' },
    { id: 'erweitert', title: 'Erweitert' }
  ];

  const OPTIONS = [
    { key: 'contextSize', section: 'leistung', server: true, type: 'slider', label: 'Kontextlänge', help: 'Wie viele Tokens das Modell gleichzeitig sieht. Mehr Kontext braucht mehr Speicher.', min: 2048, max: 262144, step: 1024, flag: (v) => ['-c', v] },
    { key: 'gpuLayers', section: 'leistung', server: true, type: 'slider', label: 'GPU-Layer', help: 'Layer auf der Grafikkarte. Der Rest läuft auf der CPU und ist deutlich langsamer.', min: 0, max: 99, step: 1, flag: (v) => ['-ngl', v] },
    { key: 'threads', section: 'leistung', server: true, type: 'slider', label: 'CPU-Threads', help: 'Threads für alles, was auf der CPU läuft. Automatik: Anzahl der echten Kerne.', min: 1, max: 32, step: 1, flag: (v) => ['-t', v] },
    { key: 'batchSize', section: 'leistung', server: true, type: 'number', label: 'Batch', help: 'Logische Batch-Größe beim Lesen des Prompts.', min: 1, def: 2048, flag: (v) => ['-b', v] },
    { key: 'ubatchSize', section: 'leistung', server: true, type: 'number', label: 'Physischer Batch', help: 'Größer liest den Prompt schneller, braucht aber mehr VRAM.', min: 1, def: 512, flag: (v) => ['-ub', v] },
    { key: 'parallel', section: 'leistung', server: true, type: 'number', label: 'Gleichzeitige Anfragen', help: 'Mehr als 1 teilt den Kontext auf die Anfragen auf.', min: 1, def: 1, flag: (v) => ['-np', v] },
    { key: 'flashAttention', section: 'leistung', server: true, type: 'toggle', label: 'Flash Attention', help: 'Schneller und braucht weniger VRAM.', def: true, flag: (v) => ['-fa', v ? 'on' : 'off'] },

    { key: 'temperature', section: 'generierung', type: 'slider', label: 'Temperatur', help: 'Niedrig bleibt verlässlich, hoch wird abwechslungsreich.', min: 0, max: 2, step: 0.01, def: 0.2 },
    { key: 'maxTokens', section: 'generierung', type: 'number', label: 'Antwortlänge begrenzen', help: 'Leer: keine Grenze.', min: 1 },
    { key: 'contextWindow', section: 'generierung', type: 'number', label: 'Kontextfenster für Auto-Compact', help: 'Leer: die echte Kontextlänge des Modells.', min: 1024 },
    { key: 'stopSequences', section: 'generierung', type: 'list', label: 'Stop-Sequenzen', help: 'Mit Komma getrennt.' },

    { key: 'reasoningBudget', section: 'nachdenken', server: true, type: 'number', label: 'Denk-Budget (Tokens)', help: 'Leer: unbegrenzt. Danach muss das Modell antworten.', min: 0, flag: (v) => ['--reasoning-budget', v] },
    { key: 'reasoningMessage', section: 'nachdenken', server: true, type: 'text', label: 'Nachricht bei Budget-Ende', help: 'Wird eingefügt, wenn das Denk-Budget aufgebraucht ist.', placeholder: 'I have to answer now.', flag: (v) => ['--reasoning-budget-message', v] },

    { key: 'kvOffload', section: 'speicher', server: true, type: 'toggle', label: 'Kontextspeicher auf der GPU', help: 'Aus: Der Kontext liegt im RAM. Viel größerer Kontext möglich, aber langsamer.', def: true, flag: (v) => [v ? '-kvo' : '-nkvo'] },
    { key: 'kvUnified', section: 'speicher', server: true, type: 'toggle', label: 'Gemeinsamer Kontextspeicher', help: 'Alle Anfragen teilen sich einen Speicher.', def: true, flag: (v) => [v ? '-kvu' : '-no-kvu'] },
    { key: 'ctxCheckpoints', section: 'speicher', server: true, type: 'number', label: 'Kontext-Checkpoints', help: 'Gespeicherte Stände, damit nach einer Änderung nicht alles neu gelesen wird.', min: 0, def: 32, flag: (v) => ['--ctx-checkpoints', v] },
    { key: 'kvTypeK', section: 'speicher', server: true, type: 'select', label: 'K-Cache-Typ', help: 'Q4_0 braucht ein Viertel des Speichers von F16. Das erlaubt deutlich mehr Kontext.', choices: KV_TYPES, flag: (v) => ['-ctk', v] },
    { key: 'kvTypeV', section: 'speicher', server: true, type: 'select', label: 'V-Cache-Typ', help: 'Wie K-Cache. Braucht Flash Attention.', choices: KV_TYPES, flag: (v) => ['-ctv', v] },
    { key: 'mlock', section: 'speicher', server: true, type: 'toggle', label: 'Modell im Speicher halten', help: 'Windows lagert das Modell dann nicht aus.', def: false, flag: (v) => (v ? ['--load-mode', 'mmap+mlock'] : []) },
    { key: 'moeCache', section: 'speicher', server: true, type: 'number', label: 'MoE-Experten-Cache (MiB)', help: 'GPU-Cache für Experten, die auf der CPU liegen. Nur für MoE-Modelle.', min: 0, def: 0, flag: (v) => ['--moe-cache-mib', v] },

    { key: 'speculation', section: 'spekulativ', server: true, type: 'select', label: 'Art', help: 'Automatik nutzt den MTP-Kopf, wenn das Modell einen hat. Das bringt 30 bis 50 % Tempo.', choices: [['', 'Automatik'], ['off', 'Aus'], ['draft-mtp', 'MTP-Kopf'], ['ngram-mod', 'N-Gramm']], flag: (v) => (v === 'off' ? [] : ['--spec-type', v]) },
    { key: 'specMax', section: 'spekulativ', server: true, type: 'number', label: 'Tokens je Vorgriff', help: 'Wie viele Tokens vorab geraten werden.', min: 1, def: 2, flag: (v) => ['--spec-draft-n-max', v] },

    { key: 'topK', section: 'erweitert', type: 'number', label: 'Top K', min: 0, placeholder: '40' },
    { key: 'topP', section: 'erweitert', type: 'number', label: 'Top P', min: 0, step: 0.01, placeholder: '0.95' },
    { key: 'minP', section: 'erweitert', type: 'number', label: 'Min P', min: 0, step: 0.01, placeholder: '0.05' },
    { key: 'repeatPenalty', section: 'erweitert', type: 'number', label: 'Wiederholungsstrafe', min: 0, step: 0.01, placeholder: '1.0' },
    { key: 'repeatLastN', section: 'erweitert', type: 'number', label: 'Fenster der Strafe', min: 0, placeholder: '64' },
    { key: 'presencePenalty', section: 'erweitert', type: 'number', label: 'Presence Penalty', step: 0.01, placeholder: '0' },
    { key: 'seed', section: 'erweitert', type: 'number', label: 'Seed', placeholder: 'zufällig' },
    { key: 'ropeFreqBase', section: 'erweitert', server: true, type: 'number', label: 'RoPE-Basisfrequenz', placeholder: 'aus dem Modell', step: 0.1, flag: (v) => ['--rope-freq-base', v] },
    { key: 'ropeFreqScale', section: 'erweitert', server: true, type: 'number', label: 'RoPE-Skalierung', placeholder: 'aus dem Modell', step: 0.01, flag: (v) => ['--rope-freq-scale', v] },
    { key: 'cpuMoeLayers', section: 'erweitert', server: true, type: 'number', label: 'Layer mit MoE-Gewichten auf der CPU', help: 'Nur MoE-Modelle, zum Beispiel Qwen3.6 35B.', min: 0, flag: (v) => ['-ncmoe', v] },
    { key: 'cpuFfnLayers', section: 'erweitert', server: true, type: 'number', label: 'Layer mit FFN-Gewichten auf der CPU', help: 'Dichte Modelle, zum Beispiel Qwen3.8 27B.', min: 0, flag: (v) => ['-ncffn', v] },
    { key: 'lazyMode', section: 'erweitert', server: true, type: 'select', label: 'Tensoren bei Bedarf laden', choices: [['', 'Automatik'], ['on', 'An'], ['off', 'Aus']], flag: (v) => ['--lazy-mode', v] },
    { key: 'chatTemplateFile', section: 'erweitert', server: true, type: 'text', label: 'Chat-Template (Datei)', placeholder: 'aus dem Modell', flag: (v) => ['--chat-template-file', v] },
    { key: 'extraArgs', section: 'erweitert', server: true, type: 'text', label: 'Eigene llama-server-Argumente', help: 'Kommen zuletzt und überschreiben alles andere.', placeholder: 'z. B. --n-cpu-moe 10', flag: (v) => String(v).split(/\s+/).filter(Boolean) }
  ];

  const isSet = (v) => v !== undefined && v !== null && v !== '';

  function manualArgs(settings) {
    const out = [];
    for (const o of OPTIONS) {
      if (!o.server || !o.flag) continue;
      const v = settings && settings[o.key];
      if (!isSet(v)) continue;
      if (o.type === 'toggle' && o.def === v) continue;
      out.push(...o.flag(v).map(String));
    }
    return out;
  }

  return { SECTIONS, OPTIONS, manualArgs, isSet };
});
