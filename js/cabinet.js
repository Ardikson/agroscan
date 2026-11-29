/* =========================================================
   AgroScan — личный кабинет
   ========================================================= */

document.addEventListener('DOMContentLoaded', () => {
  let user = Auth.current();

  // Не вошёл — показываем окно входа
  if (!user) {
    initAuthModal({ onSuccess: () => location.reload() });
    document.getElementById('authModal').classList.add('open');
    return;
  }

  const $ = id => document.getElementById(id);
  document.getElementById('dash').hidden = false;
  const save = () => Auth.save(user);

  /* ---------- Переключение вкладок ---------- */
  const side = $('side');
  document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('[data-panel]').forEach(p => p.classList.toggle('active', p.dataset.panel === b.dataset.tab));
    side.classList.remove('open');
    scrollTo(0, 0);
  }));
  $('sideToggle').addEventListener('click', () => side.classList.toggle('open'));
  $('logout').addEventListener('click', () => { Auth.logout(); location.href = 'index.html'; });

  /* ---------- Отрисовка всех блоков ---------- */
  function render() {
    const plan = PLANS[user.plan];
    const left = Math.max(0, plan.flights - user.flightsUsed);
    $('uName').textContent = user.name;
    $('uEmail').textContent = user.email;
    $('hello').textContent = `Здравствуйте, ${user.name}`;
    $('kPlan').textContent = plan.name;
    $('kFlights').textContent = `${left} из ${plan.flights}`;
    $('kBar').style.width = (left / plan.flights * 100) + '%';
    $('kFields').textContent = user.fields.length;
    $('kAnalyses').textContent = user.analyses.length;
    $('lastFly').textContent = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

    // Выпадающие списки полей
    const opts = user.fields.length
      ? user.fields.map(f => `<option value="${f.id}">${esc(f.name)} · ${f.area} га</option>`).join('')
      : '<option value="">Сначала добавьте поле</option>';
    $('flightField').innerHTML = opts;
    $('anField').innerHTML = '<option value="">Без привязки к полю</option>' + user.fields.map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('');

    // Список полей
    $('fieldList').innerHTML = user.fields.length
      ? user.fields.map(f => {
          const last = user.analyses.find(a => a.fieldId === f.id);
          const st = last ? (last.zones ? `<span class="pill pill--bad">${last.zones} зон · NDVI ${last.mean}</span>` : `<span class="pill pill--ok">норма · NDVI ${last.mean}</span>`) : '<span class="pill">нет анализов</span>';
          return `<div class="field-item"><div><b>${esc(f.name)}</b><br><span class="muted">${f.area} га · ${esc(f.crop)}</span></div><div class="row">${st}<button class="btn btn--ghost btn--sm" data-del="${f.id}">Удалить</button></div></div>`;
        }).join('')
      : '<div class="empty">Полей пока нет. Добавьте первое поле, чтобы заказывать вылеты и хранить историю.</div>';

    // История анализов
    const card = a => `<div class="card"><img src="${a.thumb}" alt="NDVI-карта ${esc(a.name)}"><p style="margin-top:.6rem"><b style="color:var(--text)">${esc(a.fieldName || a.name)}</b><br>${new Date(a.date).toLocaleString('ru-RU')}<br>${a.zones ? `<span style="color:var(--danger)">Зон: ${a.zones}</span>` : '<span style="color:var(--accent)">Проблем нет</span>'} · NDVI ${a.mean}</p></div>`;
    const empty = '<div class="empty">Анализов пока нет. Откройте вкладку «Анализ снимка».</div>';
    $('historyList').innerHTML = user.analyses.length ? user.analyses.map(card).join('') : empty;
    $('recent').innerHTML = user.analyses.length ? user.analyses.slice(0, 4).map(card).join('') : empty;

    // Тарифы
    $('planList').innerHTML = Object.entries(PLANS).map(([k, p]) => `
      <div class="card price-card ${k === user.plan ? 'price-card--hot' : ''}" style="transform:none">
        ${k === user.plan ? '<span class="badge">Текущий</span>' : ''}
        <h3>${p.name}</h3><div class="price">${fmt(p.month)} ₸ <small>/ мес</small></div>
        <ul><li>${p.area}</li><li>${p.flights} вылетов в месяц</li></ul>
        <button class="btn ${k === user.plan ? 'btn--ghost' : 'btn--primary'} btn--block" data-plan-set="${k}" ${k === user.plan ? 'disabled' : ''}>${k === user.plan ? 'Активен' : 'Перейти'}</button>
      </div>`).join('');
  }

  /* ---------- Действия ---------- */
  $('fieldForm').addEventListener('submit', e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    user.fields.push({ id: 'f' + Date.now(), name: d.name.trim(), area: +d.area, crop: d.crop });
    save(); e.target.reset(); render();
  });

  document.addEventListener('click', e => {
    const del = e.target.closest('[data-del]');
    if (del) { user.fields = user.fields.filter(f => f.id !== del.dataset.del); save(); render(); }
    const ps = e.target.closest('[data-plan-set]');
    if (ps) { user.plan = ps.dataset.planSet; user.flightsUsed = 0; save(); render(); }
  });

  $('orderFlight').addEventListener('click', () => {
    const msg = $('flightMsg');
    const plan = PLANS[user.plan];
    const f = user.fields.find(x => x.id === $('flightField').value);
    if (!f) { msg.className = 'form-msg err'; msg.textContent = 'Сначала добавьте поле во вкладке «Мои поля».'; return; }
    if (user.flightsUsed >= plan.flights) { msg.className = 'form-msg err'; msg.textContent = 'Лимит вылетов исчерпан. Смените тариф или закажите доп. вылет (9 000 ₸).'; return; }
    user.flightsUsed++; save(); render();
    msg.className = 'form-msg ok'; msg.textContent = `Вылет на поле «${f.name}» запланирован. Отчёт придёт в Telegram.`;
  });

  // Анализатор: сохраняем каждый результат в историю (миниатюра 320px)
  mountAnalyzer(document.getElementById('analyzer'), {
    onResult(res, canvas, name) {
      const t = document.createElement('canvas');
      t.width = 320; t.height = Math.round(320 * canvas.height / canvas.width);
      t.getContext('2d').drawImage(canvas, 0, 0, t.width, t.height);
      let thumb; try { thumb = t.toDataURL('image/jpeg', 0.7); } catch (e) { thumb = ''; }
      const fid = $('anField').value;
      const field = user.fields.find(f => f.id === fid);
      user.analyses.unshift({ name, fieldId: fid || null, fieldName: field ? field.name : null, date: Date.now(), zones: res.zones.length, mean: res.meanAll.toFixed(2), thumb });
      user.analyses = user.analyses.slice(0, 24);
      save(); render();
    }
  });

  render();
});

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
