'use strict';

const GIFT_EMOJIS = ['🎁', '🧢', '🧃', '📸', '🎵', '🎟️', '🎯', '🏅', '🥇', '🏆', '👕', '⚽', '🍫', '📚', '🎬', '🎮', '💪', '🥤', '🎨', '⭐'];

const Teacher = {
  views: {},
  // Выбранные, но ещё не сохранённые видео-эталоны своих упражнений и
  // результаты их разбора ИИ (ключ — data-ref-key строки редактора).
  _refState: new Map(),
  _refSeq: 0,

  // -------------------------------------------------------------------------
  // Обзор
  // -------------------------------------------------------------------------

  async dashboard() {
    const data = await API.teacherOverview();
    state.pendingCount = data.pendingCount;
    state.shopPending = data.shopPending;
    const task = data.todayTask;
    const todayNorms = task ? UI.taskExercises(task, { onlyPositive: true }) : [];
    const activityBars = data.activity.map((a, i) => ({
      label: UI.shortWeekday(a.date),
      value: a.count,
      highlight: i === data.activity.length - 1,
      title: `${UI.fmtDate(a.date, { force: true })}: ${a.count} ${UI.plural(a.count, ['сдача', 'сдачи', 'сдач'])}`,
    }));
    const weekTotal = data.activity.reduce((sum, a) => sum + a.count, 0);

    return `
      ${this.hero({
        data,
      })}

      <section class="stats">
        ${UI.statCard({ label: 'Учеников', count: data.studentsCount, hint: 'во всех командах', icon: 'users' })}
        ${UI.statCard({ label: 'На проверке', count: data.pendingCount, hint: 'видео ждут оценки', icon: 'video', tone: data.pendingCount ? 'accent' : '' })}
        ${UI.statCard({ label: 'Активны сегодня', count: data.activeToday, hint: 'сдали видео', icon: 'flame', tone: 'lime' })}
        ${UI.statCard({ label: 'Средний балл', value: data.avgScore ? `${fmtNum(data.avgScore)}<span class="stat__of">/10</span>` : '—', hint: 'за всё время', icon: 'star', tone: 'gold' })}
      </section>

      <div class="grid-2">
        <div class="col-stack">
          <section class="card">
            <div class="card-head">
              <div>
                <div class="eyebrow">Сегодня</div>
                <h2>Задание на день</h2>
              </div>
              <button class="btn btn--soft btn--sm" data-nav="task">${icon(task ? 'edit' : 'plus')} ${task ? 'Изменить' : 'Выдать'}</button>
            </div>
            ${task ? `
              ${todayNorms.length ? `<div class="norms">
                ${todayNorms.map((ex) => this.normPill(ex)).join('')}
              </div>` : '<p class="muted small">Нормы на сегодня не заданы.</p>'}
              ${task.note ? `<p class="note">${icon('info')} <span>${esc(task.note)}</span></p>` : ''}
            ` : UI.emptyState('Задание не выдано', 'Ученики увидят норму, как только вы её сохраните.', 'clipboard')}
          </section>

          <section class="card">
            <div class="card-head">
              <div>
                <div class="eyebrow">Дисциплина</div>
                <h2>Активность за 7 дней</h2>
              </div>
              <span class="chip chip--neutral">${weekTotal} ${UI.plural(weekTotal, ['сдача', 'сдачи', 'сдач'])}</span>
            </div>
            ${UI.bars(activityBars)}
          </section>
        </div>

        <div class="col-stack">
          <section class="card">
            <div class="card-head">
              <div>
                <div class="eyebrow">Рейтинг</div>
                <h2>Топ учеников</h2>
              </div>
              <button class="btn btn--soft btn--sm" data-nav="team">Команды ${icon('chevron')}</button>
            </div>
            ${data.top.length
              ? `<div class="rank-list">${data.top.map((s) => this.rankRow(s)).join('')}</div>`
              : UI.emptyState('Пока никого', 'Добавьте учеников по коду команды.', 'users')}
          </section>

          <section class="card">
            <div class="card-head">
              <div>
                <div class="eyebrow">Баллы с пользой</div>
                <h2>Магазин подарков</h2>
              </div>
              <button class="btn btn--soft btn--sm" data-nav="shop">Открыть ${icon('chevron')}</button>
            </div>
            ${data.recentPurchases.length
              ? `<div class="order-list">${data.recentPurchases.map((p) => `
                  <div class="order-row">
                    <span class="order-row__emoji">${esc(p.item_emoji)}</span>
                    <div class="grow">
                      <strong class="order-row__title">${esc(p.item_title)}</strong>
                      <span class="muted small block">${esc(p.student_name)}${p.team_name ? ` · ${esc(p.team_name)}` : ''} · ${UI.fmtDateTime(p.created_at)}</span>
                    </div>
                    <div class="order-row__end">
                      <span class="order-row__price">−${p.price}</span>
                      ${UI.orderChip(p.status)}
                    </div>
                  </div>`).join('')}</div>`
              : UI.emptyState('Заказов пока нет', 'Когда ученик обменяет баллы на подарок, заказ появится здесь.', 'gift')}
          </section>
        </div>
      </div>

      ${data.pendingCount ? `
        <section class="cta-banner">
          <div class="cta-banner__glow" aria-hidden="true"></div>
          <div class="row">
            <span class="pending-bubble">${data.pendingCount}</span>
            <div>
              <h2>Видео ждут проверки</h2>
              <p class="muted-light">Оцените технику и зачтите упражнения.</p>
            </div>
          </div>
          <button class="btn btn--dark" data-nav="review">Проверить ${icon('arrow')}</button>
        </section>` : ''}
    `;
  },

  hero({ data }) {
    const today = localISODate();
    const teams = data.teams || [];
    const teamsCount = data.teamsCount || teams.length;
    const teamsLabel = `${teamsCount} ${UI.plural(teamsCount, ['команда', 'команды', 'команд'])}`;
    return `<section class="hero hero--teacher">
      <div class="hero__glow" aria-hidden="true"></div>
      <div class="hero__ring" aria-hidden="true"></div>
      <div class="hero__content">
        <div class="eyebrow eyebrow--light">Кабинет учителя · ${UI.fmtDate(today, { weekday: true, force: true })}</div>
        <h1>Команда в тонусе?</h1>
        <p class="muted-light">${esc(teamsLabel)} · ${data.studentsCount} ${UI.plural(data.studentsCount, ['ученик', 'ученика', 'учеников'])}</p>
        <div class="hero__chips">
          <span class="hero-chip">${icon('video')} <strong>${data.pendingCount}</strong> на проверке</span>
          <span class="hero-chip">${icon('gift')} <strong>${data.shopPending}</strong> ${UI.plural(data.shopPending, ['заказ', 'заказа', 'заказов'])} в магазине</span>
          <span class="hero-chip">${icon('flame')} <strong>${data.activeToday}</strong> ${UI.plural(data.activeToday, ['активен', 'активны', 'активны'])} сегодня</span>
        </div>
      </div>
      <div class="hero__actions">
        <div class="hero__code-label">Команды и коды для учеников</div>
        <div class="hero__code-row">
          ${teams.slice(0, 2).map((t) => `
            <button class="code-pill" data-action="copy" data-copy="${esc(t.code)}" title="${esc(t.name)} — скопировать код">
              ${esc(t.code)} ${icon('copy')}
            </button>`).join('')}
          <button class="btn btn--lime" data-nav="team" title="Все команды и коды">${icon('users')} Команды${teamsCount > 2 ? ` · ${teamsCount}` : ''}</button>
        </div>
      </div>
    </section>`;
  },

  normPill(ex) {
    return `<span class="norm-pill">
      <span class="norm-pill__icon">${icon(ex.icon || 'dumbbell')}</span>
      <span class="norm-pill__text">${esc(ex.label)}</span>
      <strong>${UI.normText(ex.norm, ex.unit)}</strong>
    </span>`;
  },

  rankRow(student) {
    return `<button class="rank-row" data-action="open-student" data-id="${student.id}">
      <span class="rank-pos ${student.rank <= 3 ? 'rank-pos--top' : ''}">${student.rank <= 3 ? icon('medal') : student.rank}</span>
      ${avatar(student.name, 'avatar--sm')}
      <span class="grow">
        <strong>${esc(student.name)}</strong>
        <span class="muted small block">${student.approvedCount} зачтено · серия ${student.streak}</span>
      </span>
      <span class="rank-points">${student.points}<span>баллов</span></span>
    </button>`;
  },

  // -------------------------------------------------------------------------
  // Команда
  // -------------------------------------------------------------------------

  async team() {
    const { teams } = await API.teacherTeams();
    this._teams = teams;
    let active = teams.find((t) => t.id === state.teamId);
    if (!active) active = teams[0];
    if (!active) {
      return `
        ${UI.pageHead({
          eyebrow: 'Кабинет учителя',
          title: 'Команды',
          sub: 'Создайте первую команду и получите код для учеников.',
        })}
        ${UI.emptyState('Команд пока нет', 'Нажмите «Новая команда», чтобы создать первую.', 'users')}
        <div><button class="btn btn--accent" data-action="team-create">${icon('plus')} Новая команда</button></div>`;
    }
    state.teamId = active.id;
    const { students } = await API.teacherStudents(active.id);
    const totalStudents = teams.reduce((sum, t) => sum + (Number(t.studentCount) || 0), 0);
    const code = active.code;
    return `
      ${UI.pageHead({
        eyebrow: 'Кабинет учителя',
        title: 'Команды',
        sub: `${teams.length} ${UI.plural(teams.length, ['команда', 'команды', 'команд'])} · ${totalStudents} ${UI.plural(totalStudents, ['ученик', 'ученика', 'учеников'])} · у каждой команды свой код`,
        actions: `<button class="btn btn--accent" data-action="team-create">${icon('plus')} Новая команда</button>`,
      })}

      <div class="team-tabs" role="tablist" aria-label="Команды">
        ${teams.map((t) => `
          <button class="team-tab ${t.id === active.id ? 'is-active' : ''}" type="button" role="tab" aria-selected="${t.id === active.id ? 'true' : 'false'}" data-action="team-select" data-id="${t.id}">
            <span class="team-tab__name">${esc(t.name)}</span>
            <span class="team-tab__count">${Number(t.studentCount) || 0}</span>
          </button>`).join('')}
      </div>

      <section class="code-card">
        <div class="code-card__icon">${icon('key')}</div>
        <div class="grow">
          <div class="eyebrow eyebrow--light">Код команды</div>
          <h2 class="code-card__title">${esc(active.name)}</h2>
          <div class="code-card__row">
            <strong class="code-card__code">${esc(code)}</strong>
            <button class="chip-btn" data-action="copy" data-copy="${esc(code)}">${icon('copy')} Копировать</button>
          </div>
          <p class="muted-light small">Ученики вводят этот код при регистрации и попадают в команду «${esc(active.name)}». Если сменить код, старый перестанет работать.</p>
        </div>
        <div class="code-card__actions">
          <button class="btn btn--soft btn--sm" data-action="team-rename" data-id="${active.id}">${icon('edit')} Переименовать</button>
          <button class="btn btn--accent btn--sm" data-action="team-code" data-id="${active.id}">${icon('refresh')} Сменить код</button>
          ${teams.length > 1 && Number(active.studentCount) === 0 ? `<button class="icon-btn icon-btn--dark" data-action="team-delete" data-id="${active.id}" data-name="${esc(active.name)}" title="Удалить пустую команду" aria-label="Удалить пустую команду">${icon('trash')}</button>` : ''}
        </div>
      </section>

      <div class="row between wrap team-toolbar">
        <span class="section-title">Ученики команды</span>
        <label class="search">${icon('search')}<input class="input" data-filter="team" placeholder="Найти ученика" aria-label="Найти ученика"></label>
      </div>

      ${students.length ? `
        <div class="card team-table">
          <div class="team-head">
            <span>Место и ученик</span><span>Баллы</span><span>Баланс</span><span>Серия</span><span>За 30 дней</span><span>Ср. балл</span><span></span>
          </div>
          ${students.map((s) => `
            <button class="team-row" data-action="open-student" data-id="${s.id}" data-name="${esc(String(s.name).toLowerCase())}">
              <span class="team-student">
                <span class="rank-pos ${s.rank <= 3 ? 'rank-pos--top' : ''}">${s.rank}</span>
                ${avatar(s.name)}
                <span class="team-student__text">
                  <strong>${esc(s.name)}</strong>
                  <span class="muted small block">${esc(s.email)}</span>
                </span>
              </span>
              <span class="team-metric"><strong>${s.points}</strong><span class="muted tiny">заработано</span></span>
              <span class="team-metric team-metric--balance"><strong>${s.balance}</strong><span class="muted tiny">в кошельке</span></span>
              <span class="team-metric"><strong>${s.streak}</strong><span class="muted tiny">${UI.plural(s.streak, ['день', 'дня', 'дней'])}</span></span>
              <span class="team-metric"><strong>${s.submissions30}</strong><span class="muted tiny">${s.activeDays30} ${UI.plural(s.activeDays30, ['день', 'дня', 'дней'])}</span></span>
              <span class="team-metric"><strong>${s.avgScore ? fmtNum(s.avgScore) : '—'}</strong><span class="muted tiny">из 10</span></span>
              <span class="team-chevron">${icon('chevron')}</span>
            </button>`).join('')}
        </div>
        <p class="hint">${icon('star')} <span>Баллы = сумма оценок за зачтённые сдачи + 10 за каждый день серии. Баланс — сколько баллов ученик ещё не потратил в магазине. Рейтинг считается внутри каждой команды отдельно.</span></p>
      ` : UI.emptyState(`В команде «${active.name}» пока нет учеников`, `Отправьте ученикам код ${code} — после регистрации они появятся здесь.`, 'users')}
    `;
  },

  async openStudent(id) {
    UI.openModal('<div class="modal-loading"><span class="spinner spinner--lg"></span></div>', { wide: true });
    try {
      const data = await API.teacherStudent(id);
      const s = data.stats;
      UI.openModal(`
        <div class="modal-head">
          <div class="row">
            ${avatar(data.student.name, 'avatar--lg')}
            <div>
              <h2>${esc(data.student.name)}</h2>
              <p class="muted small">${esc(data.student.email)}${data.student.team_name ? ` · команда «${esc(data.student.team_name)}»` : ''}</p>
              ${data.student.height_cm || data.student.weight_kg ? `
                <div class="row wrap review-meta">
                  ${data.student.height_cm ? `<span class="meta-pill">Рост: <strong>${fmtNum(data.student.height_cm)} см</strong></span>` : ''}
                  ${data.student.weight_kg ? `<span class="meta-pill">Вес: <strong>${fmtNum(data.student.weight_kg)} кг</strong></span>` : ''}
                </div>` : ''}
            </div>
          </div>
          <button class="icon-btn" data-action="modal-close-btn" aria-label="Закрыть">${icon('x')}</button>
        </div>
        ${s ? `
          <div class="mini-stats">
            <div><strong>${s.points}</strong><span>баллов</span></div>
            <div><strong>${s.balance}</strong><span>баланс</span></div>
            <div><strong>#${s.rank}</strong><span>место</span></div>
            <div><strong>${s.streak}</strong><span>серия</span></div>
            <div><strong>${s.avgScore ? fmtNum(s.avgScore) : '—'}</strong><span>ср. балл</span></div>
            <div><strong>${s.submissions30}</strong><span>сдач за 30 дн.</span></div>
          </div>` : ''}
        <h3 class="section-title">Последние сдачи</h3>
        ${data.submissions.length
          ? `<div class="sub-list">${data.submissions.map((sub) => this.submissionRow(sub)).join('')}</div>`
          : UI.emptyState('Сдач пока нет', 'Ученик ещё не присылал видео.', 'video')}
        <div class="danger-zone">
          <div>
            <strong>Удалить из команды</strong>
            <span class="muted small block">Аккаунт, видео и баллы ученика будут удалены без возможности восстановления.</span>
          </div>
          <button class="btn btn--danger-soft btn--sm" data-action="delete-student" data-id="${data.student.id}" data-name="${esc(data.student.name)}">${icon('trash')} Удалить</button>
        </div>
      `, { wide: true });
    } catch (err) {
      UI.closeModal();
      toast(err.message, 'error');
    }
  },

  submissionRow(sub) {
    const fallback = UI.exerciseMeta(sub.exercise);
    const meta = {
      label: sub.exercise_label || fallback.label,
      unit: sub.exercise_unit || fallback.unit,
      icon: sub.exercise_icon || fallback.icon,
    };
    const norm = sub.exercise_norm != null
      ? sub.exercise_norm
      : normFor({ pullups: sub.pullups, squats: sub.squats, run_m: sub.run_m }, sub.exercise);
    return `<div class="sub-row">
      <span class="exercise-icon exercise-icon--sm">${icon(meta.icon)}</span>
      <div class="grow">
        <div class="row wrap sub-row__head">
          <strong>${esc(meta.label)}</strong>
          ${UI.statusChip(sub.status, sub.score)}
        </div>
        <div class="muted small">
          ${UI.fmtDate(sub.task_date, { year: true })} ·
          результат ${sub.result_value != null ? UI.normText(sub.result_value, meta.unit) : 'не указан'}
          ${norm ? ` · норма ${UI.normText(norm, meta.unit)}` : ''}
        </div>
        ${sub.ai ? `<div class="exercise-ai">${UI.aiBadge(sub.ai, { reviewed: true })}</div>` : ''}
        ${sub.teacher_comment ? `<div class="sub-comment">${icon('info')} <span>${esc(sub.teacher_comment)}</span></div>` : ''}
      </div>
      ${sub.hasVideo ? `<button class="icon-btn icon-btn--solid" data-action="open-video" data-id="${sub.id}" title="Смотреть видео">${icon('play')}</button>` : ''}
    </div>`;
  },

  openCodeModal(teamId) {
    const team = (this._teams || []).find((t) => t.id === Number(teamId));
    if (!team) return;
    const code = team.code || '';
    UI.openModal(`
      <div class="modal-head">
        <div>
          <div class="eyebrow">Команда</div>
          <h2>Код команды «${esc(team.name)}»</h2>
        </div>
        <button class="icon-btn" data-action="modal-close-btn" aria-label="Закрыть">${icon('x')}</button>
      </div>
      <p class="muted small">Ученики вводят этот код при регистрации и попадают в команду «${esc(team.name)}». После смены кода старый перестанет работать.</p>
      <div class="code-big">
        <span>${esc(code)}</span>
        <button class="icon-btn" data-action="copy" data-copy="${esc(code)}" title="Скопировать">${icon('copy')}</button>
      </div>
      <form class="stack" data-form="team-code" data-id="${team.id}">
        <label class="field">
          <span>Новый код</span>
          <input class="input input--code" name="code" placeholder="DZIDO-XXXX" maxlength="20" autocomplete="off" spellcheck="false">
          <span class="field-hint">4–20 символов: латиница, цифры и дефис. Оставьте пустым — сгенерируем случайный.</span>
        </label>
        <div class="row wrap">
          <button class="btn btn--accent" type="submit">${icon('check')} Сохранить код</button>
          <button class="btn btn--soft" type="button" data-action="team-code-random">${icon('refresh')} Случайный код</button>
        </div>
      </form>
    `);
  },

  async saveTeamCode(teamId, code, btn) {
    UI.setBusy(btn, true);
    try {
      const { team } = await API.teacherTeamUpdate(teamId, { code });
      UI.closeModal();
      toast(`Новый код команды «${team.name}»: ${team.code}`, 'success');
      await navigate('team');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      UI.setBusy(btn, false);
    }
  },

  async randomTeamCode(el) {
    const form = el.closest('form');
    const teamId = Number(form?.dataset.id);
    if (!teamId) return;
    await this.saveTeamCode(teamId, '', el);
  },

  openCreateTeamModal() {
    UI.openModal(`
      <div class="modal-head">
        <div>
          <div class="eyebrow">Новая команда</div>
          <h2>Добавить команду</h2>
        </div>
        <button class="icon-btn" data-action="modal-close-btn" aria-label="Закрыть">${icon('x')}</button>
      </div>
      <p class="muted small">У каждой команды свой код приглашения, свой состав учеников и отдельный рейтинг.</p>
      <form class="stack" data-form="team-create">
        <label class="field">
          <span>Название команды</span>
          <input class="input" name="name" required minlength="2" maxlength="80" placeholder="Например, 7 «А» или Секция дзюдо">
        </label>
        <label class="field">
          <span>Код команды (необязательно)</span>
          <input class="input input--code" name="code" placeholder="DZIDO-XXXX" maxlength="20" autocomplete="off" spellcheck="false">
          <span class="field-hint">4–20 символов: латиница, цифры и дефис. Оставьте пустым — сгенерируем случайный.</span>
        </label>
        <button class="btn btn--accent btn--block" type="submit">${icon('plus')} Создать команду</button>
      </form>
    `);
  },

  async createTeam(form) {
    const fd = new FormData(form);
    const btn = form.querySelector('button[type="submit"]');
    setBusy(btn, true);
    try {
      const { team } = await API.teacherTeamCreate({ name: fd.get('name'), code: fd.get('code') });
      UI.closeModal();
      state.teamId = team.id;
      toast(`Команда «${team.name}» создана · код ${team.code}`, 'success');
      await navigate('team');
    } finally {
      setBusy(btn, false);
    }
    return undefined;
  },

  openRenameTeamModal(team) {
    if (!team) return;
    UI.openModal(`
      <div class="modal-head">
        <div>
          <div class="eyebrow">Команда</div>
          <h2>Переименовать команду</h2>
        </div>
        <button class="icon-btn" data-action="modal-close-btn" aria-label="Закрыть">${icon('x')}</button>
      </div>
      <form class="stack" data-form="team-rename" data-id="${team.id}">
        <label class="field">
          <span>Название команды</span>
          <input class="input" name="name" required minlength="2" maxlength="80" value="${esc(team.name)}">
          <span class="field-hint">Код команды не изменится: ${esc(team.code)}</span>
        </label>
        <div class="row wrap">
          <button class="btn btn--accent" type="submit">${icon('check')} Сохранить название</button>
          <button class="btn btn--soft" type="button" data-action="modal-close-btn">Отмена</button>
        </div>
      </form>
    `);
  },

  async renameTeam(form) {
    const id = Number(form.dataset.id);
    const name = form.querySelector('[name="name"]').value.trim();
    const btn = form.querySelector('button[type="submit"]');
    setBusy(btn, true);
    try {
      const { team } = await API.teacherTeamUpdate(id, { name });
      UI.closeModal();
      toast(`Команда переименована: «${team.name}»`, 'success');
      await navigate('team');
    } finally {
      setBusy(btn, false);
    }
  },

  async deleteTeam(el) {
    const id = Number(el.dataset.id);
    const name = el.dataset.name || 'команду';
    const ok = await UI.confirmDialog({
      title: `Удалить команду «${name}»?`,
      text: 'Команда пуста, поэтому её можно удалить без потери учеников. Код перестанет работать.',
      ok: 'Удалить команду',
      danger: true,
      emoji: '👥',
    });
    if (!ok) return;
    try {
      await API.teacherTeamDelete(id);
      if (state.teamId === id) state.teamId = null;
      toast('Команда удалена', 'success');
      await navigate('team');
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async deleteStudent(el) {
    const id = Number(el.dataset.id);
    const name = el.dataset.name || 'ученика';
    const ok = await UI.confirmDialog({
      title: `Удалить ${name}?`,
      text: 'Аккаунт ученика, все его видео и баллы будут удалены из команды без возможности восстановления.',
      ok: 'Удалить навсегда',
      danger: true,
      emoji: '🗑️',
    });
    if (!ok) {
      await this.openStudent(id);
      return;
    }
    try {
      await API.teacherDeleteStudent(id);
      UI.closeModal();
      toast(`${name} удалён из команды`, 'success');
      await navigate('team');
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  // -------------------------------------------------------------------------
  // Задание
  // -------------------------------------------------------------------------

  async task() {
    const date = state.taskDate || localISODate();
    const [{ task }, { tasks }] = await Promise.all([API.teacherTask(date), API.teacherTasks()]);
    // Перерисовка редактора начинает выбор видео-эталонов заново.
    for (const st of this._refState.values()) {
      if (st && st.token) st.token.cancelled = true;
    }
    this._refState = new Map();
    const customRows = task
      ? UI.taskExercises(task).filter((ex) => !ex.builtin).map((ex) => ({
          id: ex.id, label: ex.label, norm: ex.norm, unit: ex.unit,
          aiEnabled: ex.aiEnabled !== false,
          hasRefVideo: Boolean(ex.hasRefVideo),
          aiProfile: ex.aiProfile || null,
          refVideoUrl: ex.refVideoUrl || null,
        }))
      : [];
    return `
      ${UI.pageHead({
        eyebrow: 'Кабинет учителя',
        title: 'Задание на день',
        sub: 'Норма для команды на выбранную дату. Базовые упражнения и свои — в одном задании.',
      })}

      <div class="grid-2 grid-2--wide">
        <section class="card">
          <div class="card-head">
            <div>
              <div class="eyebrow">${task ? 'Норма сохранена' : 'Норма не задана'}</div>
              <h2>${UI.fmtDate(date, { year: true, weekday: true, force: true })}</h2>
            </div>
            <div class="row wrap">
              <button class="btn btn--soft btn--sm" data-action="task-today">Сегодня</button>
              <input class="input input--date" type="date" value="${date}" data-change-action="task-date" aria-label="Дата задания">
            </div>
          </div>
          <form class="stack" data-form="task" data-date="${date}">
            <div class="norm-fields">
              <label class="field">
                <span>${icon('pullups')} Подтягивания, раз</span>
                <input class="input" type="number" name="pullups" min="0" max="999" value="${task ? task.pullups : ''}" placeholder="15">
              </label>
              <label class="field">
                <span>${icon('squats')} Приседания, раз</span>
                <input class="input" type="number" name="squats" min="0" max="999" value="${task ? task.squats : ''}" placeholder="50">
              </label>
              <label class="field">
                <span>${icon('run')} Бег, м</span>
                <input class="input" type="number" name="runM" min="0" max="999999" step="1" value="${task ? task.run_m : ''}" placeholder="2000">
              </label>
            </div>

            <div class="custom-exercises">
              <div class="row between wrap">
                <span class="section-title">Свои упражнения</span>
                <button class="btn btn--soft btn--sm" type="button" data-action="task-add-exercise">${icon('plus')} Добавить упражнение</button>
              </div>
              <div class="custom-list" data-custom-rows>
                ${this.customExerciseRows(customRows)}
              </div>
              <p class="field-hint">Любое упражнение кроме базовых: отжимания, планка, прыжки на скакалке. Для ИИ-подсчёта загрузите короткое видео-эталон — ИИ разберёт движение и будет считать такие же повторы у учеников. Без видео отключите ИИ: результат проверите вручную.</p>
              <datalist id="unit-options">
                <option value="раз"></option>
                <option value="м"></option>
                <option value="км"></option>
                <option value="сек"></option>
                <option value="мин"></option>
                <option value="подходов"></option>
                <option value="повторений"></option>
                <option value="метров"></option>
              </datalist>
            </div>

            <label class="field">
              <span>Комментарий команде</span>
              <textarea class="input" name="note" rows="2" maxlength="300" placeholder="Что снимать, на что обратить внимание...">${task ? esc(task.note || '') : ''}</textarea>
            </label>
            <div class="row wrap">
              <button class="btn btn--accent" type="submit">${icon('check')} Сохранить задание</button>
              <button class="btn btn--ghost" type="button" data-action="task-copy-yesterday">${icon('copy')} Скопировать вчерашнее</button>
            </div>
          </form>
        </section>

        <section class="card">
          <div class="card-head">
            <div>
              <div class="eyebrow">Архив</div>
              <h2>История заданий</h2>
            </div>
          </div>
          ${tasks.length
            ? `<div class="task-history">${tasks.map((t) => this.taskHistoryRow(t, date)).join('')}</div>`
            : UI.emptyState('История пуста', 'Сохранённые задания появятся здесь.', 'calendar')}
        </section>
      </div>`;
  },

  customExerciseRows(rows) {
    if (!rows || !rows.length) {
      return '<p class="custom-empty muted small" data-custom-empty>Пока нет своих упражнений — только подтягивания, приседания и бег.</p>';
    }
    return rows.map((row) => this.customExerciseRow(row)).join('');
  },

  customExerciseRow(row = {}) {
    const key = `r${(this._refSeq += 1)}`;
    const aiEnabled = row.aiEnabled !== false;
    const profile = row.aiProfile || null;
    const refUrl = row.id && row.hasRefVideo
      ? (row.refVideoUrl || `/api/task-exercises/${row.id}/reference-video`)
      : '';
    const refReps = profile ? Number(profile.reps) || 0 : 0;
    // Сколько повторов в видео-эталоне насчитал ИИ (до правки учителем).
    const refAiReps = profile
      ? (profile.aiReps != null && Number.isFinite(Number(profile.aiReps)) ? Number(profile.aiReps) : refReps)
      : 0;
    const rawCal = profile && profile.calibrated && typeof profile.calibrated === 'object'
      ? profile.calibrated : null;
    const refCal = rawCal
      ? {
        exact: Boolean(rawCal.exact),
        credible: Boolean(rawCal.credible),
        target: Number(rawCal.target) || 0,
        achieved: Number(rawCal.achieved) || 0,
      }
      : null;
    const info = {
      key,
      refVideo: Boolean(row.hasRefVideo),
      refOk: Boolean(row.hasRefVideo && profile),
      refReps,
      refAiReps,
      refConf: profile && profile.confidence != null ? Math.round(Number(profile.confidence) * 100) : null,
      refCal,
      refUrl,
      copyFrom: row.copyFromId || null,
      copyOk: Boolean(row.copyFromId && row.hasRefVideo && profile),
      copyReps: refReps,
      copyAiReps: refAiReps,
      copyConf: profile && profile.confidence != null ? Math.round(Number(profile.confidence) * 100) : null,
      copyCal: refCal,
    };
    const attrs = [
      `data-ref-key="${key}"`,
      row.id ? `data-custom-id="${row.id}"` : '',
      info.refVideo ? 'data-ref-video="1"' : '',
      info.refOk ? 'data-ref-ok="1"' : '',
      info.refOk ? `data-ref-reps="${info.refReps}"` : '',
      info.refOk ? `data-ref-ai-reps="${info.refAiReps}"` : '',
      info.refConf != null ? `data-ref-conf="${info.refConf}"` : '',
      info.refOk && info.refCal
        ? `data-ref-cal="${info.refCal.exact ? 'exact' : 'off'}:${info.refCal.credible ? '1' : '0'}:${info.refCal.achieved}"`
        : '',
      info.refUrl ? `data-ref-url="${esc(info.refUrl)}"` : '',
      info.copyFrom ? `data-copy-from="${info.copyFrom}"` : '',
      info.copyOk ? 'data-copy-ok="1"' : '',
      info.copyOk ? `data-copy-reps="${info.copyReps}"` : '',
      info.copyOk ? `data-copy-ai-reps="${info.copyAiReps}"` : '',
      info.copyConf != null ? `data-copy-conf="${info.copyConf}"` : '',
      info.copyOk && info.copyCal
        ? `data-copy-cal="${info.copyCal.exact ? 'exact' : 'off'}:${info.copyCal.credible ? '1' : '0'}:${info.copyCal.achieved}"`
        : '',
    ].filter(Boolean).join(' ');
    return `<div class="custom-row" data-custom-row ${attrs}>
      <label class="field custom-row__name">
        <span>Упражнение</span>
        <input class="input" name="customName" required minlength="2" maxlength="60" value="${esc(row.label || '')}" placeholder="Например, Отжимания">
      </label>
      <label class="field">
        <span>Норма</span>
        <input class="input" type="number" name="customNorm" required min="1" max="999999" step="1" value="${row.norm != null ? esc(row.norm) : ''}" placeholder="30">
      </label>
      <label class="field">
        <span>Единица</span>
        <input class="input" name="customUnit" required maxlength="20" list="unit-options" value="${esc(row.unit || 'раз')}" placeholder="раз">
      </label>
      <button class="icon-btn icon-btn--danger custom-row__remove" type="button" data-action="task-remove-exercise" title="Убрать упражнение" aria-label="Убрать упражнение">${icon('trash')}</button>
      <div class="custom-ai">
        <label class="field custom-ai__mode">
          <span>ИИ-подсчёт повторов</span>
          <select class="input" data-custom-mode>
            <option value="ref" ${aiEnabled ? 'selected' : ''}>По видео-эталону</option>
            <option value="off" ${aiEnabled ? '' : 'selected'}>Отключён — ручная проверка</option>
          </select>
        </label>
        <div class="custom-ai__ref ${aiEnabled ? '' : 'hidden'}" data-custom-ref>${this.customRefHtml(info)}</div>
      </div>
    </div>`;
  },

  refSummary(result) {
    const reps = Number(result.count) || 0;
    const conf = result.confidence != null ? Math.round(Number(result.confidence) * 100) : null;
    const parts = [reps > 0
      ? `насчитано ${reps} ${UI.plural(reps, ['повтор', 'повтора', 'повторов'])}`
      : 'полный повтор не найден — ИИ сверит отдельные фазы движения'];
    if (conf != null) parts.push(`уверенность ${conf}%`);
    return parts.join(' · ');
  },

  customRefHtml(info) {
    const state = this._refState.get(info.key) || null;
    const conf = (c) => (c != null && Number.isFinite(Number(c)) ? ` · уверенность ${c}%` : '');
    const word = (n) => UI.plural(n, ['повтор', 'повтора', 'повторов']);
    // Учитель сам пишет, сколько повторов/подходов было в видео-эталоне:
    // число ИИ подставляется как подсказка, но его можно исправить.
    const countField = (value, hint) => `<label class="field custom-ai__count">
        <span>Сколько повторов/подходов в видео</span>
        <input class="input" type="number" min="0" max="9999" step="1" inputmode="numeric" data-ref-count value="${value != null ? esc(value) : ''}" placeholder="Например, 10">
        ${hint ? `<span class="field-hint">${esc(hint)}</span>` : ''}
      </label>`;
    const fileInput = (label) => `<input class="input input--file" type="file" accept="video/*" data-ref-input aria-label="${esc(label)}">`;
    const clearBtn = `<button class="btn btn--ghost btn--sm" type="button" data-action="task-ref-clear">${icon('x')} Убрать</button>`;
    if (state && state.file) {
      const name = esc(state.file.name);
      const size = (state.file.size / 1024 / 1024).toFixed(1);
      const fileLine = `<div class="custom-ai__file">${icon('video')} <span class="custom-ai__filename">${name} · ${size} МБ</span> ${clearBtn}</div>`;
      if (state.status === 'analyzing') {
        const pct = Math.round((state.progress || 0) * 100);
        return `<div class="custom-ai__status"><span class="spinner spinner--sm"></span> <span data-custom-ref-status>Разбираем видео-эталон… ${pct}%</span></div>${fileLine}`;
      }
      if (state.status === 'done' && state.result) {
        const warnings = Array.isArray(state.result.warnings) && state.result.warnings.length
          ? `<ul class="custom-ai__warnings">${state.result.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`
          : '';
        const aiReps = Number(state.result.count) || 0;
        return `<div class="custom-ai__status custom-ai__status--ok">${icon('check')} <span data-custom-ref-status>ИИ разобрал эталон: ${esc(this.refSummary(state.result))}.</span></div>
          ${countField(aiReps, `ИИ насчитал ${aiReps} ${word(aiReps)} — напишите своё число, если он ошибся.`)}
          ${warnings}${fileLine}`;
      }
      const res = state.result || {};
      const reason = res.reason || (Array.isArray(res.warnings) && res.warnings[0]) || 'не удалось разобрать движение';
      return `<div class="custom-ai__status custom-ai__status--err">${icon('alert')} <span data-custom-ref-status>ИИ не смог разобрать видео: ${esc(reason)}. Загрузите другое видео или отключите ИИ-подсчёт.</span></div>${fileLine}`;
    }
    if (info.refOk) {
      const ai = info.refAiReps != null ? info.refAiReps : info.refReps;
      const manual = ai !== info.refReps;
      const cal = info.refCal || null;
      // После перекалибровки под число учителя детектор считает уже другое
      // число (cal.achieved): показываем его как актуальный результат ИИ,
      // а исходное число ИИ (ai) — как справку, сколько он насчитал до правки.
      const tuned = Boolean(cal && manual && cal.exact && cal.achieved === info.refReps);
      let saved;
      if (tuned) {
        saved = cal.credible
          ? `Видео-эталон загружено: в видео ${info.refReps} ${word(info.refReps)}. ИИ перенастроен под число учителя и теперь считает ${cal.achieved} ${word(cal.achieved)}${conf(info.refConf)}.`
          : `Видео-эталон загружено: в видео ${info.refReps} ${word(info.refReps)}. ИИ перенастроен под число учителя и считает ${cal.achieved} ${word(cal.achieved)}, но серия повторов получилась неровной${conf(info.refConf)}.`;
      } else if (manual) {
        saved = `Видео-эталон загружено: в видео ${info.refReps} ${word(info.refReps)} (указал учитель; ИИ насчитал ${ai}${conf(info.refConf)}).`;
      } else {
        saved = `Видео-эталон загружено: в видео ${info.refReps} ${word(info.refReps)}${conf(info.refConf)}.`;
      }
      let hint;
      if (manual && cal) {
        if (cal.exact && cal.credible) {
          hint = `Изначально ИИ насчитал ${ai} ${word(ai)}, но вы указали ${info.refReps} ${word(info.refReps)} — детектор для учеников перестроен под это число, и ИИ теперь считает ${cal.achieved} ${word(cal.achieved)}. Можно изменить число и сохранить задание ещё раз.`;
        } else if (cal.exact) {
          hint = `Изначально ИИ насчитал ${ai} ${word(ai)}, вы указали ${info.refReps} ${word(info.refReps)} — детектор настроен под ${cal.achieved} ${word(cal.achieved)}, но серия повторов получилась неровной — проверяйте учеников внимательнее.`;
        } else {
          hint = `Изначально ИИ насчитал ${ai} ${word(ai)}, вы указали ${info.refReps} ${word(info.refReps)}, но точно настроить детектор не удалось (ИИ находит ${cal.achieved} ${word(cal.achieved)}) — проверяйте результаты учеников вручную.`;
        }
      } else if (manual) {
        hint = `ИИ насчитал ${ai} ${word(ai)}, но сохранено число учителя. Чтобы ИИ подстроил подсчёт у учеников, загрузите видео-эталон заново.`;
      } else {
        hint = `ИИ насчитал ${ai} ${word(ai)}; если ошибся — исправьте число и сохраните задание: детектор для учеников настроится под него.`;
      }
      return `<div class="custom-ai__status custom-ai__status--ok">${icon('check')} <span>${esc(saved)}</span>
          ${info.refUrl ? `<a class="custom-ai__link" href="${esc(info.refUrl)}" target="_blank" rel="noopener">${icon('play')} Смотреть</a>` : ''}</div>
        ${countField(info.refReps, hint)}
        <div class="custom-ai__file"><span class="muted small">Заменить видео-эталон:</span> ${fileInput('Заменить видео-эталон')}</div>`;
    }
    if (info.refVideo) {
      return `<div class="custom-ai__status custom-ai__status--err">${icon('alert')} <span>Видео-эталон загружено, но ИИ не смог его разобрать. Загрузите другое видео или отключите ИИ-подсчёт.</span></div>
        <div class="custom-ai__file">${fileInput('Загрузить другое видео-эталон')}</div>`;
    }
    if (info.copyFrom && info.copyOk) {
      const ai = info.copyAiReps != null ? info.copyAiReps : info.copyReps;
      const manual = ai !== info.copyReps;
      const cal = info.copyCal || null;
      const tuned = Boolean(cal && manual && cal.exact && cal.credible && cal.achieved === info.copyReps);
      const copyText = tuned
        ? `Видео-эталон и настройки ИИ будут скопированы из вчерашнего задания (в видео ${info.copyReps} ${word(info.copyReps)} — указал учитель; ИИ перенастроен под это число и теперь считает ${cal.achieved}${conf(info.copyConf)}).`
        : `Видео-эталон и настройки ИИ будут скопированы из вчерашнего задания (в видео ${info.copyReps} ${word(info.copyReps)}${manual ? ` — указал учитель, ИИ насчитал ${ai}` : ''}${conf(info.copyConf)}).`;
      return `<div class="custom-ai__status">${icon('copy')} <span>${copyText}</span></div>
        ${countField(info.copyReps, 'Если число неверное — исправьте его перед сохранением.')}
        <div class="custom-ai__file"><span class="muted small">Заменить видео-эталон:</span> ${fileInput('Заменить видео-эталон')}</div>`;
    }
    return `<div class="custom-ai__file">${fileInput('Видео-эталон упражнения')}</div>
      <p class="field-hint">Короткое видео (5–30 с), как выполнять упражнение: человек в кадре целиком. ИИ разберёт движение и будет считать такие же повторы у учеников. Сколько повторов/подходов было в видео, вы сможете указать сами — ИИ только предложит своё число, а затем подстроит подсчёт у учеников под ваше.</p>`;
  },

  updateRowRef(row) {
    if (!row) return;
    const profileReps = Number(row.dataset.refReps || 0);
    const profileAiReps = row.dataset.refAiReps != null && row.dataset.refAiReps !== ''
      ? Number(row.dataset.refAiReps) : profileReps;
    const copyReps = Number(row.dataset.copyReps || 0);
    const copyAiReps = row.dataset.copyAiReps != null && row.dataset.copyAiReps !== ''
      ? Number(row.dataset.copyAiReps) : copyReps;
    const profileConf = row.dataset.refConf ? Number(row.dataset.refConf) : null;
    const parseCal = (raw) => {
      if (!raw) return null;
      const parts = raw.split(':');
      return {
        exact: parts[0] === 'exact',
        credible: parts[1] === '1',
        achieved: Number(parts[2]) || 0,
      };
    };
    const refCal = parseCal(row.dataset.refCal);
    const copyCal = parseCal(row.dataset.copyCal);
    const info = {
      key: row.dataset.refKey,
      refVideo: row.dataset.refVideo === '1',
      refOk: row.dataset.refOk === '1',
      refReps: profileReps,
      refAiReps: profileAiReps,
      refConf: profileConf,
      refCal,
      refUrl: row.dataset.refUrl || '',
      copyFrom: row.dataset.copyFrom ? Number(row.dataset.copyFrom) : null,
      copyOk: row.dataset.copyOk === '1',
      copyReps,
      copyAiReps,
      copyConf: row.dataset.copyConf ? Number(row.dataset.copyConf) : null,
      copyCal,
    };
    const box = row.querySelector('[data-custom-ref]');
    if (box) box.innerHTML = this.customRefHtml(info);
  },

  onRefFileChange(input) {
    const row = input.closest('[data-custom-row]');
    if (!row) return;
    const key = row.dataset.refKey;
    const file = input.files && input.files[0];
    if (!file) return;
    const prev = this._refState.get(key);
    if (prev && prev.token) prev.token.cancelled = true;
    const state = {
      file, status: 'analyzing', progress: 0, result: null, token: { cancelled: false },
    };
    this._refState.set(key, state);
    this.updateRowRef(row);
    this.runRefAnalysis(row, state);
  },

  async runRefAnalysis(row, state) {
    const url = URL.createObjectURL(state.file);
    const video = document.createElement('video');
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const canvas = document.createElement('canvas');
    try {
      const result = await PoseEngine.analyzeVideo({
        video,
        canvas,
        reference: true,
        exerciseLabel: 'Видео-эталон',
        token: state.token,
        onProgress: ({ progress }) => {
          if (state.token.cancelled) return;
          state.progress = progress;
          const statusEl = row.querySelector('[data-custom-ref-status]');
          if (statusEl) {
            statusEl.textContent = `Разбираем видео-эталон… ${Math.round(progress * 100)}%`;
          } else {
            this.updateRowRef(row);
          }
        },
      });
      if (state.token.cancelled) return;
      if (result && result.status === 'ok' && result.profile) {
        state.status = 'done';
        state.result = result;
      } else {
        state.status = 'error';
        state.result = result || { status: 'failed', reason: 'Сбой ИИ-анализа' };
      }
    } catch (err) {
      if (state.token.cancelled) return;
      state.status = 'error';
      state.result = { status: 'failed', reason: 'Сбой ИИ-анализа' };
    } finally {
      URL.revokeObjectURL(url);
      try { video.removeAttribute('src'); video.load(); } catch (err) { /* ignore */ }
    }
    if (state.token.cancelled) return;
    this.updateRowRef(row);
  },

  clearRefInput(el) {
    const row = el.closest('[data-custom-row]');
    if (!row) return;
    const st = this._refState.get(row.dataset.refKey);
    if (st && st.token) st.token.cancelled = true;
    this._refState.delete(row.dataset.refKey);
    this.updateRowRef(row);
  },

  // Число повторов/подходов в видео-эталоне, которое ввёл учитель.
  // Пустое поле — берём значение по умолчанию (число ИИ или сохранённое).
  readRefCount(row, fallback) {
    const fallbackValue = fallback == null || !Number.isFinite(Number(fallback))
      ? null
      : Math.max(0, Math.min(9999, Math.round(Number(fallback))));
    const input = row.querySelector('[data-ref-count]');
    if (!input) return fallbackValue;
    const raw = String(input.value == null ? '' : input.value).trim();
    if (!raw) return fallbackValue;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > 9999) return null;
    return n;
  },

  taskHistoryRow(t, activeDate) {
    const chips = UI.taskExercises(t, { onlyPositive: true }).map((ex) => {
      if (ex.key === 'pullups') return `<span>${fmtNum(ex.norm)} подт.</span>`;
      if (ex.key === 'squats') return `<span>${fmtNum(ex.norm)} прис.</span>`;
      if (ex.key === 'run') return `<span>${UI.normText(ex.norm, ex.unit)}</span>`;
      return `<span>${esc(ex.label)} · ${fmtNum(ex.norm)} ${esc(ex.unit)}</span>`;
    }).join('');
    return `<button class="task-history__row ${t.date === activeDate ? 'is-active' : ''}" data-action="task-open" data-date="${t.date}">
      <span>
        <strong>${UI.fmtDate(t.date, { year: true })}</strong>
        <span class="muted tiny block">${t.submissions_count} ${UI.plural(t.submissions_count, ['сдача', 'сдачи', 'сдач'])}</span>
      </span>
      <span class="task-history__norms">${chips || '<span>без норм</span>'}</span>
    </button>`;
  },

  addCustomExercise(el) {
    const form = el.closest('form');
    const list = form?.querySelector('[data-custom-rows]');
    if (!list) return undefined;
    const empty = list.querySelector('[data-custom-empty]');
    if (empty) empty.remove();
    list.insertAdjacentHTML('beforeend', this.customExerciseRow());
    const rows = list.querySelectorAll('[data-custom-row]');
    const last = rows[rows.length - 1];
    if (last) last.querySelector('[name="customName"]')?.focus();
    return undefined;
  },

  removeCustomExercise(el) {
    const row = el.closest('[data-custom-row]');
    const list = row?.parentElement;
    if (row) {
      const st = this._refState.get(row.dataset.refKey);
      if (st && st.token) st.token.cancelled = true;
      this._refState.delete(row.dataset.refKey);
      row.remove();
    }
    if (list && !list.querySelector('[data-custom-row]')) {
      list.innerHTML = '<p class="custom-empty muted small" data-custom-empty>Пока нет своих упражнений — только подтягивания, приседания и бег.</p>';
    }
    return undefined;
  },

  async saveTask(form) {
    const date = form.dataset.date;
    const fd = new FormData(form);
    const rows = [...form.querySelectorAll('[data-custom-row]')];
    const customExercises = [];
    const pendingUploads = [];
    for (const row of rows) {
      const name = row.querySelector('[name="customName"]')?.value.trim() || '';
      const norm = row.querySelector('[name="customNorm"]')?.value || '';
      const unit = row.querySelector('[name="customUnit"]')?.value.trim() || 'раз';
      if (!name || !(Number(norm) > 0)) continue;
      const id = row.dataset.customId ? Number(row.dataset.customId) : undefined;
      const mode = row.querySelector('[data-custom-mode]')?.value === 'off' ? 'off' : 'ref';
      const key = row.dataset.refKey || '';
      const state = this._refState.get(key) || null;
      const copyFromId = row.dataset.copyFrom ? Number(row.dataset.copyFrom) : null;
      const index = customExercises.length;
      let refReps = null;
      if (mode === 'ref') {
        if (state && state.file) {
          if (state.status === 'analyzing') {
            toast(`Дождитесь окончания разбора видео-эталона для «${name}»`, 'info');
            return;
          }
          if (state.status !== 'done' || !state.result || state.result.status !== 'ok' || !state.result.profile) {
            toast(`ИИ не смог разобрать видео-эталон для «${name}». Загрузите другое видео или отключите ИИ-подсчёт.`, 'error');
            return;
          }
        } else if (!((id && row.dataset.refOk === '1') || (copyFromId && row.dataset.copyOk === '1'))) {
          toast(`Загрузите видео-эталон для «${name}» или отключите ИИ-подсчёт.`, 'error');
          return;
        }
        // Учитель сам указывает, сколько повторов/подходов было в видео:
        // по умолчанию подставляем число ИИ или сохранённое значение.
        const fallback = state && state.file
          ? (Number(state.result && state.result.count) || 0)
          : Number(id && row.dataset.refOk === '1' ? row.dataset.refReps : row.dataset.copyReps) || 0;
        refReps = this.readRefCount(row, fallback);
        if (refReps == null) {
          toast(`Укажите целое число повторов/подходов в видео-эталоне для «${name}» (от 0 до 9999)`, 'error');
          return;
        }
      }
      customExercises.push({
        id,
        name,
        norm,
        unit,
        aiEnabled: mode === 'ref',
        copyFromId: copyFromId || undefined,
        refReps: mode === 'ref' ? refReps : undefined,
      });
      if (mode === 'ref' && state && state.file) {
        pendingUploads.push({ index, name, file: state.file, result: state.result, refReps });
      }
    }

    const btn = form.querySelector('button[type="submit"]');
    setBusy(btn, true);
    try {
      const { task } = await API.teacherTaskSave({
        date,
        pullups: fd.get('pullups'),
        squats: fd.get('squats'),
        runM: fd.get('runM'),
        note: fd.get('note'),
        customExercises,
      });
      const savedCustom = UI.taskExercises(task).filter((ex) => !ex.builtin);
      let uploadError = null;
      for (const up of pendingUploads) {
        const saved = savedCustom[up.index] || savedCustom.find((ex) => ex.label === up.name);
        if (!saved) continue;
        try {
          if (btn) btn.innerHTML = '<span class="spinner"></span><span>Загружаем видео-эталон…</span>';
          await API.teacherTaskRefUpload(saved.id, up.file);
          const aiReps = Number(up.result.count) || 0;
          await API.teacherTaskRefProfile(saved.id, {
            // reps — число, которое указал учитель; aiReps — исходное число ИИ.
            profile: { ...up.result.profile, reps: up.refReps, aiReps },
            count: up.refReps,
            confidence: up.result.confidence,
          });
        } catch (err) {
          uploadError = err;
        }
      }
      if (uploadError) {
        toast(`Задание сохранено, но видео-эталон не загрузилось: ${uploadError.message}`, 'error');
      } else {
        toast('Задание сохранено', 'success');
        UI.celebrate({ count: 40 });
      }
      await navigate('task');
    } finally {
      setBusy(btn, false);
    }
  },

  async copyYesterday(el) {
    const form = el.closest('form');
    const date = form?.dataset.date || state.taskDate || localISODate();
    const { task } = await API.teacherTask(shiftISODate(date, -1));
    if (!task || !form) return toast('На вчера задание не найдено', 'error');
    form.querySelector('[name="pullups"]').value = task.pullups;
    form.querySelector('[name="squats"]').value = task.squats;
    form.querySelector('[name="runM"]').value = task.run_m;
    form.querySelector('[name="note"]').value = task.note || '';
    // Вчерашние свои упражнения переносятся вместе с видео-эталоном и
    // профилем ИИ (сервер скопирует файл), чтобы не загружать видео заново.
    const customRows = UI.taskExercises(task).filter((ex) => !ex.builtin).map((ex) => ({
      id: null, label: ex.label, norm: ex.norm, unit: ex.unit,
      aiEnabled: ex.aiEnabled !== false,
      hasRefVideo: Boolean(ex.hasRefVideo),
      aiProfile: ex.aiProfile || null,
      copyFromId: ex.id,
    }));
    for (const st of this._refState.values()) {
      if (st && st.token) st.token.cancelled = true;
    }
    this._refState = new Map();
    const list = form.querySelector('[data-custom-rows]');
    if (list) list.innerHTML = this.customExerciseRows(customRows);
    toast('Вчерашние нормы подставлены', 'success');
    return undefined;
  },

  // -------------------------------------------------------------------------
  // Проверка
  // -------------------------------------------------------------------------

  async review() {
    const { items } = await API.teacherReview();
    state.pendingCount = items.length;
    return `
      ${UI.pageHead({
        eyebrow: 'Кабинет учителя',
        title: 'Проверка видео',
        sub: items.length
          ? `${items.length} ${UI.plural(items.length, ['сдача ждёт', 'сдачи ждут', 'сдач ждут'])} вашей оценки`
          : 'Очередь пуста',
      })}
      ${items.length
        ? `<div class="review-list">${items.map((item) => this.reviewCard(item)).join('')}</div>`
        : UI.emptyState('Всё проверено', 'Когда ученики пришлют новые видео, они появятся здесь.', 'check')}
    `;
  },

  reviewAiBlock(item, meta) {
    const ai = item.ai;
    if (!ai || !ai.status) {
      return `<div class="review-ai review-ai--none">${icon('sparkles')} <span>ИИ-проверка не приложена — определите итог по видео и комментарию ученика.</span></div>`;
    }
    const warnings = Array.isArray(ai.warnings) && ai.warnings.length
      ? `<ul class="review-ai__warnings">${ai.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`
      : '';
    if (ai.status === 'ok') {
      const conf = ai.confidence != null ? Math.round(ai.confidence * 100) : null;
      const byReference = ai.exercise === 'reference';
      const typeLabel = byReference
        ? 'По эталону учителя'
        : (ai.exercise && typeof RepCounter !== 'undefined' && RepCounter.TYPE_LABELS[ai.exercise]
          ? RepCounter.TYPE_LABELS[ai.exercise] : null);
      const studentDiff = item.result_value != null && Number(item.result_value) !== Number(ai.count)
        ? `<span class="review-ai__diff">Ученик указал: <strong>${esc(UI.normText(item.result_value, meta.unit))}</strong></span>`
        : '';
      return `<div class="review-ai review-ai--ok">
        <div class="review-ai__head">
          ${icon('sparkles')}
          <span>ИИ насчитал${byReference ? ' по эталону учителя' : ''} <strong>${ai.count}</strong> ${UI.plural(ai.count, ['повтор', 'повтора', 'повторов'])}</span>
          ${conf != null ? `<span class="chip ${conf >= 70 ? 'chip--green' : 'chip--amber'}">уверенность ${conf}%</span>` : ''}
          ${typeLabel ? `<span class="chip chip--neutral">${esc(typeLabel)}</span>` : ''}
          ${studentDiff}
        </div>
        ${warnings}
        <p class="review-ai__hint">Подтвердите число ИИ или исправьте его в поле «Итоговый результат» — оно сохранится как итог ученика. Если зачтёте своё число, ИИ примет ответ ученика как правильный и запомнит это выполнение.</p>
      </div>`;
    }
    const rawReason = String(ai.reason || (ai.status === 'failed' ? 'не удалось распознать повторы' : 'анализ не выполнялся'))
      .replace(/[.!]+$/, '');
    const reason = rawReason
      ? (/^[A-ZА-ЯЁ]{2}/.test(rawReason) ? rawReason : rawReason.charAt(0).toLowerCase() + rawReason.slice(1))
      : rawReason;
    if (ai.status === 'failed') {
      return `<div class="review-ai review-ai--warn">
        <div class="review-ai__head">${icon('alert')} <span>ИИ не смог посчитать повторы: ${esc(reason)}${ai.confidence != null ? ` · уверенность ${Math.round(ai.confidence * 100)}%` : ''}</span></div>
        ${warnings}
        <p class="review-ai__hint">Проверьте видео и укажите итоговое число вручную.</p>
      </div>`;
    }
    return `<div class="review-ai review-ai--none">
      <div class="review-ai__head">${icon('info')} <span>ИИ не считал повторы: ${esc(reason)}</span></div>
      <p class="review-ai__hint">Укажите итоговое число вручную.</p>
    </div>`;
  },

  reviewCard(item) {
    const fallback = UI.exerciseMeta(item.exercise);
    const meta = {
      label: item.exercise_label || fallback.label,
      unit: item.exercise_unit || fallback.unit,
      icon: item.exercise_icon || fallback.icon,
    };
    const norm = item.exercise_norm != null
      ? item.exercise_norm
      : normFor({ pullups: item.pullups, squats: item.squats, run_m: item.run_m }, item.exercise);
    const prefill = item.result_value != null
      ? String(Math.round(Number(item.result_value)))
      : (item.ai && item.ai.status === 'ok' && item.ai.count != null ? String(item.ai.count) : '');
    return `<article class="card review-card" data-review-id="${item.id}">
      <div class="review-head">
        <div class="row">
          ${avatar(item.student_name)}
          <div>
            <strong>${esc(item.student_name)}</strong>${item.team_name ? `<span class="muted small"> · ${esc(item.team_name)}</span>` : ''}
            <div class="muted small">${esc(meta.label)}${norm ? ` · норма ${UI.normText(norm, meta.unit)}` : ''} · ${UI.fmtDateTime(item.created_at)}</div>
          </div>
        </div>
        ${UI.statusChip('pending')}
      </div>
      ${item.hasVideo
        ? `<div class="video-box"><video controls preload="metadata" playsinline src="/api/submissions/${item.id}/video"></video></div>`
        : `<div class="video-stub">${icon('video')} <span>Видео не приложено (демо-сдача)</span></div>`}
      ${item.referenceVideoUrl
        ? `<details class="ref-video ref-video--review"><summary>${icon('video')} <span>Видео-эталон учителя для этого упражнения</span></summary>
            <video controls preload="metadata" playsinline src="${esc(item.referenceVideoUrl)}"></video></details>`
        : ''}
      <div class="row wrap review-meta">
        <span class="meta-pill">${icon(meta.icon)} Ученик указал: <strong>${item.result_value != null ? UI.normText(item.result_value, meta.unit) : 'не указан'}</strong></span>
        ${item.student_comment ? `<span class="meta-pill meta-pill--quote">«${esc(item.student_comment)}»</span>` : ''}
      </div>
      ${this.reviewAiBlock(item, meta)}
      <div class="review-form">
        <div class="field field--score">
          <span>Оценка техники (1–10)</span>
          <input class="input" type="number" name="score" min="1" max="10" step="1" value="8" inputmode="numeric" aria-label="Оценка от 1 до 10" aria-describedby="score-error-${item.id}">
          <p class="field-error hidden" id="score-error-${item.id}" data-score-error role="alert"></p>
        </div>
        <label class="field">
          <span>Итоговый результат (${esc(meta.unit)})</span>
          <input class="input" type="number" name="resultValue" data-review-result min="0" step="1" inputmode="numeric" value="${esc(prefill)}" aria-label="Итоговый результат" aria-describedby="result-error-${item.id}">
          <p class="field-error hidden" id="result-error-${item.id}" data-result-error role="alert"></p>
        </label>
        <label class="field review-comment">
          <span>Комментарий ученику</span>
          <input class="input" name="comment" maxlength="500" placeholder="За что зачёт или что исправить">
        </label>
        <div class="row wrap review-actions">
          <button class="btn btn--green" data-action="review-submit" data-id="${item.id}" data-decision="approved">${icon('check')} Зачесть</button>
          <button class="btn btn--soft" data-action="review-submit" data-id="${item.id}" data-decision="rejected">${icon('x')} Отклонить</button>
        </div>
      </div>
    </article>`;
  },

  async submitReview(el) {
    const card = el.closest('[data-review-id]');
    const id = Number(el.dataset.id);
    const decision = el.dataset.decision;
    const score = card?.querySelector('[name="score"]')?.value ?? '';
    const resultInput = card?.querySelector('[name="resultValue"]');
    const resultRaw = String(resultInput?.value ?? '').trim();
    const comment = card?.querySelector('[name="comment"]')?.value || '';

    const error = decision === 'approved' ? UI.scoreError(score) : '';
    if (error) {
      const box = card?.querySelector('[data-score-error]');
      if (box) {
        box.textContent = error;
        box.classList.remove('hidden');
      }
      card?.querySelector('[name="score"]')?.classList.add('is-invalid');
      return toast(error, 'error');
    }

    let resultNum = null;
    if (resultRaw !== '') {
      resultNum = Number(resultRaw.replace(',', '.'));
      if (!Number.isFinite(resultNum) || resultNum < 0 || resultNum > 10000000 || Math.floor(resultNum) !== resultNum) {
        const resultError = 'Итоговый результат — целое число от 0';
        const box = card?.querySelector('[data-result-error]');
        if (box) {
          box.textContent = resultError;
          box.classList.remove('hidden');
        }
        resultInput?.classList.add('is-invalid');
        return toast(resultError, 'error');
      }
    } else if (decision === 'approved') {
      const resultError = 'Укажите итоговый результат';
      const box = card?.querySelector('[data-result-error]');
      if (box) {
        box.textContent = resultError;
        box.classList.remove('hidden');
      }
      resultInput?.classList.add('is-invalid');
      return toast(resultError, 'error');
    }

    const scoreNum = Number(score);
    setBusy(el, true);
    try {
      const payload = {
        status: decision,
        score: decision === 'approved' ? scoreNum : null,
        comment,
      };
      if (resultNum != null) payload.resultValue = resultNum;
      const res = await API.teacherReviewSubmit(id, payload);
      if (decision === 'approved') {
        const suffix = res && res.aiReviewed
          ? (res.aiCorrected ? ' · результат исправлен' : ' · результат ИИ подтверждён')
          : '';
        const learned = res && res.aiLearned ? ' · ИИ принял ответ ученика и запомнил' : '';
        UI.celebrate({ count: 70 });
        toast(`Сдача зачтена · ${scoreNum}/10${suffix}${learned}`, 'success');
      } else {
        toast('Сдача отклонена', 'info');
      }
      await navigate('review');
    } finally {
      setBusy(el, false);
    }
    return undefined;
  },

  // -------------------------------------------------------------------------
  // Магазин
  // -------------------------------------------------------------------------

  async shop() {
    const { items, purchases } = await API.teacherShop();
    const pending = purchases.filter((p) => p.status === 'pending');
    const history = purchases.filter((p) => p.status !== 'pending');
    state.shopPending = pending.length;

    return `
      ${UI.pageHead({
        eyebrow: 'Кабинет учителя',
        title: 'Магазин подарков',
        sub: 'Ученики тратят баллы на подарки, а вы выдаёте их. Всё бесплатно и по-школьному.',
        actions: `<button class="btn btn--accent" data-action="shop-add">${icon('plus')} Добавить подарок</button>`,
      })}

      ${pending.length ? `
        <section class="card card--accent">
          <div class="card-head">
            <div>
              <div class="eyebrow">Требует внимания</div>
              <h2>Заказы учеников</h2>
            </div>
            <span class="chip chip--red">${pending.length} ${UI.plural(pending.length, ['заказ', 'заказа', 'заказов'])}</span>
          </div>
          <div class="order-list">
            ${pending.map((p) => `
              <div class="order-row order-row--pending">
                <span class="order-row__emoji">${esc(p.item_emoji)}</span>
                <div class="grow">
                  <strong class="order-row__title">${esc(p.item_title)}</strong>
                  <span class="muted small block">${esc(p.student_name)}${p.team_name ? ` · ${esc(p.team_name)}` : ''} · ${UI.fmtDateTime(p.created_at)} · списано ${p.price} ${UI.plural(p.price, ['балл', 'балла', 'баллов'])}</span>
                </div>
                <div class="order-row__actions">
                  <button class="btn btn--green btn--sm" data-action="purchase-resolve" data-id="${p.id}" data-status="fulfilled">${icon('check')} Выдать</button>
                  <button class="btn btn--soft btn--sm" data-action="purchase-resolve" data-id="${p.id}" data-status="rejected">Отклонить</button>
                </div>
              </div>`).join('')}
          </div>
        </section>` : ''}

      <div class="shop-grid">
        ${items.length ? items.map((item) => this.shopItemCard(item)).join('')
          : UI.emptyState('Магазин пуст', 'Добавьте первый подарок — ученики увидят его сразу.', 'gift')}
      </div>

      ${history.length ? `
        <section class="card">
          <div class="card-head">
            <div>
              <div class="eyebrow">Архив</div>
              <h2>История заказов</h2>
            </div>
          </div>
          <div class="order-list">
            ${history.slice(0, 12).map((p) => `
              <div class="order-row">
                <span class="order-row__emoji">${esc(p.item_emoji)}</span>
                <div class="grow">
                  <strong class="order-row__title">${esc(p.item_title)}</strong>
                  <span class="muted small block">${esc(p.student_name)}${p.team_name ? ` · ${esc(p.team_name)}` : ''} · ${UI.fmtDateTime(p.created_at)}</span>
                </div>
                <div class="order-row__end">
                  <span class="order-row__price">${p.price}</span>
                  ${UI.orderChip(p.status)}
                </div>
              </div>`).join('')}
          </div>
        </section>` : ''}

      <p class="hint">${icon('info')} <span>Подарки не требуют денег: освобождение от разминки, выбор музыки, сертификат, стикеры. Меняйте цену и наличие под свою школу.</span></p>
    `;
  },

  shopItemCard(item) {
    const off = !item.isActive;
    return `<article class="gift-card gift-card--manage ${off ? 'gift-card--off' : ''}">
      <div class="gift-card__top">
        <span class="gift-card__emoji">${esc(item.emoji)}</span>
        <span class="gift-card__price">${item.price}<small>${UI.plural(item.price, ['балл', 'балла', 'баллов'])}</small></span>
      </div>
      <div class="gift-card__body">
        <h3 class="gift-card__title">${esc(item.title)}</h3>
        <p class="gift-card__desc">${esc(item.description || 'Без описания')}</p>
      </div>
      <div class="gift-card__tags">
        ${off ? '<span class="chip chip--neutral">Скрыт от учеников</span>' : '<span class="chip chip--green">В продаже</span>'}
        ${item.stock !== null ? `<span class="chip chip--amber">Осталось ${item.stock} шт.</span>` : '<span class="chip chip--neutral">Без ограничений</span>'}
        ${item.pendingCount ? `<span class="chip chip--red">${item.pendingCount} ${UI.plural(item.pendingCount, ['заказ', 'заказа', 'заказов'])}</span>` : ''}
      </div>
      <div class="gift-card__actions">
        <button class="btn btn--soft btn--sm" data-action="shop-edit" data-id="${item.id}">${icon('edit')} Изменить</button>
        <button class="btn btn--soft btn--sm" data-action="shop-toggle" data-id="${item.id}" data-active="${item.isActive ? '1' : '0'}">${icon(item.isActive ? 'minus' : 'check')} ${item.isActive ? 'Скрыть' : 'Вернуть'}</button>
        <button class="icon-btn icon-btn--danger" data-action="shop-delete" data-id="${item.id}" data-title="${esc(item.title)}" title="Удалить подарок" aria-label="Удалить подарок">${icon('trash')}</button>
      </div>
    </article>`;
  },

  openShopModal(item) {
    const editing = Boolean(item);
    const current = item || { emoji: '🎁', title: '', description: '', price: '', stock: null, isActive: true };
    UI.openModal(`
      <div class="modal-head">
        <div>
          <div class="eyebrow">${editing ? 'Редактирование' : 'Новый подарок'}</div>
          <h2>${editing ? 'Изменить подарок' : 'Добавить подарок'}</h2>
        </div>
        <button class="icon-btn" data-action="modal-close-btn" aria-label="Закрыть">${icon('x')}</button>
      </div>
      <form class="stack" data-form="shop-save" ${editing ? `data-id="${current.id}"` : ''}>
        <div class="field">
          <span>Иконка</span>
          <div class="emoji-pick">
            <input class="input input--emoji" name="emoji" maxlength="4" value="${esc(current.emoji)}" aria-label="Эмодзи подарка">
            <div class="emoji-list">
              ${GIFT_EMOJIS.map((e) => `<button type="button" class="emoji-btn ${e === current.emoji ? 'is-active' : ''}" data-action="pick-emoji" data-emoji="${e}" aria-label="Выбрать ${e}">${e}</button>`).join('')}
            </div>
          </div>
        </div>
        <label class="field">
          <span>Название</span>
          <input class="input" name="title" required minlength="2" maxlength="80" value="${esc(current.title)}" placeholder="Например, Своя музыка на тренировке">
        </label>
        <label class="field">
          <span>Описание</span>
          <textarea class="input" name="description" rows="2" maxlength="240" placeholder="Что получит ученик">${esc(current.description || '')}</textarea>
        </label>
        <div class="form-row">
          <label class="field">
            <span>Цена, баллов</span>
            <input class="input" type="number" name="price" required min="1" max="9999" value="${current.price}" placeholder="25">
          </label>
          <label class="field">
            <span>Количество, шт.</span>
            <input class="input" type="number" name="stock" min="0" max="999" value="${current.stock ?? ''}" placeholder="Без ограничений">
            <span class="field-hint">Пусто — можно покупать всегда.</span>
          </label>
        </div>
        <label class="switch">
          <input type="checkbox" name="isActive" ${current.isActive ? 'checked' : ''}>
          <span class="switch__track"><span class="switch__thumb"></span></span>
          <span class="switch__label">Показывать ученикам</span>
        </label>
        <button class="btn btn--accent btn--block" type="submit">${icon('check')} ${editing ? 'Сохранить изменения' : 'Добавить в магазин'}</button>
      </form>
    `, { wide: true });
  },

  async saveShopItem(form) {
    const fd = new FormData(form);
    const body = {
      emoji: fd.get('emoji'),
      title: fd.get('title'),
      description: fd.get('description'),
      price: fd.get('price'),
      stock: fd.get('stock'),
      isActive: form.querySelector('[name="isActive"]').checked,
    };
    const btn = form.querySelector('button[type="submit"]');
    setBusy(btn, true);
    try {
      if (form.dataset.id) await API.teacherShopUpdate(Number(form.dataset.id), body);
      else await API.teacherShopCreate(body);
      UI.closeModal();
      toast(form.dataset.id ? 'Подарок обновлён' : 'Подарок добавлен в магазин', 'success');
      await navigate('shop');
    } finally {
      setBusy(btn, false);
    }
  },

  async toggleShopItem(el) {
    const id = Number(el.dataset.id);
    const next = el.dataset.active !== '1';
    try {
      await API.teacherShopUpdate(id, { isActive: next });
      toast(next ? 'Подарок снова в продаже' : 'Подарок скрыт от учеников', 'success');
      await navigate('shop');
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async deleteShopItem(el) {
    const id = Number(el.dataset.id);
    const title = el.dataset.title || 'подарок';
    const ok = await UI.confirmDialog({
      title: `Удалить «${title}»?`,
      text: 'Подарок исчезнет из магазина. Уже оформленные заказы останутся в истории.',
      ok: 'Удалить',
      danger: true,
      emoji: '🎁',
    });
    if (!ok) return;
    try {
      await API.teacherShopDelete(id);
      toast('Подарок удалён', 'success');
      await navigate('shop');
    } catch (err) {
      toast(err.message, 'error');
    }
  },

  async resolvePurchase(el) {
    const id = Number(el.dataset.id);
    const status = el.dataset.status;
    setBusy(el, true);
    try {
      await API.teacherPurchaseResolve(id, { status });
      if (status === 'fulfilled') {
        UI.celebrate({ count: 60 });
        toast('Подарок выдан ученику', 'success');
      } else {
        toast('Заказ отклонён, баллы вернулись ученику', 'info');
      }
      await navigate('shop');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(el, false);
    }
  },

  // -------------------------------------------------------------------------
  // Обработчики
  // -------------------------------------------------------------------------

  async handleAction(action, el) {
    switch (action) {
      case 'open-student': return this.openStudent(Number(el.dataset.id));
      case 'goto-review': return navigate('review');
      case 'task-open':
        state.taskDate = el.dataset.date;
        return navigate('task');
      case 'task-today':
        state.taskDate = null;
        return navigate('task');
      case 'task-copy-yesterday': return this.copyYesterday(el);
      case 'task-add-exercise': return this.addCustomExercise(el);
      case 'task-remove-exercise': return this.removeCustomExercise(el);
      case 'task-ref-clear': return this.clearRefInput(el);
      case 'review-submit': return this.submitReview(el);
      case 'team-select': {
        state.teamId = Number(el.dataset.id) || null;
        return navigate('team');
      }
      case 'team-create': return this.openCreateTeamModal();
      case 'team-rename': {
        const team = (this._teams || []).find((t) => t.id === Number(el.dataset.id));
        this.openRenameTeamModal(team);
        return undefined;
      }
      case 'team-delete': return this.deleteTeam(el);
      case 'team-code': return this.openCodeModal(el.dataset.id);
      case 'team-code-random': return this.randomTeamCode(el);
      case 'delete-student': return this.deleteStudent(el);
      case 'shop-add': return this.openShopModal(null);
      case 'shop-edit': {
        const { items } = await API.teacherShop();
        const item = items.find((i) => i.id === Number(el.dataset.id));
        if (item) this.openShopModal(item);
        return undefined;
      }
      case 'shop-toggle': return this.toggleShopItem(el);
      case 'shop-delete': return this.deleteShopItem(el);
      case 'purchase-resolve': return this.resolvePurchase(el);
      case 'pick-emoji': {
        const form = el.closest('form');
        if (!form) return undefined;
        form.querySelector('[name="emoji"]').value = el.dataset.emoji;
        form.querySelectorAll('.emoji-btn').forEach((b) => b.classList.toggle('is-active', b === el));
        return undefined;
      }
      default: return undefined;
    }
  },

  async handleSubmit(form) {
    const kind = form.dataset.form;
    if (kind === 'task') await this.saveTask(form);
    if (kind === 'team-code') {
      const code = form.querySelector('[name="code"]').value.trim();
      const teamId = Number(form.dataset.id);
      await this.saveTeamCode(teamId, code, form.querySelector('button[type="submit"]'));
    }
    if (kind === 'team-create') await this.createTeam(form);
    if (kind === 'team-rename') await this.renameTeam(form);
    if (kind === 'shop-save') await this.saveShopItem(form);
  },
};

Teacher.views = {
  dashboard: () => Teacher.dashboard(),
  team: () => Teacher.team(),
  task: () => Teacher.task(),
  review: () => Teacher.review(),
  shop: () => Teacher.shop(),
};
