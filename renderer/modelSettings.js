(function () {
  const { SECTIONS, OPTIONS, isSet } = window.ModelOptions;
  let values = {};
  let onChange = () => {};
  let host = null;
  const controls = new Map();

  const h = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  const RESET_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';

  function emit() {
    refreshAll();
    onChange();
  }

  function setValue(key, v) {
    if (isSet(v)) values[key] = v;
    else delete values[key];
    emit();
  }

  function buildControl(o) {
    const row = h('div', `ms-row ms-kind-${o.type}`);
    row.dataset.key = o.key;
    const head = h('div', 'ms-head');
    const label = h('label', 'ms-label', o.label);
    head.appendChild(label);
    if (o.help) {
      const help = h('span', 'ms-help', '?');
      help.title = o.help;
      head.appendChild(help);
    }
    const reset = h('button', 'ms-reset');
    reset.type = 'button';
    reset.title = 'Auf Standard zurücksetzen';
    reset.innerHTML = RESET_ICON;
    reset.addEventListener('click', () => setValue(o.key, undefined));
    head.appendChild(reset);
    row.appendChild(head);

    const api = { row, reset };
    if (o.type === 'slider') {
      const num = h('input', 'ms-number');
      num.type = 'number';
      num.min = o.min;
      num.max = o.max;
      num.step = o.step || 1;
      num.placeholder = o.def != null ? String(o.def) : 'auto';
      head.insertBefore(num, reset.nextSibling);
      const slider = h('input', 'ms-slider');
      slider.type = 'range';
      slider.min = o.min;
      slider.max = o.max;
      slider.step = o.step || 1;
      const hint = h('div', 'ms-hint');
      row.append(slider, hint);
      slider.addEventListener('input', () => {
        num.value = slider.value;
        paintSlider(slider);
      });
      slider.addEventListener('change', () => setValue(o.key, Number(slider.value)));
      num.addEventListener('change', () => setValue(o.key, num.value === '' ? undefined : Number(num.value)));
      api.num = num;
      api.slider = slider;
      api.hint = hint;
    } else if (o.type === 'toggle') {
      const sw = h('label', 'ms-switch');
      const box = h('input');
      box.type = 'checkbox';
      sw.append(box, h('span'));
      head.insertBefore(sw, reset.nextSibling);
      box.addEventListener('change', () => setValue(o.key, box.checked === o.def ? undefined : box.checked));
      api.box = box;
    } else if (o.type === 'select') {
      const sel = h('select', 'ms-select');
      for (const [v, t] of o.choices) {
        const opt = h('option', null, t);
        opt.value = v;
        sel.appendChild(opt);
      }
      head.insertBefore(sel, reset.nextSibling);
      sel.addEventListener('change', () => setValue(o.key, sel.value || undefined));
      api.sel = sel;
    } else {
      const input = h('input', o.type === 'number' ? 'ms-number' : 'ms-text');
      input.type = o.type === 'number' ? 'number' : 'text';
      if (o.min != null) input.min = o.min;
      if (o.step != null) input.step = o.step;
      input.placeholder = o.placeholder || (o.def != null ? String(o.def) : o.type === 'number' ? 'auto' : '');
      if (o.type === 'number') head.insertBefore(input, reset.nextSibling);
      else row.appendChild(input);
      input.addEventListener('change', () => {
        const raw = input.value.trim();
        if (o.type === 'number') setValue(o.key, raw === '' ? undefined : Number(raw));
        else if (o.type === 'list') setValue(o.key, raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : undefined);
        else setValue(o.key, raw || undefined);
      });
      api.input = input;
    }
    controls.set(o.key, api);
    return row;
  }

  function paintSlider(slider) {
    const pct = ((Number(slider.value) - Number(slider.min)) / (Number(slider.max) - Number(slider.min))) * 100;
    slider.style.setProperty('--wert', `${Math.max(0, Math.min(100, pct))}%`);
  }

  function refreshAll() {
    const manual = !!values.manualHardware;
    for (const o of OPTIONS) {
      const c = controls.get(o.key);
      if (!c) continue;
      const v = values[o.key];
      const set = isSet(v);
      const locked = !manual && o.server && o.section === 'leistung';
      c.row.classList.toggle('changed', set && !locked);
      c.row.classList.toggle('locked', locked);
      c.reset.hidden = !set;
      if (c.slider) {
        c.num.value = set ? v : '';
        c.slider.value = set ? v : o.def != null ? o.def : c.autoValue != null ? c.autoValue : o.min;
        c.num.disabled = locked;
        c.slider.disabled = locked;
        c.hint.textContent = c.limitText || '';
        paintSlider(c.slider);
      } else if (c.box) {
        c.box.checked = set ? !!v : !!o.def;
      } else if (c.sel) {
        c.sel.value = set ? v : '';
      } else if (c.input) {
        c.input.value = set ? (Array.isArray(v) ? v.join(', ') : v) : '';
        c.input.disabled = locked;
      }
    }
    const auto = host && host.querySelector('#msAutomatik');
    if (auto) auto.checked = !manual;
  }

  function mount(container, changed, options = {}) {
    host = container;
    onChange = changed;
    container.innerHTML = '';
    controls.clear();
    for (const section of SECTIONS) {
      if (options.nurServer && !OPTIONS.some((x) => x.section === section.id && x.server)) continue;
      const card = h('section', 'ms-card');
      card.appendChild(h('h4', 'ms-title', section.title));
      if (section.id === 'leistung') {
        const row = h('div', 'ms-row ms-auto');
        const head = h('div', 'ms-head');
        const label = h('label', 'ms-label', 'Automatik für diese Hardware');
        const tag = h('span', 'ms-tag', 'empfohlen');
        const sw = h('label', 'ms-switch');
        const box = h('input');
        box.type = 'checkbox';
        box.id = 'msAutomatik';
        sw.append(box, h('span'));
        head.append(label, tag, sw);
        row.appendChild(head);
        row.appendChild(h('p', 'ms-note', 'Bringt alle Layer auf die GPU und holt den größten Kontext heraus, der passt. Aus: Deine Werte unten gelten.'));
        box.addEventListener('change', () => {
          if (box.checked) delete values.manualHardware;
          else values.manualHardware = true;
          emit();
        });
        card.appendChild(row);
      }
      for (const o of OPTIONS.filter((x) => x.section === section.id && (!options.nurServer || x.server))) card.appendChild(buildControl(o));
      container.appendChild(card);
    }
    refreshAll();
  }

  function read() {
    return { ...values };
  }

  function load(settings) {
    values = {};
    for (const [k, v] of Object.entries(settings || {})) if (isSet(v)) values[k] = v;
    if (!values.manualHardware) for (const o of OPTIONS) if (o.section === 'leistung') delete values[o.key];
    refreshAll();
  }

  function setLimits({ trainContext, totalLayers, cpuThreads, currentContext, currentLayers } = {}) {
    const ctx = controls.get('contextSize');
    if (ctx && trainContext) {
      ctx.slider.max = trainContext;
      ctx.num.max = trainContext;
      ctx.limitText = `Modell kann bis ${Number(trainContext).toLocaleString('de-DE')} Tokens${currentContext ? `, gerade ${Number(currentContext).toLocaleString('de-DE')}` : ''}`;
      if (currentContext) ctx.autoValue = currentContext;
    }
    const layers = controls.get('gpuLayers');
    if (layers && totalLayers) {
      layers.slider.max = totalLayers;
      layers.num.max = totalLayers;
      layers.limitText = `${totalLayers} Layer im Modell${currentLayers != null ? `, gerade ${currentLayers} auf der GPU` : ''}`;
      layers.autoValue = currentLayers != null ? currentLayers : totalLayers;
    }
    const threads = controls.get('threads');
    if (threads && cpuThreads) {
      threads.slider.max = cpuThreads;
      threads.num.max = cpuThreads;
      threads.autoValue = Math.max(1, Math.floor(cpuThreads / 2));
    }
    refreshAll();
  }

  window.ModelSettings = { mount, read, load, setLimits };
})();
