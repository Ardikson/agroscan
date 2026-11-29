/* =========================================================
   AgroScan — скрипты главной страницы
   ========================================================= */

document.addEventListener('DOMContentLoaded', () => {
  initAuthModal();

  /* ---------- Шапка: фон при прокрутке и мобильное меню ---------- */
  const header = document.querySelector('.header');
  const onScroll = () => header.classList.toggle('scrolled', scrollY > 30);
  onScroll(); addEventListener('scroll', onScroll, { passive: true });
  const nav = document.querySelector('.nav');
  document.querySelector('.burger').addEventListener('click', () => {
    nav.classList.toggle('open');
    header.classList.toggle('scrolled', nav.classList.contains('open') || scrollY > 30);
  });
  nav.querySelectorAll('a').forEach(a => a.addEventListener('click', () => nav.classList.remove('open')));

  /* ---------- Плавное появление блоков ---------- */
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }), { threshold: 0.12 });
  document.querySelectorAll('.reveal').forEach(el => io.observe(el));

  /* ---------- NDVI-анализатор ---------- */
  mountAnalyzer(document.getElementById('analyzer'));

  /* ---------- Анимация диалога с Telegram-ботом ---------- */
  const chat = document.querySelector('.chat');
  if (chat) {
    const msgs = [...chat.children];
    const play = () => msgs.forEach((m, i) => setTimeout(() => m.classList.add('show'), 400 + i * 900));
    const cio = new IntersectionObserver(es => { if (es[0].isIntersecting) { play(); cio.disconnect(); } }, { threshold: .3 });
    cio.observe(chat);
  }

  /* ---------- Пример: снимок NoIR → NDVI-карта ---------- */
  const raw = document.getElementById('camRaw'), map = document.getElementById('camNdvi');
  if (raw && map) {
    const sample = NDVI.sample(640, 480);
    raw.width = 640; raw.height = 480;
    raw.getContext('2d').drawImage(sample, 0, 0);
    NDVI.analyze(sample, map, { mode: 'noir', threshold: 0.3 });
  }

  initPricing();
  initCalc();
  initHerd();
});

/* =========================================================
   Тарифы: переключатель месяц / год
   ========================================================= */
function initPricing() {
  const sw = document.querySelector('#billing');
  if (!sw) return;
  const paint = period => {
    sw.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.period === period));
    document.querySelectorAll('[data-plan]').forEach(el => {
      const p = PLANS[el.dataset.plan];
      const price = period === 'year' ? p.month * 12 * 0.8 : p.month;
      el.querySelector('.price').innerHTML = `${fmt(price)} ₸ <small>/ ${period === 'year' ? 'год' : 'мес'}</small>`;
      el.querySelector('.price-note').textContent = period === 'year'
        ? `≈ ${fmt(p.month * 0.8)} ₸ в месяц · экономия ${fmt(p.month * 12 * 0.2)} ₸`
        : `или ${fmt(p.month * 12 * 0.8)} ₸ в год со скидкой 20%`;
    });
  };
  sw.querySelectorAll('button').forEach(b => b.addEventListener('click', () => paint(b.dataset.period)));
  paint('month');
}

/* =========================================================
   Калькулятор: выгода фермера + модель для команды
   ========================================================= */
const CROPS = {
  wheat:  { name: 'Пшеница',      yield: 1.4, price: 110000 },
  barley: { name: 'Ячмень',       yield: 1.5, price: 95000 },
  sun:    { name: 'Подсолнечник', yield: 1.2, price: 230000 },
  potato: { name: 'Картофель',    yield: 22,  price: 120000 }
};
function initCalc() {
  const f = document.getElementById('calcForm');
  if (!f) return;
  const $ = s => f.querySelector(s);
  const out = id => document.getElementById(id);

  const update = () => {
    const area = +$('[name=area]').value;
    const crop = CROPS[$('[name=crop]').value];
    const loss = +$('[name=loss]').value / 100;
    const fert = +$('[name=fert]').value;
    const fertSave = +$('[name=fertSave]').value / 100;
    f.querySelectorAll('output[data-for]').forEach(o => {
      const v = +$(`[name=${o.dataset.for}]`).value;
      o.textContent = o.dataset.for === 'area' ? `${fmt(v)} га` : o.dataset.for === 'fert' ? `${fmt(v)} ₸/га` : `${v}%`;
    });

    // Подбираем тариф по площади
    const planKey = area <= 50 ? 'start' : area <= 300 ? 'farmer' : 'agro';
    const plan = PLANS[planKey];
    const yearCost = plan.month * 12 * 0.8;

    const harvest = area * crop.yield * crop.price;    // стоимость урожая
    const saved = harvest * loss;                       // сохранённый урожай
    const fertMoney = area * fert * fertSave;           // экономия удобрений
    const benefit = saved + fertMoney;
    const net = benefit - yearCost;

    out('cSaved').textContent = fmt(saved) + ' ₸';
    out('cFert').textContent = fmt(fertMoney) + ' ₸';
    out('cPlan').textContent = `${plan.name} · ${fmt(yearCost)} ₸/год`;
    out('cNet').textContent = (net >= 0 ? '+' : '') + fmt(net) + ' ₸';
    out('cRoi').textContent = yearCost ? `окупаемость ×${(benefit / yearCost).toFixed(1)}` : '';
  };
  f.addEventListener('input', update); update();

  // Модель для команды: сколько дронов → сколько клиентов → выручка
  const t = document.getElementById('teamForm');
  const upd2 = () => {
    const drones = +t.querySelector('[name=drones]').value;
    const perDrone = +t.querySelector('[name=perDrone]').value;
    const avgCheck = +t.querySelector('[name=avgCheck]').value;
    const cost = +t.querySelector('[name=droneCost]').value;
    t.querySelectorAll('output[data-for]').forEach(o => {
      const v = +t.querySelector(`[name=${o.dataset.for}]`).value;
      o.textContent = o.dataset.for === 'drones' ? `${v} шт` : o.dataset.for === 'perDrone' ? `${v} вылетов` : `${fmt(v)} ₸`;
    });
    const flights = drones * perDrone;          // вылетов в месяц всего
    const clients = Math.floor(flights / 6);    // клиент тарифа «Фермер» = 6 вылетов
    const revenueM = clients * avgCheck;
    const capex = drones * cost;
    out('tFlights').textContent = fmt(flights);
    out('tClients').textContent = fmt(clients);
    out('tRevM').textContent = fmt(revenueM) + ' ₸';
    out('tRevY').textContent = fmt(revenueM * 12) + ' ₸';
    out('tPayback').textContent = revenueM ? `${(capex / revenueM).toFixed(1)} мес` : '—';
  };
  t.addEventListener('input', upd2); upd2();
}

/* =========================================================
   Симуляция стада: дрон следит за коровами
   1 пиксель ≈ 1.5 метра
   ========================================================= */
function initHerd() {
  const cv = document.getElementById('herdCanvas');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const W = 960, H = 600; cv.width = W; cv.height = H;
  const alertsBox = document.getElementById('herdAlerts');
  const status = document.getElementById('herdStatus');
  const M_PER_PX = 1.5, STRAY_LIMIT = 200; // метров

  let center = { x: W * 0.42, y: H * 0.55 }, drift = { x: 0.25, y: 0.1 };
  const cows = Array.from({ length: 26 }, (_, i) => ({
    id: 100 + i, x: center.x + (Math.random() - .5) * 140, y: center.y + (Math.random() - .5) * 100,
    vx: 0, vy: 0, stray: false, alerted: false, bull: false
  }));
  // Два быка
  const bulls = [cows[3], cows[17]];
  bulls.forEach((b, i) => { b.bull = true; b.id = i ? 'Б-2' : 'Б-1'; b.x = center.x + (i ? 80 : -80); });
  let mating = false, fightAlerted = false, t = 0;
  let drone = { a: 0 };

  const now = () => new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const pushAlert = (text, type = '') => {
    const el = document.createElement('div');
    el.className = 'alert ' + (type ? 'alert--' + type : '');
    el.innerHTML = `<time>${now()}</time><div>${text}</div>`;
    alertsBox.prepend(el);
    while (alertsBox.children.length > 6) alertsBox.lastChild.remove();
  };

  const centroid = () => {
    const list = cows.filter(c => !c.stray);
    return { x: list.reduce((s, c) => s + c.x, 0) / list.length, y: list.reduce((s, c) => s + c.y, 0) / list.length };
  };

  const strayOne = () => {
    const free = cows.filter(c => !c.stray && !c.bull);
    const c = free[Math.floor(Math.random() * free.length)];
    c.stray = true; c.alerted = false;
    const ang = Math.random() * Math.PI * 2;
    c.dir = { x: Math.cos(ang), y: Math.sin(ang) * 0.6 };
  };
  const reset = () => {
    cows.forEach(c => { c.stray = false; c.alerted = false; });
    mating = false; fightAlerted = false;
    document.getElementById('btnMating').classList.remove('btn--primary');
    pushAlert('Все животные в стаде. Мониторинг продолжается.', 'ok');
  };

  document.getElementById('btnStray').addEventListener('click', strayOne);
  document.getElementById('btnMating').addEventListener('click', e => {
    mating = !mating; fightAlerted = false;
    e.currentTarget.classList.toggle('btn--primary', mating);
    pushAlert(mating ? 'Включён режим «Сезон спаривания»: дрон следит за быками.' : 'Режим «Сезон спаривания» выключен.', 'ok');
  });
  document.getElementById('btnReset').addEventListener('click', reset);

  function step() {
    t++;
    // Стадо медленно перемещается по пастбищу
    center.x += drift.x; center.y += drift.y;
    if (center.x < 220 || center.x > W - 260) drift.x *= -1;
    if (center.y < 200 || center.y > H - 160) drift.y *= -1;

    const cen = centroid();
    cows.forEach(c => {
      if (c.stray) {
        c.vx = c.dir.x * 0.9; c.vy = c.dir.y * 0.9;
        if (c.x < 20 || c.x > W - 20) c.dir.x *= -1;
        if (c.y < 20 || c.y > H - 20) c.dir.y *= -1;
      } else if (c.bull && mating) {
        // Быки идут навстречу друг другу
        const other = c === bulls[0] ? bulls[1] : bulls[0];
        const dx = other.x - c.x, dy = other.y - c.y, d = Math.hypot(dx, dy) || 1;
        c.vx = dx / d * 0.7; c.vy = dy / d * 0.7;
        if (d < 18) { c.vx = c.vy = 0; }
      } else {
        // Обычная корова: держится рядом с центром стада + немного случайности
        c.vx = c.vx * 0.9 + ((center.x - c.x) * 0.0008 + (Math.random() - .5) * 0.25);
        c.vy = c.vy * 0.9 + ((center.y - c.y) * 0.0008 + (Math.random() - .5) * 0.25);
        // Коровы не стоят вплотную: мягко отталкиваются друг от друга
        cows.forEach(o => {
          if (o === c || o.stray) return;
          const dx = c.x - o.x, dy = c.y - o.y, d = Math.hypot(dx, dy);
          if (d > 0 && d < 34) { c.vx += dx / d * 0.06; c.vy += dy / d * 0.06; }
        });
      }
      c.x += c.vx; c.y += c.vy;

      // Проверка: не отошла ли корова слишком далеко
      if (c.stray) {
        const dist = Math.hypot(c.x - cen.x, c.y - cen.y) * M_PER_PX;
        c.dist = dist;
        if (dist > STRAY_LIMIT && !c.alerted) {
          c.alerted = true;
          pushAlert(`Корова #${c.id} отошла от стада на ${Math.round(dist)} м. Фермеру отправлено уведомление в Telegram.`);
        }
      }
    });

    if (mating && !fightAlerted) {
      const d = Math.hypot(bulls[0].x - bulls[1].x, bulls[0].y - bulls[1].y) * M_PER_PX;
      if (d < 45) { fightAlerted = true; pushAlert(`Возможный поединок быков ${bulls[0].id} и ${bulls[1].id} (расстояние ${Math.round(d)} м). Срочно проверьте стадо.`, 'danger'); }
    }

    const strays = cows.filter(c => c.stray && c.alerted).length;
    status.textContent = strays ? `${strays} вне стада` : (mating && fightAlerted ? 'риск поединка' : 'все в стаде');
    status.className = 'pill ' + (strays || fightAlerted ? 'pill--bad' : 'pill--ok');
    draw(cen);
    requestAnimationFrame(step);
  }

  function draw(cen) {
    // Пастбище
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#16351f'); g.addColorStop(1, '#0d2314');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // Сетка «как на экране дрона»
    ctx.strokeStyle = 'rgba(163,230,53,.06)'; ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    // Безопасный радиус стада
    const R = STRAY_LIMIT / M_PER_PX;
    ctx.beginPath(); ctx.arc(cen.x, cen.y, R, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(163,230,53,.05)'; ctx.fill();
    ctx.setLineDash([6, 6]); ctx.strokeStyle = 'rgba(163,230,53,.45)'; ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(163,230,53,.8)'; ctx.font = '600 13px JetBrains Mono, monospace';
    ctx.fillText(`зона стада · ${STRAY_LIMIT} м`, cen.x - R + 10, cen.y - R + 22);

    // Коровы
    cows.forEach(c => {
      if (c.stray && c.alerted) {
        ctx.strokeStyle = 'rgba(248,113,113,.7)'; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(cen.x, cen.y); ctx.lineTo(c.x, c.y); ctx.stroke(); ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(c.x, c.y, 16 + Math.sin(t / 6) * 3, 0, Math.PI * 2);
        ctx.strokeStyle = '#f87171'; ctx.lineWidth = 2; ctx.stroke(); ctx.lineWidth = 1;
        ctx.fillStyle = '#fca5a5'; ctx.font = '700 12px Manrope, sans-serif';
        ctx.fillText(`#${c.id} · ${Math.round(c.dist)} м`, c.x + 14, c.y - 12);
      }
      const r = c.bull ? 10 : 7;
      ctx.beginPath(); ctx.ellipse(c.x, c.y, r * 1.4, r, Math.atan2(c.vy, c.vx), 0, Math.PI * 2);
      ctx.fillStyle = c.bull ? '#facc15' : (c.stray && c.alerted ? '#f87171' : '#e8f3ea');
      ctx.fill();
      if (c.bull) { ctx.fillStyle = '#facc15'; ctx.font = '700 11px Manrope, sans-serif'; ctx.fillText(c.id, c.x + 14, c.y + 4); }
    });

    if (mating && fightAlerted) {
      const mx = (bulls[0].x + bulls[1].x) / 2, my = (bulls[0].y + bulls[1].y) / 2;
      ctx.beginPath(); ctx.arc(mx, my, 30 + Math.sin(t / 5) * 5, 0, Math.PI * 2);
      ctx.strokeStyle = '#f87171'; ctx.lineWidth = 3; ctx.stroke(); ctx.lineWidth = 1;
    }

    // Дрон облетает стадо
    drone.a += 0.012;
    const dx = cen.x + Math.cos(drone.a) * (R * 0.75), dy = cen.y + Math.sin(drone.a) * (R * 0.5);
    ctx.beginPath(); ctx.arc(dx, dy, 60, 0, Math.PI * 2); ctx.fillStyle = 'rgba(52,211,153,.08)'; ctx.fill();
    ctx.save(); ctx.translate(dx, dy);
    ctx.strokeStyle = '#34d399'; ctx.lineWidth = 2;
    [[-9, -9], [9, -9], [-9, 9], [9, 9]].forEach(([a, b]) => { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(a, b); ctx.stroke(); ctx.beginPath(); ctx.arc(a, b, 5, 0, Math.PI * 2); ctx.stroke(); });
    ctx.fillStyle = '#34d399'; ctx.fillRect(-3, -3, 6, 6);
    ctx.restore();
  }

  pushAlert('Дрон AgroScan-01 начал облёт пастбища. 26 голов в стаде.', 'ok');
  setTimeout(strayOne, 3500);
  requestAnimationFrame(step);
}
