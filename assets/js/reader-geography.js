(() => {
  const panel = document.getElementById('reader-geography');
  const card = panel.querySelector('.reader-geography-card');
  const status = card.querySelector('[role="status"]');
  const buttons = card.querySelectorAll('[data-view]');
  const picker = card.querySelector('select');
  const legend = card.querySelector('.reader-geography-key');
  const expand = card.querySelector('.reader-geography-expand');
  const stage = card.querySelector('.reader-geography-stage');
  const viewport = stage.querySelector('.reader-geography-viewport');
  const canvas = stage.querySelector('canvas');
  const context = canvas.getContext('2d');
  const tooltip = stage.querySelector('.reader-geography-tooltip');
  const dialog = panel.querySelector('dialog');
  const zoomOut = dialog.querySelector('[data-zoom="out"]');
  const zoomIn = dialog.querySelector('[data-zoom="in"]');
  const zoomReset = dialog.querySelector('[data-zoom="reset"]');
  const zoomLevel = dialog.querySelector('output');
  const countries = [];
  const regions = new Map();
  const visits = new Map();
  let hasSummary = false;
  let hasRegions = false;
  let loading = true;
  let scope = 'world';
  let zoom = 1;
  let drawing;
  let drag;
  let selected;
  let active;
  let total = 0;
  const endpoint = panel.dataset.endpoint;
  const names = typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames('en', {type: 'region'})
    : {of: code => code};
  const format = new Intl.NumberFormat('en');

  const fetchJson = async url => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(url, {
        credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal
      });
      if (!response.ok) throw new Error('Reader geography request failed');
      return await response.json();
    } finally {
      clearTimeout(timeout);
    }
  };

  const privateMode = navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';
  let recording;
  const record = () => {
    if (!privateMode && !recording && document.visibilityState === 'visible') {
      recording = fetch(endpoint + '/view', {
        method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true
      }).catch(() => {});
    }
  };
  record();
  document.addEventListener('visibilitychange', record);

  const visitLabel = n => `${format.format(n)} ${n === 1 ? 'visit' : 'visits'}`;
  const palette = ['#97d6dc', '#57b4c6', '#3089b1', '#20638f', '#183f68'];
  const land = '#d4e1eb';
  const ratios = {world: 2.49, CN: 1.45, US: 1.8, CA: 1.52};
  // West, east, south and north bounds. Alaska and Hawaii have their own insets.
  const extents = {
    world: [-184, 184, -60, 88],
    CN: [71, 137, 16, 56],
    US: [-126.5, -65.5, 23, 51],
    CA: [-144, -50, 39, 85]
  };
  const insets = {
    'US-AK': [-180, -128, 50, 73, 0.025, 0.755, 0.185, 0.225],
    'US-HI': [-161, -154, 18, 23, 0.225, 0.845, 0.095, 0.115]
  };

  function projectArea(item, width, height) {
    const bounds = scope === 'US' && insets[item.code] || extents[scope];
    const [west, east, south, north, left = 0, top = 0, w = 1, h = 1] = bounds;
    const sx = width * w / (east - west);
    const sy = height * h / (north - south);
    const dx = width * left - west * sx;
    const dy = height * top + north * sy;
    const path = new Path2D();
    path.addPath(item.path, new DOMMatrix([sx, 0, 0, -sy, dx, dy]));
    const [lon, lat] = item.position || [NaN, NaN];
    return {...item, path, x: dx + lon * sx, y: dy - lat * sy};
  }

  function countryPath(polygons) {
    const path = new Path2D();
    for (const polygon of polygons) {
      for (const ring of polygon) {
        ring.forEach(([x, y], i) => i ? path.lineTo(x, y) : path.moveTo(x, y));
        path.closePath();
      }
    }
    return path;
  }

  function makeDrawing() {
    if (!canvas.clientWidth || !countries.length) return;
    const width = Math.min(4096, Math.round(canvas.clientWidth * (window.devicePixelRatio || 1)));
    const height = Math.round(width / ratios[scope]);
    canvas.width = width;
    canvas.height = height;
    const areas = [];
    const dots = [];
    const unit = width / canvas.clientWidth;
    const world = scope === 'world';
    const counts = world ? visits.values() : regions.get(scope).map(r => r.views);
    const max = Math.max(1, ...counts);
    function shade(count) {
      if (!count) return land;
      const step = max === 1 ? 2 : Math.round(4 * Math.log(count) / Math.log(max));
      return palette[step];
    }

    for (const country of countries) {
      if (!world && country.code !== scope) continue;
      const parts = regions.get(country.code);
      if (!parts) {
        const area = projectArea(country, width, height);
        area.color = shade(country.views);
        areas.push(area);
        if (country.views && country.position) dots.push(area);
        continue;
      }
      const localized = parts.some(r => r.views);
      for (const part of parts) {
        const area = projectArea(part, width, height);
        // Until a regional breakdown exists, show the national total only on the world map.
        area.color = shade(world && !localized ? country.views : part.views);
        areas.push(area);
        if (world && part.views) dots.push(area);
      }
      if (world && !localized && country.views) dots.push(projectArea(country, width, height));
    }

    const font = `600 ${Math.max(10, Math.min(14, canvas.clientWidth / 62)) * unit}px "Trebuchet MS", sans-serif`;
    context.font = font;
    if (!world) placeLabels(areas, unit);
    drawing = {areas, dots, unit, font};
    paint();
  }

  function placeLabels(areas, unit) {
    // Reserve space for places with visits first. Small areas are also in the picker.
    const boxes = [];
    for (const area of [...areas].sort((a, b) => b.views - a.views)) {
      const label = scope === 'CN' ? area.name : area.code.slice(3);
      const half = context.measureText(label).width / 2 + 3 * unit;
      const {x, y} = area;
      if (boxes.some(b => Math.abs(b.x - x) < b.half + half && Math.abs(b.y - y) < 16 * unit)) continue;
      if (x < half || x + half > canvas.width || !context.isPointInPath(area.path, x, y, 'evenodd')) continue;
      area.label = label;
      boxes.push({x, y, half});
    }
  }

  function paint() {
    if (!drawing) return;
    const {areas, dots, unit, font} = drawing;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.lineJoin = 'round';
    context.strokeStyle = '#fff';
    for (const area of areas) {
      context.lineWidth = unit * (scope !== 'world' ? 1.25 : area.country ? 0.5 : 0.8);
      context.fillStyle = area.color;
      context.fill(area.path, 'evenodd');
      context.stroke(area.path);
    }
    const highlight = active || selected;
    if (highlight) {
      context.fillStyle = '#ffd68b';
      context.strokeStyle = '#a55c09';
      context.lineWidth = 1.15 * unit;
      for (const area of areas) {
        if (area.code !== highlight && area.country !== highlight) continue;
        context.fill(area.path, 'evenodd');
        context.stroke(area.path);
        if (scope !== 'world' && (!area.label || ['US-DC', 'CA-PE', 'CN-SH'].includes(area.code))) {
          context.beginPath();
          context.arc(area.x, area.y, unit * 7, 0, 2 * Math.PI);
          context.stroke();
        }
      }
    }
    context.font = font;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    for (const area of areas) {
      if (!area.label) continue;
      const dark = palette.indexOf(area.color) >= 3 && highlight !== area.code;
      // A halo keeps labels readable across coastlines and small administrative areas.
      context.strokeStyle = dark ? area.color : highlight === area.code ? '#ffd68b' : '#f6f9fc';
      context.lineWidth = 2.8 * unit;
      context.strokeText(area.label, area.x, area.y);
      context.fillStyle = dark ? '#fff' : '#1d435f';
      context.fillText(area.label, area.x, area.y);
    }
    for (const {code, x, y} of dots) {
      const size = canvas.clientWidth < 520 ? 2.1 : 3.1;
      context.beginPath();
      context.arc(x, y, unit * (code === highlight ? size + 1.8 : size), 0, 2 * Math.PI);
      context.fillStyle = '#143757';
      context.strokeStyle = '#fff';
      context.lineWidth = 1.35 * unit;
      context.fill();
      context.stroke();
    }
  }

  function summaryText() {
    if (scope === 'world') {
      if (!hasSummary) return describe();
      if (selected) return `${names.of(selected)} · ${visitLabel(visits.get(selected))}`;
      const count = visits.size;
      return `${visitLabel(total)} · ${count} ${count === 1 ? 'country or region' : 'countries and regions'}`;
    }
    const nationwide = visits.get(scope) || 0;
    const parts = regions.get(scope);
    const match = parts.find(r => r.code === selected);
    if (match) return `${match.name} · ${describe(match)}`;
    if (!hasSummary) return describe();
    const identified = parts.reduce((sum, part) => sum + part.views, 0);
    const breakdown = hasRegions ? `${format.format(identified)} located by region` : 'Regional data unavailable';
    return `${visitLabel(nationwide)} nationwide · ${breakdown}`;
  }

  function describe(area) {
    if (loading) return 'Loading visit totals…';
    if (!hasSummary) return 'Visit totals unavailable';
    if (!area.country) return visitLabel(area.views);
    const national = format.format(visits.get(area.country) || 0);
    return hasRegions ? `${visitLabel(area.views)} recorded · ${national} nationwide`
      : `Regional data unavailable · ${national} nationwide`;
  }

  function clearInspection() {
    tooltip.hidden = true;
    if (!active) return;
    active = undefined;
    paint();
  }

  function findArea(event) {
    const box = canvas.getBoundingClientRect();
    const x = (event.clientX - box.left) * canvas.width / box.width;
    const y = (event.clientY - box.top) * canvas.height / box.height;
    let closest;
    let distance = 5 * drawing.unit;
    for (const dot of drawing.dots) {
      const delta = Math.hypot(dot.x - x, dot.y - y);
      if (delta < distance) {
        closest = dot;
        distance = delta;
      }
    }
    return closest || drawing.areas.find(a => a.code && context.isPointInPath(a.path, x, y, 'evenodd'));
  }

  function inspect(event) {
    if (drag || !drawing) return;
    const hit = findArea(event);
    if (!hit) {
      clearInspection();
      return;
    }
    const country = hit.country || hit.code;
    if (event.type === 'click' && scope === 'world' && regions.has(country)) {
      changeView(country, hit.country ? hit.code : undefined);
      return;
    }
    if (event.type === 'click' && (hit.country || visits.has(hit.code))) {
      selected = hit.code;
      picker.value = selected;
      status.textContent = summaryText();
    }
    if (hit.code !== active) {
      active = hit.code;
      paint();
      tooltip.querySelector('strong').textContent = hit.country ? `${hit.name}, ${country}` : names.of(country);
      tooltip.querySelector('span').textContent = describe(hit);
    }
    tooltip.hidden = false;
    const box = stage.getBoundingClientRect();
    const left = Math.min(event.clientX - box.left + 12, box.width - tooltip.offsetWidth - 6);
    const below = event.clientY - box.top + 14;
    const top = below + tooltip.offsetHeight < box.height - 6 ? below : below - tooltip.offsetHeight - 28;
    tooltip.style.left = `${Math.max(6, left)}px`;
    tooltip.style.top = `${Math.max(6, top)}px`;
  }

  function changeView(next, initialSelection) {
    scope = next;
    selected = initialSelection;
    panel.style.setProperty('--map-ratio', ratios[scope]);
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.view === scope));
    }
    const name = regions.has(scope) ? names.of(scope) : 'World';
    canvas.setAttribute('aria-label', `${name} visitor map`);
    updateSummary();
    setZoom(1);
  }

  function updateSummary() {
    const parts = regions.get(scope);
    picker.hidden = !parts && !hasSummary;
    picker.setAttribute('aria-label', parts ? 'Find a state, province or territory' : 'Visits by country or region');
    picker.replaceChildren();
    if (parts) {
      const prompt = {CN: 'Select a province or region', US: 'Select a state or D.C.', CA: 'Select a province or territory'};
      picker.add(new Option(prompt[scope], ''));
      for (const part of parts) {
        const label = hasRegions ? `${part.name} · ${visitLabel(part.views)}` : part.name;
        picker.add(new Option(label, part.code));
      }
    } else if (hasSummary) {
      picker.add(new Option('Visits by country or region', ''));
      for (const [code, count] of [...visits].sort((a, b) => b[1] - a[1])) {
        picker.add(new Option(`${names.of(code)} · ${visitLabel(count)}`, code));
      }
    }
    picker.value = selected || '';
    legend.hidden = !hasSummary || (parts ? !parts.some(r => r.views) : !total);
    status.textContent = summaryText();
  }

  picker.addEventListener('change', () => {
    if (scope === 'world' && regions.has(picker.value)) {
      changeView(picker.value);
      return;
    }
    selected = picker.value;
    clearInspection();
    status.textContent = summaryText();
    paint();
    if (zoom === 1 || !selected) return;
    const area = drawing.areas.find(a => a.code === selected);
    if (!area || !Number.isFinite(area.x)) return;
    viewport.scrollLeft = area.x / drawing.unit - viewport.clientWidth / 2;
    viewport.scrollTop = area.y / drawing.unit - viewport.clientHeight / 2;
  });
  for (const button of buttons) {
    button.addEventListener('click', () => changeView(button.dataset.view));
  }
  canvas.addEventListener('pointermove', event => {
    if (event.pointerType !== 'touch') inspect(event);
  });
  canvas.addEventListener('click', inspect);
  canvas.addEventListener('pointerleave', event => {
    if (event.pointerType !== 'touch') clearInspection();
  });
  viewport.addEventListener('scroll', clearInspection, {passive: true});

  function setZoom(next) {
    clearInspection();
    const positionX = (viewport.scrollLeft + viewport.clientWidth / 2) / canvas.clientWidth;
    const positionY = (viewport.scrollTop + viewport.clientHeight / 2) / canvas.clientHeight;
    zoom = Math.max(1, Math.min(4, next));
    canvas.style.width = `${zoom * 100}%`;
    makeDrawing();
    viewport.scrollLeft = positionX * canvas.clientWidth - viewport.clientWidth / 2;
    viewport.scrollTop = positionY * canvas.clientHeight - viewport.clientHeight / 2;
    zoomLevel.value = `${zoom * 100}%`;
    zoomOut.disabled = zoom === 1;
    zoomReset.disabled = zoom === 1;
    zoomIn.disabled = zoom === 4;
    viewport.toggleAttribute('data-zoomed', zoom > 1);
  }

  expand.addEventListener('click', () => {
    dialog.prepend(card);
    dialog.showModal();
    viewport.tabIndex = 0;
    setZoom(1);
  });
  dialog.addEventListener('close', () => {
    panel.prepend(card);
    viewport.removeAttribute('tabindex');
    setZoom(1);
    expand.focus({preventScroll: true});
  });
  zoomOut.addEventListener('click', () => setZoom(zoom - 0.5));
  zoomIn.addEventListener('click', () => setZoom(zoom + 0.5));
  zoomReset.addEventListener('click', () => setZoom(1));
  dialog.addEventListener('keydown', event => {
    const next = {'+': zoom + 0.5, '=': zoom + 0.5, '-': zoom - 0.5, '0': 1}[event.key];
    if (next === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    setZoom(next);
  });

  viewport.addEventListener('pointerdown', event => {
    if (zoom === 1 || event.pointerType !== 'mouse' || event.button !== 0) return;
    clearInspection();
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      left: viewport.scrollLeft, top: viewport.scrollTop
    };
  });
  viewport.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    if (!viewport.hasPointerCapture(event.pointerId)) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) return;
      viewport.setPointerCapture(event.pointerId);
      viewport.toggleAttribute('data-dragging', true);
    }
    viewport.scrollLeft = drag.left + drag.x - event.clientX;
    viewport.scrollTop = drag.top + drag.y - event.clientY;
  });
  function endDrag() {
    drag = undefined;
    viewport.removeAttribute('data-dragging');
  }
  viewport.addEventListener('lostpointercapture', endDrag);
  viewport.addEventListener('pointerup', endDrag);
  viewport.addEventListener('pointercancel', endDrag);
  viewport.addEventListener('pointerleave', endDrag);

  async function showGeography() {
    const [outlines, boundaries] = await Promise.allSettled([
      fetchJson(panel.dataset.map), fetchJson(panel.dataset.regions)
    ]);
    if (outlines.status !== 'fulfilled' || !context) {
      stage.hidden = true;
      status.textContent = 'Map unavailable';
      return;
    }
    for (const [code, polygons, position] of outlines.value) {
      countries.push({code, position, path: countryPath(polygons), views: 0});
    }
    if (boundaries.status === 'fulfilled') {
      for (const [code, [name, lon, lat, path]] of Object.entries(boundaries.value)) {
        if (!path) continue;
        const country = code.slice(0, 2);
        if (!regions.has(country)) regions.set(country, []);
        regions.get(country).push({code, name, country, position: [lon, lat], path: new Path2D(path), views: 0});
      }
      for (const parts of regions.values()) parts.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    }
    for (const color of palette) {
      const swatch = document.createElement('i');
      swatch.style.backgroundColor = color;
      legend.querySelector('span').append(swatch);
    }
    for (const button of buttons) {
      button.disabled = button.dataset.view !== 'world' && !regions.has(button.dataset.view);
    }
    expand.hidden = typeof dialog.showModal !== 'function';
    makeDrawing();
    window.addEventListener('resize', () => {
      clearInspection();
      makeDrawing();
    }, {passive: true});

    try {
      // An outstanding keepalive POST must not block the map or its summary.
      if (recording) await Promise.race([recording, new Promise(resolve => setTimeout(resolve, 1500))]);
      const data = await fetchJson(endpoint + '/countries?regions=1');
      const entries = Array.isArray(data) ? data : data.countries;
      for (const {country, views} of entries) {
        if (!/^[A-Z]{2}$/.test(country) || !Number.isSafeInteger(views) || views <= 0) continue;
        visits.set(country, views);
        total += views;
      }
      hasSummary = visits.size > 0;
      hasRegions = Array.isArray(data.regions);
      const counts = new Map();
      if (hasRegions) {
        for (const {country, region, views} of data.regions) {
          if (Number.isSafeInteger(views) && views > 0) counts.set(`${country}-${region}`, views);
        }
      }
      for (const country of countries) country.views = visits.get(country.code) || 0;
      for (const parts of regions.values()) {
        for (const part of parts) part.views = counts.get(part.code) || 0;
      }
    } catch {
      // The map and region selector still work without analytics.
    }
    loading = false;
    clearInspection();
    updateSummary();
    makeDrawing();
  }

  if ('IntersectionObserver' in window) {
    const nearMap = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        nearMap.disconnect();
        showGeography();
      }
    }, {rootMargin: '240px'});
    nearMap.observe(panel);
  } else {
    showGeography();
  }
})();
