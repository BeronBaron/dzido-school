'use strict';

// ---------------------------------------------------------------------------
// Браузерный ИИ-анализ видео: MediaPipe Pose Landmarker (локальные вендорные
// файлы, без внешних API) + подсчёт повторов из RepCounter.
// Тяжёлые модули грузятся лениво и только при первом анализе.
// ---------------------------------------------------------------------------

(function attachPoseEngine(root) {
  const VISION_URL = '/vendor/mediapipe/vision_bundle.mjs';
  const WASM_URL = '/vendor/mediapipe/wasm';
  const MODEL_URL = '/models/pose_landmarker_lite.task';
  const MODEL_NAME = 'pose_landmarker_lite';

  const MAX_ANALYSIS_SECONDS = 60;
  const SAMPLE_INTERVAL_MS = 62;
  // Верхний предел числа сэмплов на один проход: длинные видео (до 60 с)
  // анализируются более крупным шагом, чтобы ожидание оставалось терпимым.
  const MAX_SAMPLES = 320;
  // Кадр для нейросети уменьшается до этой стороны (4K-видео не грузим в
  // модель целиком — это в разы быстрее и не хуже по точности).
  const DETECT_MAX_SIDE = 576;
  // Разрешение видимого оверлея со скелетом (CSS всё равно масштабирует).
  const OVERLAY_MAX_SIDE = 720;
  const ENHANCE_FILTER = 'brightness(1.35) contrast(1.08) saturate(0.9)';
  const RETRY_FILTER = 'brightness(1.2) contrast(1.05)';
  // Если на полном кадре поза ловится плохо (тёмное видео, человек мелкий,
  // обрезан кадром), делаем второй проход по области с человеком и с более
  // чувствительным детектором.
  const RETRY_POSE_COVERAGE = 0.55;
  const RETRY_COVERAGE = 0.4;
  const DARK_LUMA = 92;

  function clamp01(value) {
    return Math.max(0, Math.min(1, value));
  }

  // Средняя яркость нескольких кадров видео (0–255) через маленький canvas.
  // Нужна, чтобы включать осветление только на тёмных видео.
  async function estimateLuma(video, limitMs, token) {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const fractions = [0.12, 0.35, 0.6, 0.85];
    let sum = 0;
    let count = 0;
    for (const fraction of fractions) {
      if (token && token.cancelled) break;
      const mediaMs = Math.round(limitMs * fraction);
      if (mediaMs <= 0) continue;
      await seekTo(video, mediaMs / 1000);
      if (token && token.cancelled) break;
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let frameSum = 0;
        let frameN = 0;
        for (let i = 0; i < data.length; i += 4) {
          frameSum += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
          frameN += 1;
        }
        if (frameN > 0) {
          sum += frameSum / frameN;
          count += 1;
        }
      } catch (err) {
        // Если кадр не удалось прочитать (CORS/защита), просто не осветляем.
        return null;
      }
    }
    return count > 0 ? sum / count : null;
  }

  // Область кадра, где чаще всего виден человек (по разметке первого прохода):
  // квантили, а не абсолютные min/max, чтобы случайные выбросы не растянули рамку.
  function computePoseBox(samples) {
    if (!samples || samples.length < 3) return null;
    const quantile = (list, q) => {
      const sorted = list.slice().sort((a, b) => a - b);
      const index = Math.max(0, Math.min(sorted.length - 1, Math.round((sorted.length - 1) * q)));
      return sorted[index];
    };
    const lefts = samples.map((s) => s.minX);
    const rights = samples.map((s) => s.maxX);
    const tops = samples.map((s) => s.minY);
    const bottoms = samples.map((s) => s.maxY);
    const x0 = clamp01(quantile(lefts, 0.15));
    const x1 = clamp01(quantile(rights, 0.85));
    const y0 = clamp01(quantile(tops, 0.15));
    const y1 = clamp01(quantile(bottoms, 0.85));
    if (!(x1 - x0 > 0.04) || !(y1 - y0 > 0.08)) return null;
    const padX = (x1 - x0) * 0.12;
    const padY = (y1 - y0) * 0.08;
    const x = clamp01(x0 - padX);
    const y = clamp01(y0 - padY);
    const w = clamp01(x1 + padX) - x;
    const h = clamp01(y1 + padY) - y;
    if (w < 0.2 || h < 0.25) return null;
    return {
      x: Math.round(x * 1000) / 1000,
      y: Math.round(y * 1000) / 1000,
      w: Math.round(w * 1000) / 1000,
      h: Math.round(h * 1000) / 1000,
    };
  }

  function mapNormalized(list, crop) {
    if (!Array.isArray(list) || !crop) return list;
    return list.map((p) => (p ? { ...p, x: crop.x + p.x * crop.w, y: crop.y + p.y * crop.h } : p));
  }

  function emptyResult(status, extra = {}) {
    return {
      status,
      exercise: null,
      exerciseLabel: null,
      count: null,
      confidence: null,
      reason: null,
      warnings: [],
      model: MODEL_NAME,
      delegate: null,
      durationMs: 0,
      analysisMs: 0,
      truncated: false,
      coverage: 0,
      frames: 0,
      ...extra,
    };
  }

  function seekTo(video, time) {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        video.removeEventListener('seeked', finish);
        resolve();
      };
      if (time === 0 && Math.abs(video.currentTime) < 0.001) {
        finish();
        return;
      }
      video.addEventListener('seeked', finish);
      try { video.currentTime = time; } catch (err) { finish(); }
      setTimeout(finish, 1200);
    });
  }

  function whenVideoReady(video) {
    if (video.readyState >= 2) return Promise.resolve(true);
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        video.removeEventListener('loadeddata', onReady);
        video.removeEventListener('canplay', onReady);
        resolve(ok);
      };
      const onReady = () => finish(true);
      video.addEventListener('loadeddata', onReady);
      video.addEventListener('canplay', onReady);
      try { video.load(); } catch (err) { /* ignore */ }
      setTimeout(() => finish(video.readyState >= 2), 5000);
    });
  }

  function drawPose(ctx, lib, landmarks, canvas) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!landmarks || !lib) return;
    try {
      const drawing = new lib.DrawingUtils(ctx);
      drawing.drawConnectors(landmarks, lib.POSE_CONNECTIONS, {
        color: '#cfe0a8',
        lineWidth: Math.max(2, Math.round(canvas.width / 220)),
      });
      drawing.drawLandmarks(landmarks, {
        color: '#fafaeb',
        fillColor: '#9d1b1d',
        lineWidth: 1,
        radius: Math.max(2, Math.round(canvas.width / 300)),
      });
    } catch (err) {
      // Отрисовка скелета — визуальная подсказка, ошибки рисования не важны.
    }
  }

  const PoseEngine = {
    MODEL_NAME,
    MAX_ANALYSIS_SECONDS,
    _libPromise: null,
    _cache: { gpu: null, cpu: null, gpuS: null, cpuS: null },
    // MediaPipe VIDEO-режим требует строго возрастающие метки времени на
    // одном экземпляре landmarker. Помним последнюю метку каждого экземпляра
    // (WeakMap: старые сборщик мусора освободит), чтобы повторный анализ
    // нового видео в той же сессии не падал с timestamp mismatch.
    _lastTs: new WeakMap(),
    // Анализы выполняются строго по очереди: MediaPipe VIDEO-режим нельзя
    // вызывать на одном landmarker из двух проходов одновременно (например,
    // если ученик быстро выбрал другое видео, а старый анализ ещё завершает
    // текущий seek). Отменённый проход выходит максимум за один seek.
    _chain: null,

    _dropCached(key) {
      const promise = this._cache[key];
      this._cache[key] = null;
      if (promise && typeof promise.then === 'function') {
        promise.then((info) => {
          try {
            if (info && info.landmarker && typeof info.landmarker.close === 'function') {
              info.landmarker.close();
            }
          } catch (err) { /* ignore */ }
        }).catch(() => {});
      }
    },

    loadLib() {
      if (!this._libPromise) {
        const promise = import(VISION_URL).catch((err) => {
          if (this._libPromise === promise) this._libPromise = null;
          throw err;
        });
        this._libPromise = promise;
      }
      return this._libPromise;
    },

    getLandmarker(forceCpu = false, sensitive = false) {
      const key = (forceCpu ? 'cpu' : 'gpu') + (sensitive ? 'S' : '');
      if (this._cache[key]) return this._cache[key];
      const promise = (async () => {
        const lib = await this.loadLib();
        const fileset = await lib.FilesetResolver.forVisionTasks(WASM_URL);
        // 0.3 — компромисс: на тёмном видео и при съёмке со спины порог 0.5
        // теряет человека на половине кадров; 0.3 держит позу стабильно и
        // не даёт заметных ложных срабатываний на чистом видео.
        const threshold = sensitive ? 0.25 : 0.3;
        const build = (delegate) => lib.PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: threshold,
          minPosePresenceConfidence: threshold,
          minTrackingConfidence: threshold,
        });
        if (!forceCpu) {
          try {
            return { lib, landmarker: await build('GPU'), delegate: 'GPU' };
          } catch (err) {
            // На устройствах без WebGL/GPU-делегата переходим на CPU.
          }
        }
        return { lib, landmarker: await build('CPU'), delegate: 'CPU' };
      })();
      this._cache[key] = promise;
      promise.catch(() => {
        if (this._cache[key] === promise) this._cache[key] = null;
      });
      return promise;
    },

    analyzeVideo(options = {}) {
      const previous = this._chain || Promise.resolve();
      const run = previous.catch(() => {}).then(() => this._analyzeVideo(options));
      this._chain = run.catch(() => {});
      return run;
    },

    async _analyzeVideo(options = {}) {
      const {
        video,
        canvas,
        exerciseType,
        exerciseLabel,
        token,
        maxSeconds = MAX_ANALYSIS_SECONDS,
        reference = false,
        referenceProfile = null,
        onStage,
        onProgress,
        onCount,
      } = options;

      const RC = root.RepCounter;
      const useReferenceProfile = !reference && referenceProfile != null;
      const exType = reference ? null : (useReferenceProfile ? 'reference' : exerciseType);
      const baseLabel = reference
        ? (exerciseLabel || 'Видео-эталон')
        : (useReferenceProfile
          ? (exerciseLabel || 'По видео-эталону')
          : ((RC && RC.TYPE_LABELS[exerciseType]) || exerciseLabel || null));
      const cancelReason = reference ? 'Разбор эталона отменён' : 'Анализ отменён учеником';

      if (reference) {
        if (!RC || typeof RC.ReferenceProfileBuilder !== 'function') {
          return emptyResult('skipped', {
            exerciseLabel: baseLabel,
            reason: 'ИИ-разбор видео-эталона недоступен в этом браузере',
          });
        }
      } else if (useReferenceProfile) {
        if (!RC || typeof RC.ReferenceRepCounter !== 'function'
          || typeof RC.isValidReferenceProfile !== 'function'
          || !RC.isValidReferenceProfile(referenceProfile)) {
          return emptyResult('skipped', {
            exercise: 'reference',
            exerciseLabel: baseLabel,
            reason: 'Видео-эталон учителя не распознан — введите результат вручную',
          });
        }
      } else if (!RC || !RC.TYPE_LABELS[exerciseType]) {
        return emptyResult('skipped', {
          exerciseLabel: exerciseLabel || null,
          reason: 'Для этого упражнения ИИ-подсчёт не предусмотрен',
        });
      }
      if (!video || !canvas) {
        return emptyResult('failed', {
          exercise: exType,
          exerciseLabel: baseLabel,
          reason: 'Не удалось подготовить видео к анализу',
        });
      }

      if (onStage) onStage('loading');
      let info;
      try {
        info = await this.getLandmarker(false);
      } catch (err) {
        return emptyResult('failed', {
          exercise: exType,
          exerciseLabel: baseLabel,
          reason: reference ? 'Не удалось запустить ИИ-разбор эталона' : 'Не удалось запустить ИИ-анализ',
          warnings: [reference
            ? 'ИИ-модель не загрузилась. Попробуйте ещё раз или отключите ИИ-подсчёт.'
            : 'ИИ-модель не загрузилась. Введите результат вручную.'],
        });
      }
      if (token && token.cancelled) {
        return emptyResult('skipped', {
          exercise: exType,
          exerciseLabel: baseLabel,
          reason: cancelReason,
        });
      }

      const rangeProgress = (from, to) => (onProgress
        ? (p) => onProgress({ ...p, progress: from + p.progress * (to - from) })
        : undefined);
      const runOnce = (engineInfo, pass, progressFn) => this._run({
        video, canvas, exerciseType, exerciseLabel, token, maxSeconds, onStage, onCount,
        reference, referenceProfile,
        onProgress: progressFn,
        lib: engineInfo.lib,
        landmarker: engineInfo.landmarker,
        delegate: engineInfo.delegate,
        pass,
      });

      let result = null;
      try {
        result = await runOnce(info, { mode: 'full' }, rangeProgress(0, 0.5));
      } catch (err) {
        if (err && err.code === 'video') {
          return emptyResult('failed', {
            exercise: exType,
            exerciseLabel: baseLabel,
            reason: 'Не удалось прочитать видео',
            warnings: ['Формат видео не поддерживается браузером или файл повреждён.'],
          });
        }
        // Если GPU-делегат упал уже во время анализа, пробуем один раз на CPU.
        if (info.delegate === 'GPU' && !(token && token.cancelled)) {
          this._dropCached('gpu');
          try {
            if (onStage) onStage('loading');
            info = await this.getLandmarker(true);
            if (token && token.cancelled) {
              return emptyResult('skipped', {
                exercise: exType,
                exerciseLabel: baseLabel,
                reason: cancelReason,
              });
            }
            result = await runOnce(info, { mode: 'full' }, rangeProgress(0, 0.5));
          } catch (err2) {
            this._dropCached('cpu');
            result = null;
          }
        } else {
          this._dropCached(info.delegate === 'CPU' ? 'cpu' : 'gpu');
          result = null;
        }
        if (!result) {
          return emptyResult('failed', {
            exercise: exType,
            exerciseLabel: baseLabel,
            reason: 'Сбой ИИ-анализа',
            warnings: [reference
              ? 'Не получилось разобрать видео-эталон. Загрузите другое видео или отключите ИИ-подсчёт.'
              : 'Не получилось обработать видео. Введите результат вручную.'],
          });
        }
      }

      if (result.status === 'skipped' || (token && token.cancelled)) return result;

      // Если на полном кадре поза ловится плохо (тёмное видео, человек мелкий
      // или обрезан краем кадра), делаем второй проход по области с человеком
      // и с более чувствительным детектором; берём тот результат, где
      // распознано больше пригодных кадров.
      const poseCov = result.poseCoverage == null ? 1 : result.poseCoverage;
      const cov = result.coverage == null ? 0 : result.coverage;
      const needRetry = result.status !== 'ok' || poseCov < RETRY_POSE_COVERAGE || cov < RETRY_COVERAGE;
      if (!needRetry) {
        if (onProgress) onProgress({ progress: 1, currentTime: 0, duration: video.duration || 0 });
        return result;
      }

      let retry = null;
      try {
        const sensitiveInfo = await this.getLandmarker(info.delegate === 'CPU', true);
        if (token && token.cancelled) {
          return emptyResult('skipped', {
            exercise: exType,
            exerciseLabel: baseLabel,
            reason: cancelReason,
          });
        }
        // Если первый проход нашёл, где стоит человек, вырезаем именно его
        // (с запасом), иначе — стандартный увеличенный фрагмент.
        const box = result.bbox;
        const area = box ? box.w * box.h : 1;
        const portrait = (video.videoHeight || 0) >= (video.videoWidth || 0);
        const fallback = portrait
          ? { x: 0, y: 0.18, w: 1, h: 0.82 }
          : { x: 0.08, y: 0.04, w: 0.84, h: 0.92 };
        const crop = box && area < 0.72 ? box : fallback;
        if (onStage) onStage('loading');
        retry = await runOnce(sensitiveInfo, { mode: 'crop', crop, enhance: true }, rangeProgress(0.5, 1));
      } catch (err) {
        // Второй проход необязателен: если не получился, остаётся первый результат.
        retry = null;
      }
      if (!retry) return result;
      if (retry.status === 'skipped' || (token && token.cancelled)) return retry;

      const validA = result.validFrames || 0;
      const validB = retry.validFrames || 0;
      const retryBetter = retry.status === 'ok' && (result.status !== 'ok' || validB > validA * 1.15);
      if (onProgress) onProgress({ progress: 1, currentTime: 0, duration: video.duration || 0 });
      return retryBetter ? retry : result;
    },

    async _run(options) {
      const {
        video, canvas, exerciseType, exerciseLabel, token, lib, landmarker, delegate,
        maxSeconds, onStage, onProgress, onCount, pass, reference = false, referenceProfile = null,
      } = options;
      const RC = root.RepCounter;
      const exType = reference ? null : (referenceProfile ? 'reference' : exerciseType);
      const label = reference
        ? (exerciseLabel || 'Видео-эталон')
        : (referenceProfile
          ? (exerciseLabel || 'По видео-эталону')
          : (RC.TYPE_LABELS[exerciseType] || exerciseLabel || 'Упражнение'));
      const mode = pass && pass.mode === 'crop' ? 'crop' : 'full';
      const crop = mode === 'crop' && pass.crop
        ? {
          x: clamp01(pass.crop.x),
          y: clamp01(pass.crop.y),
          w: clamp01(pass.crop.w),
          h: clamp01(pass.crop.h),
        }
        : null;
      if (crop && (crop.w < 0.05 || crop.h < 0.05)) {
        crop.x = 0; crop.y = 0; crop.w = 1; crop.h = 1;
      }

      const ready = await whenVideoReady(video);
      if (!ready) {
        const error = new Error('Video is not ready');
        error.code = 'video';
        throw error;
      }
      const videoDuration = Number.isFinite(video.duration) ? video.duration : 0;
      const sourceDuration = videoDuration > 0 ? videoDuration : maxSeconds;
      const limit = Math.min(sourceDuration, maxSeconds);
      const limitMs = Math.max(1, Math.round(limit * 1000));
      const durationMs = limitMs;
      const truncated = videoDuration > maxSeconds + 0.05;
      const sampleMs = Math.max(SAMPLE_INTERVAL_MS, Math.ceil(limitMs / MAX_SAMPLES));

      const prev = {
        muted: video.muted,
        playbackRate: video.playbackRate,
        loop: video.loop,
      };

      const sourceW = Math.max(1, Math.round(video.videoWidth || 640));
      const sourceH = Math.max(1, Math.round(video.videoHeight || 360));
      const aspect = sourceW / sourceH;

      // Оверлей: рисуем скелет в уменьшенном разрешении (CSS растянет обратно),
      // чтобы 4K-кадр не занимал десятки мегабайт canvas-памяти.
      const overlayScale = Math.min(1, OVERLAY_MAX_SIDE / Math.max(sourceW, sourceH));
      const overlayW = Math.max(1, Math.round(sourceW * overlayScale));
      const overlayH = Math.max(1, Math.round(sourceH * overlayScale));
      if (canvas.width !== overlayW || canvas.height !== overlayH) {
        canvas.width = overlayW;
        canvas.height = overlayH;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, overlayW, overlayH);

      // Кадр для нейросети: вырезаем crop (если задан) и уменьшаем до
      // DETECT_MAX_SIDE по большей стороне. Никогда не увеличиваем.
      const cropPx = crop
        ? { x: crop.x * sourceW, y: crop.y * sourceH, w: crop.w * sourceW, h: crop.h * sourceH }
        : { x: 0, y: 0, w: sourceW, h: sourceH };
      const detScale = Math.min(1, DETECT_MAX_SIDE / Math.max(cropPx.w, cropPx.h));
      const detW = Math.max(1, Math.round(cropPx.w * detScale));
      const detH = Math.max(1, Math.round(cropPx.h * detScale));
      const detCanvas = document.createElement('canvas');
      detCanvas.width = detW;
      detCanvas.height = detH;
      const detCtx = detCanvas.getContext('2d');

      // Счётчик кадров: обычное упражнение, разбор видео-эталона учителя или
      // подсчёт ученика по готовому эталонному профилю.
      let counter;
      if (reference) counter = new RC.ReferenceProfileBuilder();
      else if (referenceProfile) counter = new RC.ReferenceRepCounter(referenceProfile);
      else counter = new RC.PoseRepCounter(exerciseType);
      video.pause();
      video.muted = true;
      video.loop = false;
      try { video.controls = false; } catch (err) { /* ignore */ }

      const startedAt = (root.performance && root.performance.now) ? root.performance.now() : Date.now();
      let stopped = null;
      let lastTs = 0;
      let frames = 0;
      let filter = 'none';
      const poseBoxes = [];
      const prevTs = this._lastTs.get(landmarker) || 0;
      const tsBase = prevTs > 0 ? prevTs + 1000 : 0;

      const restore = (resetTime = false) => {
        try { video.pause(); } catch (err) { /* ignore */ }
        if (resetTime) {
          try { video.currentTime = 0; } catch (err) { /* ignore */ }
        }
        video.muted = prev.muted;
        video.loop = prev.loop;
        try { video.playbackRate = Number.isFinite(prev.playbackRate) && prev.playbackRate > 0 ? prev.playbackRate : 1; } catch (err) { /* ignore */ }
        try { video.controls = true; } catch (err) { /* ignore */ }
      };

      if (onStage) onStage('running');
      if (onProgress) onProgress({ progress: 0, currentTime: 0, duration: limit });
      if (onCount) onCount(0, 0);

      try {
        // Тёмные видео (например, при слабом освещении) осветляем перед
        // подачей в модель — иначе поза распадается на кадрах. На светлых
        // видео фильтр не применяем. Явный pass.enhance имеет приоритет.
        if (pass && pass.enhance === true) {
          filter = RETRY_FILTER;
        } else if (pass && pass.enhance === false) {
          filter = 'none';
        } else {
          const luma = await estimateLuma(video, limitMs, token);
          if (token && token.cancelled) {
            stopped = 'cancelled';
          } else if (luma != null && luma < DARK_LUMA) {
            filter = ENHANCE_FILTER;
          }
        }
        if (stopped === 'cancelled') {
          // выходим в finally ниже без анализа
        } else {
          // Детерминированный проход по кадрам: ставим видео на фиксированные
          // моменты времени и распознаём позу. В отличие от обычного
          // воспроизведения, выборка не зависит от скорости устройства и не
          // теряет кадры, поэтому счётчик видит ровный временной ряд.
          for (let mediaMs = 0; mediaMs < limitMs; mediaMs += sampleMs) {
            if (token && token.cancelled) { stopped = 'cancelled'; break; }
            await seekTo(video, mediaMs / 1000);
            if (token && token.cancelled) { stopped = 'cancelled'; break; }
            const ts = tsBase + Math.max(lastTs + 1, mediaMs, 1);
            lastTs = ts - tsBase;
            let result;
            try {
              detCtx.filter = filter;
              detCtx.drawImage(video, cropPx.x, cropPx.y, cropPx.w, cropPx.h, 0, 0, detW, detH);
              detCtx.filter = 'none';
              result = landmarker.detectForVideo(detCanvas, ts);
            } catch (err) {
              stopped = 'error';
              break;
            }
            frames += 1;
            let landmarks = result && result.landmarks && result.landmarks[0] ? result.landmarks[0] : null;
            let worldLandmarks = result && result.worldLandmarks && result.worldLandmarks[0]
              ? result.worldLandmarks[0] : null;
            // Нормализованные точки из crop-прохода переводим обратно в
            // координаты полного кадра: так и скелет ложится на видео, и
            // масштаб человека для confidence считается одинаково.
            // (мировые координаты worldLandmarks от crop не зависят)
            if (landmarks && crop) landmarks = mapNormalized(landmarks, crop);

            if (landmarks) {
              let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
              for (const idx of [11, 12, 23, 24, 25, 26, 27, 28]) {
                const p = landmarks[idx];
                if (!p || (p.visibility != null && p.visibility < 0.3)) continue;
                if (p.x < minX) minX = p.x;
                if (p.x > maxX) maxX = p.x;
                if (p.y < minY) minY = p.y;
                if (p.y > maxY) maxY = p.y;
              }
              if (minX < maxX && minY < maxY) poseBoxes.push({ minX, maxX, minY, maxY });
            }
            drawPose(ctx, lib, landmarks, canvas);

            const before = counter.count;
            counter.addFrame({
              tMs: ts - tsBase,
              aspect,
              landmarks,
              worldLandmarks,
            });
            if (counter.count !== before && onCount) onCount(counter.count, counter.count - before);
            if (onProgress && (frames % 2 === 0 || frames === 1)) {
              onProgress({
                progress: Math.min(0.99, mediaMs / limitMs),
                currentTime: mediaMs / 1000,
                duration: limit,
              });
            }
          }
        }
      } finally {
        if (lastTs > 0) this._lastTs.set(landmarker, tsBase + lastTs);
        restore(true);
      }

      if (stopped === 'error') {
        throw new Error('Pose detection failed');
      }

      const analysisMs = Math.round(((root.performance && root.performance.now) ? root.performance.now() : Date.now()) - startedAt);

      if (stopped === 'cancelled' || (token && token.cancelled)) {
        if (onStage) onStage('cancelled');
        return emptyResult('skipped', {
          exercise: exType,
          exerciseLabel: label,
          reason: reference ? 'Разбор эталона отменён' : 'Анализ отменён учеником',
          model: MODEL_NAME,
          delegate,
          durationMs,
          analysisMs,
          frames,
          mode,
        });
      }

      const final = counter.finish({ truncated, maxSeconds, label });
      if (truncated) {
        const note = `Видео длиннее ${maxSeconds} с — проверены первые ${maxSeconds} с.`;
        if (!final.warnings.includes(note)) final.warnings.unshift(note);
      }
      if (onProgress) onProgress({ progress: 1, currentTime: limit, duration: limit });
      if (onStage) onStage('done');

      return {
        status: final.status,
        exercise: exType,
        exerciseLabel: final.typeLabel || label,
        count: final.count,
        confidence: final.confidence,
        reason: final.reason,
        warnings: final.warnings || [],
        model: MODEL_NAME,
        delegate,
        durationMs,
        analysisMs,
        truncated,
        coverage: final.coverage,
        poseCoverage: final.poseCoverage,
        validFrames: final.validFrames,
        totalFrames: final.totalFrames,
        frames,
        sampleMs,
        mode,
        enhanced: filter !== 'none',
        bbox: computePoseBox(poseBoxes),
        // Для разбора видео-эталона: профиль ИИ для учеников и признаки движения.
        profile: final.profile || null,
        features: final.features || null,
        // Для подсчёта ученика по эталону: компактный сигнал его позы на
        // случай, если учитель зачтёт ручное число и ИИ дообучится на видео.
        series: final.series || null,
      };
    },
  };

  root.PoseEngine = PoseEngine;
})(typeof window !== 'undefined' ? window : globalThis);
