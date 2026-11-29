/* =========================================================
   AgroScan — NDVI-анализ прямо в браузере
   Повторяет логику нашего Python-пайплайна agroscan_pipeline.py:
   1) читаем снимок  2) считаем NDVI по каждому пикселю
   3) делим поле на сетку  4) ищем ячейки с низким NDVI
   5) объединяем соседние ячейки в «проблемные зоны»
   ========================================================= */

const NDVI = (() => {
  // Цветовая шкала RdYlGn: красный (плохо) → жёлтый → зелёный (хорошо)
  const STOPS = [
    [0.00, [215, 25, 28]], [0.25, [253, 174, 97]], [0.50, [255, 255, 191]],
    [0.75, [166, 217, 106]], [1.00, [26, 150, 65]]
  ];
  function colormap(t) {
    t = Math.max(0, Math.min(1, t));
    for (let i = 1; i < STOPS.length; i++) {
      if (t <= STOPS[i][0]) {
        const [p0, c0] = STOPS[i - 1], [p1, c1] = STOPS[i];
        const k = (t - p0) / (p1 - p0);
        return c0.map((v, j) => v + (c1[j] - v) * k);
      }
    }
    return STOPS[STOPS.length - 1][1];
  }

  // Название части поля по координатам центра зоны (0..1)
  function where(cx, cy) {
    const v = cy < 0.34 ? 'север' : cy > 0.66 ? 'юг' : '';
    const h = cx < 0.34 ? 'запад' : cx > 0.66 ? 'восток' : '';
    if (!v && !h) return 'центр поля';
    if (v && h) return (v === 'север' ? 'северо-' : 'юго-') + h;
    return v || h;
  }

  /**
   * Анализ изображения.
   * @param {HTMLImageElement|HTMLCanvasElement} img — исходный снимок
   * @param {HTMLCanvasElement} out — куда рисовать NDVI-карту
   * @param {{mode:'noir'|'rgb', threshold:number, cols:number}} opt
   */
  function analyze(img, out, opt = {}) {
    const mode = opt.mode || 'noir';
    const threshold = opt.threshold ?? 0.3;
    const cols = opt.cols || 12;

    // Уменьшаем снимок до 800px по ширине — так быстро даже на телефоне
    const W0 = img.naturalWidth || img.width, H0 = img.naturalHeight || img.height;
    const scale = Math.min(1, 800 / W0);
    const W = Math.round(W0 * scale), H = Math.round(H0 * scale);
    out.width = W; out.height = H;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, W, H);

    let src;
    try { src = ctx.getImageData(0, 0, W, H); }
    catch (e) { throw new Error('Браузер не дал прочитать пиксели снимка. Попробуйте другой файл.'); }
    const d = src.data;
    const ndvi = new Float32Array(W * H);

    // --- Шаг 2: NDVI для каждого пикселя ---
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const R = d[i], G = d[i + 1], B = d[i + 2];
      let v;
      if (mode === 'noir') {
        // Камера NoIR с синим фильтром: красный канал = ближний ИК (NIR), синий = видимый свет
        v = (R - B) / (R + B + 1e-6);
      } else {
        // Обычное фото: индекс VARI (приближение «зелёности»), масштабируем к шкале NDVI
        v = (G - R) / (G + R - B + 1e-6);
        v = Math.max(-1, Math.min(1, v)) * 0.9 + 0.25;
      }
      v = Math.max(-1, Math.min(1, v));
      ndvi[p] = v;
      // -0.2 … 0.8 → 0 … 1 для цветовой шкалы
      const c = colormap((v + 0.2) / 1.0);
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
    }
    ctx.putImageData(src, 0, 0);

    // --- Шаг 3: сетка ячеек и среднее NDVI в каждой ---
    const rows = Math.max(1, Math.round(cols * H / W));
    const cw = W / cols, ch = H / rows;
    const cell = [];
    let total = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      let s = 0, n = 0;
      const x0 = Math.floor(c * cw), x1 = Math.floor((c + 1) * cw);
      const y0 = Math.floor(r * ch), y1 = Math.floor((r + 1) * ch);
      for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { s += ndvi[y * W + x]; n++; }
      const m = n ? s / n : 0;
      cell.push(m); total += m;
    }
    const meanAll = total / cell.length;

    // --- Шаг 4–5: проблемные ячейки → связные зоны ---
    const bad = cell.map(m => m < threshold);
    const seen = new Array(cell.length).fill(false);
    const zones = [];
    for (let i = 0; i < cell.length; i++) {
      if (!bad[i] || seen[i]) continue;
      const stack = [i]; seen[i] = true;
      const members = [];
      while (stack.length) {
        const k = stack.pop(); members.push(k);
        const r = Math.floor(k / cols), c = k % cols;
        [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]].forEach(([rr, cc]) => {
          if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) return;
          const j = rr * cols + cc;
          if (bad[j] && !seen[j]) { seen[j] = true; stack.push(j); }
        });
      }
      let minR = 1e9, minC = 1e9, maxR = -1, maxC = -1, s = 0;
      members.forEach(k => {
        const r = Math.floor(k / cols), c = k % cols;
        minR = Math.min(minR, r); maxR = Math.max(maxR, r);
        minC = Math.min(minC, c); maxC = Math.max(maxC, c);
        s += cell[k];
      });
      const cx = ((minC + maxC + 1) / 2) / cols, cy = ((minR + maxR + 1) / 2) / rows;
      zones.push({
        id: zones.length + 1,
        x: minC * cw, y: minR * ch, w: (maxC - minC + 1) * cw, h: (maxR - minR + 1) * ch,
        cells: members.length,
        area: members.length / cell.length * 100,
        mean: s / members.length,
        where: where(cx, cy)
      });
    }
    // Самые серьёзные зоны — первыми
    zones.sort((a, b) => a.mean - b.mean).forEach((z, i) => (z.id = i + 1));

    // --- Рисуем рамки зон поверх карты ---
    ctx.lineWidth = Math.max(2, W / 300);
    ctx.font = `700 ${Math.max(12, W / 40)}px Manrope, sans-serif`;
    zones.forEach(z => {
      ctx.strokeStyle = '#ffffff';
      ctx.setLineDash([8, 5]);
      ctx.strokeRect(z.x + 2, z.y + 2, z.w - 4, z.h - 4);
      ctx.setLineDash([]);
      const label = `Зона ${z.id} · ${z.mean.toFixed(2)}`;
      const tw = ctx.measureText(label).width + 12;
      const ly = z.y > 26 ? z.y - 4 : z.y + z.h + 22;
      ctx.fillStyle = 'rgba(6,17,11,.85)';
      ctx.fillRect(z.x + 2, ly - 20, tw, 24);
      ctx.fillStyle = '#fff';
      ctx.fillText(label, z.x + 8, ly - 3);
    });

    return { zones, meanAll, width: W, height: H, threshold };
  }

  // Текст отчёта — такой же формат, как у Telegram-бота
  function report(res) {
    if (!res.zones.length) return `Проблемные зоны не обнаружены. Средний NDVI поля: ${res.meanAll.toFixed(2)}.`;
    const lines = res.zones.map(z =>
      `Зона ${z.id}: ${z.where}, ${z.area.toFixed(1)}% площади, ndvi_mean ${z.mean.toFixed(2)}`);
    return `Найдено проблемных зон: ${res.zones.length}\n` + lines.join('\n') +
      `\nСредний NDVI поля: ${res.meanAll.toFixed(2)}`;
  }

  // Демо-снимок «как с камеры NoIR»: здоровые растения — розово-красные,
  // в больном участке синий канал выше → NDVI ≈ 0.19
  function sample(w = 800, h = 600) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d');
    const img = x.createImageData(w, h), d = img.data;
    const zx = w * 0.68, zy = h * 0.32, zr = w * 0.13;
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let y = 0; y < h; y++) for (let X = 0; X < w; X++) {
      const i = (y * w + X) * 4;
      const row = Math.sin(y / 6) * 10;                // рядки посева
      const n = (rnd() - 0.5) * 22;                    // шум
      const dist = Math.hypot((X - zx) / 1.3, y - zy) / zr;
      const k = Math.max(0, Math.min(1, 1.35 - dist)); // плавный край больного участка
      const R = 212 + row + n - k * 74;
      const B = 56 + n * 0.5 + k * 56;
      d[i] = R; d[i + 1] = 95 + n * 0.6 - k * 10; d[i + 2] = B; d[i + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    return c;
  }

  return { analyze, report, sample, colormap };
})();

/* ---------- Подключение анализатора к странице ---------- */
function mountAnalyzer(root, { onResult } = {}) {
  if (!root) return;
  const stage = root.querySelector('.analyzer__stage');
  const canvas = root.querySelector('canvas');
  const drop = root.querySelector('.drop');
  const file = root.querySelector('input[type=file]');
  const out = root.querySelector('.result');
  const modeSel = root.querySelector('[name=mode]');
  const thr = root.querySelector('[name=threshold]');
  const thrOut = root.querySelector('.thr-out');
  let lastSrc = null, lastName = 'снимок';

  const run = () => {
    if (!lastSrc) return;
    out.innerHTML = '<p class="muted">Обрабатываю снимок, подождите…</p>';
    setTimeout(() => {
      try {
        const t0 = performance.now();
        const res = NDVI.analyze(lastSrc, canvas, { mode: modeSel.value, threshold: +thr.value });
        const ms = Math.round(performance.now() - t0);
        drop.style.display = 'none';
        render(res, ms);
        onResult && onResult(res, canvas, lastName);
      } catch (e) { out.innerHTML = `<p class="pill pill--bad">${e.message}</p>`; }
    }, 30);
  };

  const render = (res, ms) => {
    const head = res.zones.length
      ? `<span class="pill pill--bad">● Проблемных зон: ${res.zones.length}</span>`
      : `<span class="pill pill--ok">● Проблемные зоны не обнаружены</span>`;
    out.innerHTML = `
      <div class="row" style="justify-content:space-between">${head}<span class="pill">${ms} мс</span></div>
      <div class="kv" style="margin-top:.8rem"><span>Средний NDVI поля</span><span>${res.meanAll.toFixed(2)}</span></div>
      <div class="kv"><span>Порог проблемы</span><span>&lt; ${res.threshold.toFixed(2)}</span></div>
      ${res.zones.map(z => `<div class="zone"><span>Зона ${z.id} · ${z.where} · ${z.area.toFixed(1)}%</span><span>ndvi_mean ${z.mean.toFixed(2)}</span></div>`).join('')}
    `;
  };

  const loadFile = f => {
    if (!f || !f.type.startsWith('image/')) { out.innerHTML = '<p class="pill pill--bad">Нужен файл изображения (JPG/PNG)</p>'; return; }
    const img = new Image();
    img.onload = () => { lastSrc = img; lastName = f.name; run(); };
    img.src = URL.createObjectURL(f);
  };

  drop.addEventListener('click', () => file.click());
  file.addEventListener('change', () => loadFile(file.files[0]));
  ['dragover', 'dragenter'].forEach(ev => stage.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach(ev => stage.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('drag'); }));
  stage.addEventListener('drop', e => loadFile(e.dataTransfer.files[0]));

  root.querySelector('[data-act=sample]').addEventListener('click', () => {
    modeSel.value = 'noir'; lastSrc = NDVI.sample(); lastName = 'test_noir_shot.jpg'; run();
  });
  root.querySelector('[data-act=upload]').addEventListener('click', () => file.click());
  modeSel.addEventListener('change', run);
  thr.addEventListener('input', () => { thrOut.textContent = (+thr.value).toFixed(2); });
  thr.addEventListener('change', run);
}
