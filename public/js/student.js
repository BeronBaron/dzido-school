'use strict';

const Student = {
  views: {},
  _today: null,
  _uploadMeta: null,
  _analysis: null,
  _analysisSeq: 0,
  _aiResult: null,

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
        ${sub && sub.ai ? `<div class="exercise-ai">${UI.aiBadge(sub.ai, { reviewed: true })}</div>` : ''}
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
      key: ex.key,
      label: ex.label || 'Упражнение',
      unit: ex.unit || 'раз',
      icon: ex.icon || 'dumbbell',
      norm: ex.norm,
    };
    // Свои упражнения: ИИ работает по видео-эталону учителя или отключён.
    const isCustom = !ex.builtin;
    const aiEnabled = ex.aiEnabled !== false;
    const hasRefProfile = Boolean(
      ex.aiProfile
      && typeof RepCounter !== 'undefined'
      && typeof RepCounter.isValidReferenceProfile === 'function'
      && RepCounter.isValidReferenceProfile(ex.aiProfile),
    );
    let aiMode = 'builtin';
    let exerciseType = typeof RepCounter !== 'undefined' ? RepCounter.detectExerciseType(meta) : null;
    if (isCustom) {
      if (!aiEnabled) {
        aiMode = 'off';
        exerciseType = null;
      } else if (!hasRefProfile) {
        aiMode = 'unready';
        exerciseType = null;
      } else {
        aiMode = 'reference';
        exerciseType = 'reference';
      }
    }
    this._aiResult = null;
    this._uploadMeta = {
      ...meta,
      isCustom,
      aiMode,
      aiProfile: aiMode === 'reference' ? ex.aiProfile : null,
      refVideoUrl: ex.refVideoUrl || null,
      exerciseType,
    };
    const aiNote = aiMode === 'off'
      ? `<p class="field-hint field-hint--ai">${icon('info')} <span>ИИ-подсчёт для этого упражнения отключён учителем — введите результат вручную.</span></p>`
      : aiMode === 'unready'
        ? `<p class="field-hint field-hint--ai">${icon('info')} <span>Учитель ещё не настроил ИИ для этого упражнения — введите результат вручную.</span></p>`
        : aiMode === 'reference'
          ? `<p class="field-hint field-hint--ai">${icon('sparkles')} <span>ИИ сверит ваше видео с эталоном учителя и посчитает повторы. Если учитель зачтёт ваше число, ИИ запомнит это выполнение и будет считать по нему.</span></p>`
          : '';
    const refVideoBlock = this._uploadMeta.refVideoUrl
      ? `<details class="ref-video">
          <summary>${icon('video')} <span>Видео-эталон от учителя — как выполнять</span></summary>
          <video controls preload="metadata" playsinline src="${esc(this._uploadMeta.refVideoUrl)}"></video>
        </details>`
      : '';
    UI.openModal(`
      <div class="modal-head">
        <div>
          <div class="eyebrow">Сдача видео</div>
          <h2>${esc(meta.label)}</h2>
        </div>
        <button class="icon-btn" data-action="modal-close-btn" aria-label="Закрыть">${icon('x')}</button>
      </div>
      <div class="norm-banner">${icon(meta.icon)} <span>Норма учителя: <strong>${UI.normText(meta.norm, meta.unit)}</strong></span></div>
      ${refVideoBlock}
      ${aiNote}
      <form class="stack" data-form="upload" data-exercise="${esc(exercise)}">
        <input type="hidden" name="aiStatus" data-ai-field="aiStatus" value="">
        <input type="hidden" name="aiExercise" data-ai-field="aiExercise" value="">
        <input type="hidden" name="aiCount" data-ai-field="aiCount" value="">
        <input type="hidden" name="aiConfidence" data-ai-field="aiConfidence" value="">
        <input type="hidden" name="aiReason" data-ai-field="aiReason" value="">
        <input type="hidden" name="aiWarnings" data-ai-field="aiWarnings" value="">
        <input type="hidden" name="aiModel" data-ai-field="aiModel" value="">
        <input type="hidden" name="aiDurationMs" data-ai-field="aiDurationMs" value="">
        <input type="hidden" name="aiSeries" data-ai-field="aiSeries" value="">
        <label class="upload-drop">
          <span class="upload-drop__icon">${icon('upload')}</span>
          <strong>Выбрать видео</strong>
          <span class="muted small">MP4, MOV, WebM · до 300 МБ</span>
          <input type="file" name="video" accept="video/*" required>
        </label>
        <div id="upload-preview" class="upload-preview hidden"></div>
        <div id="ai-result" class="ai-result hidden" aria-live="polite"></div>
        <label class="field">
          <span>Ваш результат (${esc(meta.unit)})</span>
          <input class="input" type="number" name="resultValue" min="0" step="1" inputmode="numeric" placeholder="Например, ${fmtNum(meta.norm)}">
        </label>
        <label class="field">
          <span>Комментарий учителю (необязательно)</span>
          <textarea class="input" name="comment" rows="2" maxlength="500" placeholder="Самочувствие, условия, нюансы..."></textarea>
        </label>
        <button class="btn btn--accent btn--block" type="submit" data-upload-submit>${icon('upload')} Отправить на проверку</button>
      </form>
    `);
    return undefined;
  },

  previewVideo(input) {
    const file = input.files && input.files[0];
    const box = document.getElementById('upload-preview');
    if (!file || !box) return;
    this.cancelAnalysis({ silent: true });
    this._aiResult = null;
    const form = input.closest('form');
    if (form) {
      form.querySelectorAll('[data-ai-field]').forEach((el) => { el.value = ''; });
      const resultInput = form.querySelector('[name="resultValue"]');
      if (resultInput) {
        resultInput.value = '';
        delete resultInput.dataset.aiFilled;
        resultInput.classList.remove('is-ai-filled');
      }
    }
    const resultBox = document.getElementById('ai-result');
    if (resultBox) {
      resultBox.className = 'ai-result hidden';
      resultBox.innerHTML = '';
    }
    const submit = form ? form.querySelector('[data-upload-submit]') : null;
    if (submit) {
      submit.disabled = false;
      submit.innerHTML = `${icon('upload')} Отправить на проверку`;
    }

    const meta = this._uploadMeta || {};
    const type = meta.exerciseType || null;
    const aiActive = this.uploadAiActive();
    UI.setUploadPreviewUrl(URL.createObjectURL(file));
    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="pose-stage" id="pose-stage" data-state="${aiActive ? 'analyzing' : 'idle'}">
        <video class="upload-preview__video" id="upload-video" src="${UI.getUploadPreviewUrl()}" controls playsinline muted preload="auto"></video>
        <canvas class="pose-canvas" id="pose-canvas" aria-hidden="true"></canvas>
        <div class="pose-badge hidden" id="pose-badge">
          <span class="pose-badge__label">${esc(type && typeof RepCounter !== 'undefined' && RepCounter.TYPE_LABELS[type] ? RepCounter.TYPE_LABELS[type] : meta.label || 'Упражнение')}</span>
          <strong class="pose-badge__count" id="pose-count">× 0</strong>
        </div>
        <div class="pose-progress hidden" id="pose-progress"><span id="pose-progress-bar"></span></div>
      </div>
      <div class="upload-preview__meta">
        ${icon('video')}
        <span class="grow"><strong>${esc(file.name)}</strong><span class="muted small block">${(file.size / 1024 / 1024).toFixed(1)} МБ</span></span>
      </div>
      <div class="pose-controls">
        <div class="pose-status" id="pose-status" role="status" aria-live="polite"></div>
        <button type="button" class="btn btn--soft btn--sm hidden" data-action="ai-cancel" id="pose-cancel">${icon('x')} Отменить анализ</button>
      </div>`;

    const video = box.querySelector('#upload-video');
    const canvas = box.querySelector('#pose-canvas');
    if (video) {
      video.addEventListener('play', () => {
        const stage = box.querySelector('#pose-stage');
        if (stage && stage.dataset.state === 'done') stage.classList.add('pose-stage--replay');
      });
    }
    this.startAnalysis({ video, canvas });
  },

  uploadAiActive() {
    const meta = this._uploadMeta || {};
    if (meta.aiMode === 'off' || meta.aiMode === 'unready') return false;
    return Boolean(meta.exerciseType) && typeof PoseEngine !== 'undefined' && typeof RepCounter !== 'undefined';
  },

  async startAnalysis({ video, canvas }) {
    const meta = this._uploadMeta || {};
    const form = document.querySelector('form[data-form="upload"]');
    const type = meta.exerciseType || null;
    if (!form || !video || !canvas) return;
    if (meta.aiMode === 'off' || meta.aiMode === 'unready') {
      this.applyAiResult({
        status: 'skipped',
        exercise: null,
        exerciseLabel: meta.label || null,
        count: null,
        confidence: null,
        reason: meta.aiMode === 'off'
          ? 'ИИ-подсчёт отключён учителем — введите результат вручную'
          : 'Учитель ещё не загрузил видео-эталон — введите результат вручную',
        warnings: [],
        model: 'pose_landmarker_lite',
        durationMs: 0,
      });
      return;
    }
    if (!type || typeof PoseEngine === 'undefined' || typeof RepCounter === 'undefined') {
      this.applyAiResult({
        status: 'skipped',
        exercise: meta.aiMode === 'reference' ? 'reference' : (type || null),
        exerciseLabel: meta.label || null,
        count: null,
        confidence: null,
        reason: type ? 'ИИ-анализ недоступен в этом браузере' : 'Для этого упражнения ИИ-подсчёт не предусмотрен',
        warnings: [],
        model: 'pose_landmarker_lite',
        durationMs: 0,
      });
      return;
    }

    const token = { cancelled: false };
    const runId = (this._analysisSeq += 1);
    this._analysis = { token, runId };

    const submit = form.querySelector('[data-upload-submit]');
    const stage = document.getElementById('pose-stage');
    const badge = document.getElementById('pose-badge');
    const countEl = document.getElementById('pose-count');
    const progress = document.getElementById('pose-progress');
    const bar = document.getElementById('pose-progress-bar');
    const statusEl = document.getElementById('pose-status');
    const cancel = document.getElementById('pose-cancel');

    if (submit) {
      submit.disabled = true;
      submit.innerHTML = `<span class="spinner spinner--sm"></span> ИИ анализирует видео…`;
    }
    if (stage) {
      stage.dataset.state = 'analyzing';
      stage.classList.remove('pose-stage--replay');
    }
    if (badge) badge.classList.remove('hidden');
    if (countEl) countEl.textContent = '× 0';
    if (progress) progress.classList.remove('hidden');
    if (bar) bar.style.width = '0%';
    if (cancel) cancel.classList.remove('hidden');
    if (statusEl) statusEl.innerHTML = `<span class="spinner spinner--sm"></span> <span>Готовим ИИ-анализ…</span>`;

    const isCurrent = () => Boolean(this._analysis && this._analysis.token === token);
    try {
      const result = await PoseEngine.analyzeVideo({
        video,
        canvas,
        exerciseType: type,
        exerciseLabel: meta.label,
        referenceProfile: meta.aiMode === 'reference' ? meta.aiProfile : null,
        token,
        onStage: (stageName) => {
          if (!isCurrent() || !statusEl) return;
          if (stageName === 'loading') {
            statusEl.innerHTML = `<span class="spinner spinner--sm"></span> <span>Загружаем ИИ-модель…</span>`;
          } else if (stageName === 'running') {
            statusEl.innerHTML = `<span class="spinner spinner--sm"></span> <span>Анализируем видео… 0%</span>`;
          }
        },
        onProgress: ({ progress: p }) => {
          if (!isCurrent()) return;
          const pct = Math.max(0, Math.min(100, Math.round(p * 100)));
          if (bar) bar.style.width = `${pct}%`;
          if (statusEl && stage && stage.dataset.state === 'analyzing') {
            statusEl.innerHTML = `<span class="spinner spinner--sm"></span> <span>Анализируем видео… ${pct}%</span>`;
          }
        },
        onCount: (count) => {
          if (!isCurrent() || !countEl) return;
          countEl.textContent = `× ${count}`;
          countEl.classList.remove('is-bump');
          void countEl.offsetWidth;
          countEl.classList.add('is-bump');
        },
      });
      if (!isCurrent()) return;
      this._analysis = null;
      this.applyAiResult(result);
    } catch (err) {
      if (!isCurrent()) return;
      this._analysis = null;
      this.applyAiResult({
        status: 'failed',
        exercise: type,
        exerciseLabel: meta.label,
        count: 0,
        confidence: null,
        reason: 'Сбой ИИ-анализа',
        warnings: ['Не получилось обработать видео. Введите результат вручную.'],
        model: 'pose_landmarker_lite',
        durationMs: 0,
      });
    }
  },

  cancelAnalysis(opts = {}) {
    const current = this._analysis;
    if (!current) return;
    current.token.cancelled = true;
    this._analysis = null;
    if (opts.silent) return;
    const meta = this._uploadMeta || {};
    this.applyAiResult({
      status: 'skipped',
      exercise: meta.exerciseType || null,
      exerciseLabel: meta.label || null,
      count: null,
      confidence: null,
      reason: 'Анализ отменён — введите результат вручную',
      warnings: [],
      model: 'pose_landmarker_lite',
      durationMs: 0,
    });
  },

  applyAiResult(result, opts = {}) {
    this._aiResult = result;
    const form = document.querySelector('form[data-form="upload"]');
    const meta = this._uploadMeta || {};
    if (!form) return;

    const setField = (name, value) => {
      const el = form.querySelector(`[data-ai-field="${name}"]`);
      if (el) el.value = value == null ? '' : String(value);
    };
    setField('aiStatus', result.status);
    setField('aiExercise', result.exercise || '');
    setField('aiCount', result.count == null ? '' : result.count);
    setField('aiConfidence', result.confidence == null ? '' : result.confidence);
    setField('aiReason', result.reason || '');
    setField('aiWarnings', JSON.stringify(result.warnings || []));
    setField('aiModel', result.model || '');
    setField('aiDurationMs', result.durationMs || 0);
    setField('aiSeries', result.status === 'ok' && result.series ? JSON.stringify(result.series) : '');

    const submit = form.querySelector('[data-upload-submit]');
    if (submit) {
      submit.disabled = false;
      submit.innerHTML = `${icon('upload')} Отправить на проверку`;
    }
    const cancel = document.getElementById('pose-cancel');
    if (cancel) cancel.classList.add('hidden');
    const progress = document.getElementById('pose-progress');
    if (progress) progress.classList.add('hidden');
    const statusEl = document.getElementById('pose-status');
    if (statusEl) statusEl.innerHTML = '';

    const stage = document.getElementById('pose-stage');
    const badge = document.getElementById('pose-badge');
    const countEl = document.getElementById('pose-count');
    const resultBox = document.getElementById('ai-result');
    const input = form.querySelector('[name="resultValue"]');
    const warnings = Array.isArray(result.warnings) ? result.warnings : [];
    const warningsHtml = warnings.length
      ? `<ul class="ai-result__warnings">${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`
      : '';

    if (result.status === 'ok') {
      if (stage) stage.dataset.state = 'done';
      if (badge) badge.classList.remove('hidden');
      if (countEl) countEl.textContent = `× ${result.count}`;
      if (input && (!input.value.trim() || input.dataset.aiFilled === '1')) {
        input.value = String(result.count);
        input.dataset.aiFilled = '1';
        input.classList.add('is-ai-filled');
      }
      const conf = result.confidence != null
        ? ` · уверенность ${Math.round(result.confidence * 100)}%`
        : '';
      const byReference = result.exercise === 'reference';
      if (resultBox) {
        resultBox.className = 'ai-result ai-result--ok';
        resultBox.innerHTML = `
          <div class="ai-result__head">${icon('sparkles')} <span>ИИ насчитал${byReference ? ' по эталону учителя' : ''} <strong>${result.count}</strong> ${UI.plural(result.count, ['повтор', 'повтора', 'повторов'])}${conf}</span></div>
          ${warningsHtml}
          <p class="ai-result__hint">Число подставлено в поле результата — проверь и исправь, если ИИ ошибся. Учитель всё равно проверит видео.</p>`;
      }
    } else {
      const skipped = result.status === 'skipped';
      if (stage) stage.dataset.state = skipped ? 'idle' : 'failed';
      if (badge) {
        if (skipped) {
          badge.classList.add('hidden');
        } else {
          badge.classList.remove('hidden');
          if (countEl) countEl.textContent = '× 0';
        }
      }
      const rawReason = String(result.reason || (skipped ? 'анализ не выполнялся' : 'не удалось распознать повторы'))
        .replace(/[.!]+$/, '');
      const reason = rawReason
        ? (/^[A-ZА-ЯЁ]{2}/.test(rawReason) ? rawReason : rawReason.charAt(0).toLowerCase() + rawReason.slice(1))
        : rawReason;
      const manualHint = /вручную/i.test(reason) ? '' : ' Введите результат вручную.';
      if (resultBox) {
        resultBox.className = `ai-result ${skipped ? 'ai-result--neutral' : 'ai-result--warn'}`;
        resultBox.innerHTML = `
          <div class="ai-result__head">${icon(skipped ? 'info' : 'alert')} <span>${skipped ? 'ИИ-проверка не выполнена' : 'ИИ не смог посчитать повторы'}: ${esc(reason)}.${manualHint}</span></div>
          ${warningsHtml}`;
      }
    }
  },

  async submitUpload(form) {
    if (this._analysis) {
      toast('Дождитесь окончания ИИ-анализа или отмените его', 'info');
      return;
    }
    const fd = new FormData(form);
    fd.set('exercise', form.dataset.exercise);
    const btn = form.querySelector('button[type="submit"]');
    setBusy(btn, true, 'Загружаем видео…');
    try {
      await API.studentSubmit(fd);
      this._aiResult = null;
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
      : normFor({ pullups: item.pullups, squats: item.squats, run_m: item.run_m }, item.exercise);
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
        ${item.ai ? `<div class="exercise-ai">${UI.aiBadge(item.ai, { reviewed: true })}</div>` : ''}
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
    if (action === 'ai-cancel') return this.cancelAnalysis();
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
