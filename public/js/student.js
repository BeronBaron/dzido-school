'use strict';

const Student = {
  views: {},
  _today: null,

  // -------------------------------------------------------------------------
  // Сегодня
  // -------------------------------------------------------------------------

  async today() {
    const data = await API.studentToday();
    this._today = data;
    const task = data.task;
    const exercises = task ? UI.taskExercises(task, { onlyPositive: true }) : [];
    const latest = {};
    for (const sub of data.submissions) {
      if (!latest[sub.exercise]) latest[sub.exercise] = sub;
    }
    const approved = exercises.filter((ex) => latest[ex.key] && latest[ex.key].status === 'approved').length;
    const progress = exercises.length ? Math.round((approved / exercises.length) * 100) : 0;
    const firstName = String(state.user.name).split(' ')[0];
    const s = data.stats;

    return `
      <section class="hero hero--student">
        <div class="hero__glow" aria-hidden="true"></div>
        <div class="hero__ring" aria-hidden="true"></div>
        <div class="hero__content">
          <div class="eyebrow eyebrow--light">Сегодня · ${UI.fmtDate(data.date, { weekday: true, force: true })}</div>
          <h1>Привет, ${esc(firstName)}!</h1>
          <p class="muted-light">${task ? 'Норма на сегодня уже ждёт. Выполняй и снимай видео.' : 'Задание появится, как только учитель его выдаст.'}</p>
          <div class="hero__chips">
            <span class="hero-chip">${icon('flame')} <strong>${s.streak}</strong> ${UI.plural(s.streak, ['день', 'дня', 'дней'])} серия</span>
            <span class="hero-chip">${icon('wallet')} <strong>${s.balance}</strong> ${UI.plural(s.balance, ['балл', 'балла', 'баллов'])} на счёте</span>
            <span class="hero-chip">${icon('trophy')} <strong>${s.rank ? `#${s.rank}` : '—'}</strong> в команде</span>
          </div>
        </div>
      </section>

      <section class="card norm-card">
        <div class="card-head">
          <div>
            <div class="eyebrow">Норма на сегодня</div>
            <h2>${task ? (progress >= 100 ? 'Всё зачтено — ты молодец!' : 'Выполни и сними видео') : 'Задание ещё не выдано'}</h2>
          </div>
          ${exercises.length ? `<span class="chip ${progress >= 100 ? 'chip--green' : 'chip--neutral'}">${approved} из ${exercises.length} зачтено</span>` : ''}
        </div>
        ${task ? `
          <div class="norm-layout">
            <div class="norm-ring">
              ${UI.ring(progress, { label: progress >= 100 ? 'норма' : 'выполнено' })}
            </div>
            <div class="exercise-list">
              ${exercises.map((ex) => this.exerciseItem(ex, task, latest[ex.key])).join('')}
            </div>
          </div>
          ${task.note ? `<p class="note">${icon('info')} <span>${esc(task.note)}</span></p>` : ''}
        ` : UI.emptyState('Пока тишина', 'Учитель скоро опубликует норму на сегодня — загляни чуть позже.', 'clipboard')}
      </section>

      <div class="grid-2">
        <section class="card wallet-teaser">
          <div class="wallet-teaser__icon">${icon('gift')}</div>
          <div class="grow">
            <div class="eyebrow">Магазин подарков</div>
            <h2>${s.balance > 0 ? `${s.balance} ${UI.plural(s.balance, ['балл', 'балла', 'баллов'])} уже можно потратить` : 'Копи баллы за тренировки'}</h2>
            <p class="muted small">Обменивай баллы на стикеры, музыку на тренировке, освобождение от разминки и другие подарки от учителя.</p>
          </div>
          <button class="btn btn--accent" data-nav="shop">В магазин ${icon('arrow')}</button>
        </section>

        <section class="card card--flat">
          <div class="eyebrow">Памятка</div>
          <h2>Как снять видео, чтобы зачли</h2>
          <ul class="tips">
            <li>${icon('camera')} <span>Снимай так, чтобы в кадре был виден весь корпус.</span></li>
            <li>${icon('clock')} <span>Не ускоряй и не обрезай видео — учитель оценивает технику.</span></li>
            <li>${icon('run')} <span>Для бега покажи маршрут или экран трекера с дистанцией.</span></li>
          </ul>
        </section>
      </div>`;
  },

  exerciseItem(ex, task, sub) {
    const meta = {
      key: ex.key,
      label: ex.label || 'Упражнение',
      unit: ex.unit || 'раз',
      icon: ex.icon || 'dumbbell',
      norm: ex.norm != null ? ex.norm : normFor(task, ex.key),
    };
    let action;
    if (!sub) {
      action = `<button class="btn btn--accent btn--sm" data-action="upload" data-exercise="${esc(meta.key)}">${icon('camera')} Сдать видео</button>`;
    } else if (sub.status === 'pending') {
      action = UI.statusChip('pending');
    } else if (sub.status === 'approved') {
      action = UI.statusChip('approved', sub.score);
    } else {
      action = `<button class="btn btn--soft btn--sm" data-action="upload" data-exercise="${esc(meta.key)}">${icon('refresh')} Повторить</button>`;
    }

    return `<div class="exercise-item ${sub ? `exercise-item--${sub.status}` : ''}">
      <span class="exercise-icon">${icon(meta.icon)}</span>
      <div class="grow">
        <strong>${esc(meta.label)}</strong>
        <div class="muted small">
          Норма: ${UI.normText(meta.norm, meta.unit)}
          ${sub && sub.result_value != null ? ` · твой результат: ${UI.normText(sub.result_value, meta.unit)}` : ''}
        </div>
        ${sub && sub.status === 'rejected' && sub.teacher_comment
          ? `<div class="exercise-comment">${icon('alert')} <span>${esc(sub.teacher_comment)}</span></div>` : ''}
      </div>
      <div class="exercise-action">${action}</div>
    </div>`;
  },

  openUpload(exercise) {
    const data = this._today;
    if (!data || !data.task) return toast('Сначала дождитесь задания от учителя', 'error');
    const ex = UI.taskExercises(data.task, { onlyPositive: true }).find((item) => item.key === exercise);
    if (!ex) return toast('Это упражнение не входит в задание на сегодня', 'error');
    const meta = {
      label: ex.label || 'Упражнение',
      unit: ex.unit || 'раз',
      icon: ex.icon || 'dumbbell',
      norm: ex.norm,
    };
    UI.openModal(`
      <div class="modal-head">
        <div>
          <div class="eyebrow">Сдача видео</div>
          <h2>${esc(meta.label)}</h2>
        </div>
        <button class="icon-btn" data-action="modal-close-btn" aria-label="Закрыть">${icon('x')}</button>
      </div>
      <div class="norm-banner">${icon(meta.icon)} <span>Норма учителя: <strong>${UI.normText(meta.norm, meta.unit)}</strong></span></div>
      <form class="stack" data-form="upload" data-exercise="${esc(exercise)}">
        <label class="upload-drop">
          <span class="upload-drop__icon">${icon('upload')}</span>
          <strong>Выбрать видео</strong>
          <span class="muted small">MP4, MOV, WebM · до 300 МБ</span>
          <input type="file" name="video" accept="video/*" required>
        </label>
        <div id="upload-preview" class="upload-preview hidden"></div>
        <label class="field">
          <span>Ваш результат (${esc(meta.unit)})</span>
          <input class="input" type="number" name="resultValue" min="0" step="0.1" placeholder="Например, ${fmtNum(meta.norm)}">
        </label>
        <label class="field">
          <span>Комментарий учителю (необязательно)</span>
          <textarea class="input" name="comment" rows="2" maxlength="500" placeholder="Самочувствие, условия, нюансы..."></textarea>
        </label>
        <button class="btn btn--accent btn--block" type="submit">${icon('upload')} Отправить на проверку</button>
      </form>
    `);
    return undefined;
  },

  previewVideo(input) {
    const file = input.files && input.files[0];
    const box = document.getElementById('upload-preview');
    if (!file || !box) return;
    UI.setUploadPreviewUrl(URL.createObjectURL(file));
    box.classList.remove('hidden');
    box.innerHTML = `
      <video class="upload-preview__video" src="${UI.getUploadPreviewUrl()}" controls playsinline muted></video>
      <div class="upload-preview__meta">
        ${icon('video')}
        <span class="grow"><strong>${esc(file.name)}</strong><span class="muted small block">${(file.size / 1024 / 1024).toFixed(1)} МБ</span></span>
      </div>`;
  },

  async submitUpload(form) {
    const fd = new FormData(form);
    fd.set('exercise', form.dataset.exercise);
    const btn = form.querySelector('button[type="submit"]');
    setBusy(btn, true, 'Загружаем видео…');
    try {
      await API.studentSubmit(fd);
      UI.closeModal();
      UI.celebrate({ count: 50 });
      toast('Видео отправлено на проверку', 'success');
      await navigate('today');
    } finally {
      setBusy(btn, false);
    }
  },

  // -------------------------------------------------------------------------
  // Рейтинг
  // -------------------------------------------------------------------------

  async ranking() {
    const data = await API.studentRanking();
    const me = data.me;
    const top = data.leaderboard.slice(0, 3);
    const podiumOrder = [top[1], top[0], top[2]].filter(Boolean);

    return `
      ${UI.pageHead({
        eyebrow: 'Кабинет ученика',
        title: 'Рейтинг команды',
        sub: `${esc(data.teamName || '')}${data.teacherName ? ` · учитель ${esc(data.teacherName)}` : ''}`,
      })}

      ${me ? `
        <section class="card card--dark me-card">
          <div class="hero__glow" aria-hidden="true"></div>
          <div class="row between wrap">
            <div>
              <div class="eyebrow eyebrow--light">Ваше место</div>
              <h2>#${me.rank} в команде</h2>
              <p class="muted-light">${me.approvedCount} зачтённых сдач · серия ${me.streak} ${UI.plural(me.streak, ['день', 'дня', 'дней'])}</p>
            </div>
            <div class="me-card__numbers">
              <div><strong data-count="${me.points}">${me.points}</strong><span>баллов</span></div>
              <div><strong data-decimals="1" data-count="${me.avgScore}">${fmtNum(me.avgScore)}</strong><span>ср. балл</span></div>
              <div><strong data-count="${me.balance}">${me.balance}</strong><span>баланс</span></div>
            </div>
          </div>
        </section>` : ''}

      ${top.length ? `
        <section class="podium">
          ${podiumOrder.map((s) => `
            <div class="podium__item podium__item--${s.rank}">
              <div class="podium__avatar">${avatar(s.name, s.rank === 1 ? 'avatar--lg' : '')}</div>
              <strong class="podium__name">${esc(s.name)}</strong>
              <span class="podium__points">${s.points} баллов</span>
              <div class="podium__bar"><span>${s.rank}</span></div>
            </div>`).join('')}
        </section>` : ''}

      <div class="card lb">
        ${data.leaderboard.map((s) => `
          <div class="lb-row ${me && s.id === me.id ? 'is-me' : ''}">
            <span class="rank-pos ${s.rank <= 3 ? 'rank-pos--top' : ''}">${s.rank}</span>
            ${avatar(s.name, 'avatar--sm')}
            <span class="grow">
              <strong>${esc(s.name)}${me && s.id === me.id ? ' <span class="you">вы</span>' : ''}</strong>
              <span class="muted small block">${s.approvedCount} зачтено · серия ${s.streak} · баланс ${s.balance}</span>
            </span>
            <span class="lb-points">${s.points}</span>
          </div>`).join('')}
      </div>

      <p class="hint">${icon('star')} <span>Баллы начисляются за зачтённые сдачи: оценка учителя (1–10) плюс 10 баллов за каждый день серии. Баллы можно тратить в магазине подарков.</span></p>`;
  },

  // -------------------------------------------------------------------------
  // Магазин
  // -------------------------------------------------------------------------

  async shop() {
    const data = await API.studentShop();
    const balance = data.balance;
    const spendShare = data.earned > 0 ? Math.round((balance / data.earned) * 100) : 0;
    const pending = data.purchases.filter((p) => p.status === 'pending');
    const history = data.purchases.filter((p) => p.status !== 'pending');

    return `
      ${UI.pageHead({
        eyebrow: 'Кабинет ученика',
        title: 'Магазин подарков',
        sub: 'Обменивай заработанные баллы на подарки от учителя.',
      })}

      <section class="card card--dark wallet">
        <div class="hero__glow" aria-hidden="true"></div>
        <div class="wallet__main">
          <div class="eyebrow eyebrow--light">Твой баланс</div>
          <div class="wallet__amount"><strong data-count="${balance}">${balance}</strong><span>${UI.plural(balance, ['балл', 'балла', 'баллов'])}</span></div>
          <p class="muted-light">Заработано ${data.earned} · потрачено ${data.spent}</p>
        </div>
        <div class="wallet__side">
          <div class="wallet__bar"><span style="width:${Math.min(100, spendShare)}%"></span></div>
          <p class="muted-light small">${data.earned > 0
            ? `${spendShare}% заработанных баллов ещё в кошельке. Сдавай видео, чтобы копить быстрее.`
            : 'Пока пусто. Зачтённые видео приносят баллы за оценку и серию дней.'}</p>
        </div>
      </section>

      <div class="section-head">
        <h2>Подарки</h2>
        <span class="chip chip--neutral">${data.items.length} ${UI.plural(data.items.length, ['подарок', 'подарка', 'подарков'])}</span>
      </div>

      ${data.items.length ? `
        <div class="shop-grid">
          ${data.items.map((item) => this.giftCard(item, balance)).join('')}
        </div>` : UI.emptyState('Магазин пока пуст', 'Учитель ещё не добавил подарки. Загляни позже.', 'gift')}

      ${data.purchases.length ? `
        <section class="card">
          <div class="card-head">
            <div>
              <div class="eyebrow">Мои заказы</div>
              <h2>${pending.length ? `${pending.length} ${UI.plural(pending.length, ['ждёт', 'ждут', 'ждут'])} выдачи` : 'История покупок'}</h2>
            </div>
          </div>
          <div class="order-list">
            ${[...pending, ...history].slice(0, 15).map((p) => `
              <div class="order-row">
                <span class="order-row__emoji">${esc(p.item_emoji)}</span>
                <div class="grow">
                  <strong class="order-row__title">${esc(p.item_title)}</strong>
                  <span class="muted small block">${UI.fmtDateTime(p.created_at)}</span>
                </div>
                <div class="order-row__end">
                  <span class="order-row__price">−${p.price}</span>
                  ${UI.orderChip(p.status)}
                </div>
              </div>`).join('')}
          </div>
          <p class="hint">${icon('info')} <span>Заказ выдаёт учитель на тренировке. Если отклонит — баллы вернутся на счёт.</span></p>
        </section>` : ''}`;
  },

  giftCard(item, balance) {
    const soldOut = item.stock !== null && item.stock <= 0;
    const missing = item.price - balance;
    let button;
    if (soldOut) {
      button = `<button class="btn btn--soft btn--block" disabled>Закончилось</button>`;
    } else if (missing > 0) {
      button = `<button class="btn btn--soft btn--block" disabled>Не хватает ${missing} ${UI.plural(missing, ['балла', 'баллов', 'баллов'])}</button>`;
    } else {
      button = `<button class="btn btn--accent btn--block" data-action="buy" data-id="${item.id}" data-title="${esc(item.title)}" data-price="${item.price}">${icon('cart')} Обменять за ${item.price}</button>`;
    }
    return `<article class="gift-card ${soldOut || missing > 0 ? 'gift-card--locked' : ''}">
      <div class="gift-card__top">
        <span class="gift-card__emoji">${esc(item.emoji)}</span>
        <span class="gift-card__price">${item.price}<small>${UI.plural(item.price, ['балл', 'балла', 'баллов'])}</small></span>
      </div>
      <div class="gift-card__body">
        <h3 class="gift-card__title">${esc(item.title)}</h3>
        <p class="gift-card__desc">${esc(item.description || '')}</p>
      </div>
      ${item.stock !== null && !soldOut ? `<span class="gift-card__stock">Осталось ${item.stock} шт.</span>` : ''}
      <div class="gift-card__actions">${button}</div>
    </article>`;
  },

  async buy(el) {
    const id = Number(el.dataset.id);
    const title = el.dataset.title || 'подарок';
    const price = Number(el.dataset.price);
    const ok = await UI.confirmDialog({
      title: `Обменять баллы на «${title}»?`,
      text: `Спишем ${price} ${UI.plural(price, ['балл', 'балла', 'баллов'])} с твоего счёта. Учитель увидит заказ и выдаст подарок.`,
      ok: `Обменять за ${price}`,
      emoji: '🎁',
    });
    if (!ok) return;
    try {
      await API.studentBuy(id);
      UI.celebrate({ count: 110 });
      toast('Подарок заказан! Учитель скоро его выдаст', 'success');
      await navigate('shop');
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  // -------------------------------------------------------------------------
  // История
  // -------------------------------------------------------------------------

  async history() {
    const { items } = await API.studentHistory();
    const groups = new Map();
    for (const item of items) {
      if (!groups.has(item.task_date)) groups.set(item.task_date, []);
      groups.get(item.task_date).push(item);
    }

    return `
      ${UI.pageHead({
        eyebrow: 'Кабинет ученика',
        title: 'История сдач',
        sub: 'Все ваши видео и оценки учителя.',
      })}
      ${items.length
        ? [...groups.entries()].map(([date, list]) => `
            <section class="history-group">
              <div class="history-date">${UI.fmtDate(date, { year: true, weekday: true })}</div>
              ${list.map((item) => this.historyItem(item)).join('')}
            </section>`).join('')
        : UI.emptyState('История пуста', 'Сданные видео появятся здесь.', 'history')}`;
  },

  historyItem(item) {
    const fallback = UI.exerciseMeta(item.exercise);
    const meta = {
      label: item.exercise_label || fallback.label,
      unit: item.exercise_unit || fallback.unit,
      icon: item.exercise_icon || fallback.icon,
    };
    const norm = item.exercise_norm != null
      ? item.exercise_norm
      : normFor({ pullups: item.pullups, squats: item.squats, run_km: item.run_km }, item.exercise);
    return `<div class="card sub-row">
      <span class="exercise-icon exercise-icon--sm">${icon(meta.icon)}</span>
      <div class="grow">
        <div class="row wrap sub-row__head">
          <strong>${esc(meta.label)}</strong>
          ${UI.statusChip(item.status, item.score)}
        </div>
        <div class="muted small">
          Результат: ${item.result_value != null ? UI.normText(item.result_value, meta.unit) : 'не указан'}
          ${norm ? ` · норма ${UI.normText(norm, meta.unit)}` : ''}
          · ${UI.fmtTime(item.created_at)}
        </div>
        ${item.teacher_comment ? `<div class="sub-comment">${icon('info')} <span>${esc(item.teacher_comment)}</span></div>` : ''}
      </div>
      ${item.hasVideo ? `<button class="icon-btn icon-btn--solid" data-action="open-video" data-id="${item.id}" title="Смотреть видео">${icon('play')}</button>` : ''}
    </div>`;
  },

  // -------------------------------------------------------------------------
  // Обработчики
  // -------------------------------------------------------------------------

  async handleAction(action, el) {
    if (action === 'upload') return this.openUpload(el.dataset.exercise);
    if (action === 'buy') return this.buy(el);
    return undefined;
  },

  async handleSubmit(form) {
    if (form.dataset.form === 'upload') await this.submitUpload(form);
  },
};

Student.views = {
  today: () => Student.today(),
  ranking: () => Student.ranking(),
  shop: () => Student.shop(),
  history: () => Student.history(),
};
