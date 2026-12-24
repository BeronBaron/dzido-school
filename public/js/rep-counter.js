'use strict';

// ---------------------------------------------------------------------------
// Подсчёт повторов по позе человека (33 точки MediaPipe Pose Landmarker).
// Чистая логика без DOM и без самой нейросети: её можно тестировать в Node.
// Для углов и ориентации тела используется 3D-поза (worldLandmarks), чтобы
// подсчёт работал и анфас, и в профиль; для прыжков — вертикаль в кадре.
// ---------------------------------------------------------------------------

(function attachRepCounter(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.RepCounter = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createRepCounterModule() {
  const TYPE_LABELS = {
    squats: 'Приседания',
    pushups: 'Отжимания',
    pullups: 'Подтягивания',
    jumps: 'Прыжки',
    jumping_jacks: 'Джампинг-джек',
    situps: 'Пресс',
  };

  const REP_UNITS = new Set([
    'раз', 'раза', 'повтор', 'повторы', 'повторов', 'повторений', 'повторение',
    'rep', 'reps', 'шт',
  ]);

  const LM = {
    L_SHOULDER: 11, R_SHOULDER: 12,
    L_ELBOW: 13, R_ELBOW: 14,
    L_WRIST: 15, R_WRIST: 16,
    L_HIP: 23, R_HIP: 24,
    L_KNEE: 25, R_KNEE: 26,
    L_ANKLE: 27, R_ANKLE: 28,
  };

  const MIN_VISIBILITY = 0.3;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function detectExerciseType(meta = {}) {
    const unit = String(meta.unit ?? '').trim().toLowerCase();
    if (unit && !REP_UNITS.has(unit)) return null;
    const key = String(meta.key || meta.exercise || '').trim().toLowerCase();
    const icon = String(meta.icon ?? '').trim().toLowerCase();
    const label = String(meta.label || meta.exercise_label || meta.name || '').trim().toLowerCase();
    const text = `${label} ${key}`.replace(/ё/g, 'е');

    if (key === 'run' || icon === 'run') return null;
    if (/джампинг|jumping[\s_-]*jack|звездоч|звезд/.test(text)) return 'jumping_jacks';
    if (icon === 'squats' || key === 'squats' || /присед|squat|выпад|lunge/.test(text)) return 'squats';
    if (/отжим|push[\s_-]*up|брусь/.test(text)) return 'pushups';
    if (icon === 'pullups' || key === 'pullups' || /подтяг|pull[\s_-]*up|турник/.test(text)) return 'pullups';
    if (/пресс|скруч|sit[\s_-]*up|crunch|качан/.test(text)) return 'situps';
    if (/прыж|jump|скакал|rope/.test(text)) return 'jumps';
    return null;
  }

  function toPoints(list, aspect, fallbackVisibility) {
    if (!Array.isArray(list) || list.length < 29) return null;
    const ax = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
    return list.map((p, index) => {
      const fallback = Array.isArray(fallbackVisibility) && fallbackVisibility[index] != null
        ? fallbackVisibility[index] : 1;
      const rawVis = p && p.visibility != null ? Number(p.visibility) : fallback;
      return {
        x: Number(p && p.x) || 0,
        y: Number(p && p.y) || 0,
        z: Number(p && p.z) || 0,
        v: Number.isFinite(rawVis) ? clamp(rawVis, 0, 1) : 1,
        ax,
      };
    });
  }

  function coordX(p) {
    return p.x * (p.ax || 1);
  }

  function dist3(a, b) {
    return Math.hypot(coordX(a) - coordX(b), a.y - b.y, a.z - b.z);
  }

  function angle3(a, b, c) {
    const v1x = coordX(a) - coordX(b);
    const v1y = a.y - b.y;
    const v1z = a.z - b.z;
    const v2x = coordX(c) - coordX(b);
    const v2y = c.y - b.y;
    const v2z = c.z - b.z;
    const n1 = Math.hypot(v1x, v1y, v1z);
    const n2 = Math.hypot(v2x, v2y, v2z);
    if (n1 < 1e-6 || n2 < 1e-6) return null;
    const cos = clamp((v1x * v2x + v1y * v2y + v1z * v2z) / (n1 * n2), -1, 1);
    return (Math.acos(cos) * 180) / Math.PI;
  }

  function pointVisible(p) {
    return Boolean(p && p.v >= MIN_VISIBILITY);
  }

  function midpoint(points, i, j) {
    const a = points[i];
    const b = points[j];
    if (!pointVisible(a) || !pointVisible(b)) return null;
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      z: (a.z + b.z) / 2,
      ax: a.ax,
      v: Math.min(a.v, b.v),
    };
  }

  // Человек в кадре: видны оба плеча и оба бедра. Это шире, чем «валидный
  // кадр для упражнения» (например, для подтягиваний кисти должны быть
  // подняты), поэтому нужно для честного объяснения низкого покрытия.
  function basicPoseVisible(points) {
    return [
      points[LM.L_SHOULDER], points[LM.R_SHOULDER],
      points[LM.L_HIP], points[LM.R_HIP],
    ].every(pointVisible);
  }

  function pairAngle(points, triples) {
    const candidates = [];
    for (const triple of triples) {
      const [a, b, c] = triple.map((index) => points[index]);
      if (!pointVisible(a) || !pointVisible(b) || !pointVisible(c)) continue;
      const angle = angle3(a, b, c);
      if (angle == null) continue;
      candidates.push({ angle, vis: Math.min(a.v, b.v, c.v) });
    }
    if (!candidates.length) return null;
    if (candidates.length === 1) return { value: candidates[0].angle, vis: candidates[0].vis };
    const [first, second] = candidates;
    if (Math.abs(first.angle - second.angle) <= 25) {
      return {
        value: (first.angle + second.angle) / 2,
        vis: (first.vis + second.vis) / 2,
      };
    }
    const best = first.vis >= second.vis ? first : second;
    return { value: best.angle, vis: best.vis };
  }

  class Smoother {
    constructor(alpha = 0.5) {
      this.alpha = alpha;
      this.value = null;
    }

    push(value) {
      if (!Number.isFinite(value)) return this.value;
      if (this.value == null) this.value = value;
      else this.value += this.alpha * (value - this.value);
      return this.value;
    }
  }

  // Гистерезисный автомат: считает переход «низкое значение -> высокое»
  // (например, присед -> возврат в стойку). Стартует с unknown, поэтому
  // первое же высокое значение в начале видео не создаёт ложный повтор.
  class CycleDetector {
    constructor({ lowBelow, highAbove, minLowMs = 80, minIntervalMs = 280 }) {
      this.lowBelow = lowBelow;
      this.highAbove = highAbove;
      this.minLowMs = minLowMs;
      this.minIntervalMs = minIntervalMs;
      this.state = 'unknown';
      this.phaseStartMs = null;
      this.lastCountMs = -1e12;
      this.count = 0;
      this.reps = [];
    }

    update(value, tMs) {
      if (!Number.isFinite(value)) return false;
      if (this.state === 'unknown') {
        if (value <= this.lowBelow) {
          this.state = 'low';
          this.phaseStartMs = tMs;
        } else if (value >= this.highAbove) {
          this.state = 'high';
          this.phaseStartMs = tMs;
        }
        return false;
      }

      if (value <= this.lowBelow) {
        if (this.state !== 'low') {
          this.state = 'low';
          this.phaseStartMs = tMs;
        }
        return false;
      }

      if (value >= this.highAbove) {
        if (this.state === 'low') {
          const lowMs = tMs - (this.phaseStartMs ?? tMs);
          const counted = lowMs >= this.minLowMs && (tMs - this.lastCountMs) >= this.minIntervalMs;
          this.state = 'high';
          this.phaseStartMs = tMs;
          if (counted) {
            this.count += 1;
            this.lastCountMs = tMs;
            this.reps.push(Math.round(tMs) / 1000);
            return true;
          }
        } else if (this.state !== 'high') {
          this.state = 'high';
          this.phaseStartMs = tMs;
        }
      }
      return false;
    }
  }

  function makeCycleFeature({ triples, lowBelow, highAbove, minLowMs, minIntervalMs, alpha = 0.5, featureName = 'signal' }) {
    const smoother = new Smoother(alpha);
    const detector = new CycleDetector({ lowBelow, highAbove, minLowMs, minIntervalMs });
    return {
      detector,
      getCount: () => detector.count,
      getReps: () => detector.reps,
      features: () => ({ [featureName]: smoother.value == null ? null : Math.round(smoother.value * 10) / 10 }),
      sample(points, tMs) {
        const result = pairAngle(points, triples);
        if (!result) return { valid: false };
        const value = smoother.push(result.value);
        detector.update(value, tMs);
        return { valid: true, vis: result.vis, value };
      },
    };
  }

  // Приседания: одного угла в колене мало. На видео с близкой камерой,
  // мелкой фигурой или быстрым темпом угол вверху не всегда доходит до
  // «стойки» (человек не до конца выпрямляется между повторами), а шум
  // проекции даёт ложные провалы. Поэтому присед = сгиб колена И опускание
  // таза к стопам; возврат в стойку = колено выпрямилось И таз снова высоко.
  // Высота таза нормируется на длину корпуса (плечи–бёдра), чтобы не
  // зависеть от роста и расстояния до камеры.
  function makeSquatFeature() {
    const KNEE_DOWN = 118;
    const KNEE_UP = 140;
    const HIP_DOWN = 1.15;
    const HIP_UP = 1.2;
    const MIN_LOW_MS = 120;
    const MIN_INTERVAL_MS = 450;
    const kneeSmooth = new Smoother(0.45);
    // Таз сглаживаем слабее колена: в стойке между быстрыми повторами он
    // успевает вернуться вверх лишь на несколько кадров, и сильное сглаживание
    // «съедает» верхнюю фазу (повтор теряется).
    const hipSmooth = new Smoother(0.55);
    // armed = фаза «внизу» началась из подтверждённой стойки. Если видео
    // начинается сразу с наклона/приседа (человек ставит телефон, поправляет
    // камеру), первое «вставание» не засчитываем как повтор.
    const state = { phase: 'unknown', phaseStartMs: null, lastCountMs: -1e12, count: 0, armed: false };
    const reps = [];
    return {
      getCount: () => state.count,
      getReps: () => reps,
      features: () => ({
        kneeAngle: kneeSmooth.value == null ? null : Math.round(kneeSmooth.value * 10) / 10,
        hipHeight: hipSmooth.value == null ? null : Math.round(hipSmooth.value * 100) / 100,
      }),
      sample(points, tMs) {
        const knee = pairAngle(points, [
          [LM.L_HIP, LM.L_KNEE, LM.L_ANKLE],
          [LM.R_HIP, LM.R_KNEE, LM.R_ANKLE],
        ]);
        const shoulderMid = midpoint(points, LM.L_SHOULDER, LM.R_SHOULDER);
        const hipMid = midpoint(points, LM.L_HIP, LM.R_HIP);
        const ankleMid = midpoint(points, LM.L_ANKLE, LM.R_ANKLE);
        if (!knee || !shoulderMid || !hipMid || !ankleMid) return { valid: false };
        const torso = dist3(shoulderMid, hipMid);
        if (torso < 1e-4) return { valid: false };
        // Берём модуль: у MediaPipe ориентация мировой позы может «перевернуться»
        // (например, когда голова вне кадра), а важна только высота таза над
        // стопами относительно длины корпуса: стойка ≈ 1.4–1.7, присед ≈ 0.3–1.0.
        // Поэтому присед = колено согнуто ИЛИ таз низко (h < HIP_DOWN),
        // возврат в стойку = колено выпрямилось И таз снова высоко (h > HIP_UP).
        const hipRatio = Math.abs(hipMid.y - ankleMid.y) / torso;
        const k = kneeSmooth.push(knee.value);
        const h = hipSmooth.push(hipRatio);
        const down = k < KNEE_DOWN || h < HIP_DOWN;
        const up = k > KNEE_UP && h > HIP_UP;
        if (state.phase === 'unknown') {
          if (down) {
            state.phase = 'down';
            state.phaseStartMs = tMs;
            state.armed = false;
          } else if (up) {
            state.phase = 'up';
            state.phaseStartMs = tMs;
            state.armed = false;
          }
        } else if (state.phase !== 'down') {
          if (down) {
            state.phase = 'down';
            state.phaseStartMs = tMs;
            state.armed = true;
          }
        } else if (up) {
          const lowMs = tMs - (state.phaseStartMs ?? tMs);
          if (state.armed && lowMs >= MIN_LOW_MS && (tMs - state.lastCountMs) >= MIN_INTERVAL_MS) {
            state.count += 1;
            state.lastCountMs = tMs;
            reps.push(Math.round(tMs) / 1000);
          }
          state.phase = 'up';
          state.phaseStartMs = tMs;
          state.armed = false;
        }
        return {
          valid: true,
          vis: Math.min(knee.vis, shoulderMid.v, hipMid.v, ankleMid.v),
          value: k,
        };
      },
    };
  }

  function makePushupFeature() {
    const smoother = new Smoother(0.5);
    const detector = new CycleDetector({ lowBelow: 100, highAbove: 145, minLowMs: 60, minIntervalMs: 280 });
    return {
      detector,
      getCount: () => detector.count,
      getReps: () => detector.reps,
      features: () => ({
        elbowAngle: smoother.value == null ? null : Math.round(smoother.value * 10) / 10,
      }),
      sample(points, tMs) {
        const angle = pairAngle(points, [
          [LM.L_SHOULDER, LM.L_ELBOW, LM.L_WRIST],
          [LM.R_SHOULDER, LM.R_ELBOW, LM.R_WRIST],
        ]);
        const shoulderMid = midpoint(points, LM.L_SHOULDER, LM.R_SHOULDER);
        const hipMid = midpoint(points, LM.L_HIP, LM.R_HIP);
        const wristMid = midpoint(points, LM.L_WRIST, LM.R_WRIST);
        if (!angle || !shoulderMid || !hipMid || !wristMid) return { valid: false };
        const torsoLen = Math.max(dist3(shoulderMid, hipMid), 1e-4);
        const verticalRatio = Math.abs(hipMid.y - shoulderMid.y) / torsoLen;
        // В упоре лёжа корпус почти горизонтален (в 3D), а кисти ниже плеч.
        // Стоя (даже при сгибаниях рук) корпус вертикальный — не считаем.
        if (verticalRatio > 0.8) return { valid: false };
        if (wristMid.y < shoulderMid.y - 0.12 * torsoLen) return { valid: false };
        const value = smoother.push(angle.value);
        detector.update(value, tMs);
        return { valid: true, vis: Math.min(angle.vis, shoulderMid.v, hipMid.v, wristMid.v), value };
      },
    };
  }

  function makePullupFeature() {
    const smoother = new Smoother(0.5);
    const detector = new CycleDetector({ lowBelow: 85, highAbove: 145, minLowMs: 100, minIntervalMs: 450 });
    return {
      detector,
      getCount: () => detector.count,
      getReps: () => detector.reps,
      features: () => ({
        elbowAngle: smoother.value == null ? null : Math.round(smoother.value * 10) / 10,
      }),
      sample(points, tMs) {
        const angle = pairAngle(points, [
          [LM.L_SHOULDER, LM.L_ELBOW, LM.L_WRIST],
          [LM.R_SHOULDER, LM.R_ELBOW, LM.R_WRIST],
        ]);
        const shoulderMid = midpoint(points, LM.L_SHOULDER, LM.R_SHOULDER);
        const wristMid = midpoint(points, LM.L_WRIST, LM.R_WRIST);
        const hipMid = midpoint(points, LM.L_HIP, LM.R_HIP);
        if (!angle || !shoulderMid || !wristMid || !hipMid) return { valid: false };
        const torsoLen = Math.max(dist3(shoulderMid, hipMid), 1e-4);
        // В висе на турнике кисти на уровне или выше плеч.
        if (wristMid.y > shoulderMid.y + 0.12 * torsoLen) return { valid: false };
        const value = smoother.push(angle.value);
        detector.update(value, tMs);
        return { valid: true, vis: Math.min(angle.vis, shoulderMid.v, wristMid.v), value };
      },
    };
  }

  function makeSitupFeature() {
    const smoother = new Smoother(0.45);
    const detector = new CycleDetector({ lowBelow: 0.22, highAbove: 0.5, minLowMs: 100, minIntervalMs: 320 });
    return {
      detector,
      getCount: () => detector.count,
      getReps: () => detector.reps,
      features: () => ({
        torsoRaise: smoother.value == null ? null : Math.round(smoother.value * 100) / 100,
      }),
      sample(points, tMs) {
        const shoulderMid = midpoint(points, LM.L_SHOULDER, LM.R_SHOULDER);
        const hipMid = midpoint(points, LM.L_HIP, LM.R_HIP);
        if (!shoulderMid || !hipMid) return { valid: false };
        const torsoLen = dist3(shoulderMid, hipMid);
        if (torsoLen < 0.03) return { valid: false };
        // 0 — корпус лежит горизонтально, 1 — корпус вертикально.
        const raise = clamp((hipMid.y - shoulderMid.y) / torsoLen, -1, 1.2);
        const value = smoother.push(raise);
        detector.update(value, tMs);
        return { valid: true, vis: Math.min(shoulderMid.v, hipMid.v), value };
      },
    };
  }

  function makeJumpingJackFeature() {
    const smoother = new Smoother(0.45);
    const detector = new CycleDetector({ lowBelow: 1.65, highAbove: 2.75, minLowMs: 70, minIntervalMs: 280 });
    return {
      detector,
      getCount: () => detector.count,
      getReps: () => detector.reps,
      features: () => ({
        spread: smoother.value == null ? null : Math.round(smoother.value * 100) / 100,
      }),
      sample(points, tMs) {
        const ls = points[LM.L_SHOULDER], rs = points[LM.R_SHOULDER];
        const lw = points[LM.L_WRIST], rw = points[LM.R_WRIST];
        const la = points[LM.L_ANKLE], ra = points[LM.R_ANKLE];
        if (![ls, rs, lw, rw, la, ra].every(pointVisible)) return { valid: false };
        const shoulderWidth = dist3(ls, rs);
        if (shoulderWidth < 0.03) return { valid: false };
        const spread = (dist3(lw, rw) + dist3(la, ra)) / shoulderWidth;
        const value = smoother.push(spread);
        detector.update(value, tMs);
        return { valid: true, vis: Math.min(ls.v, rs.v, lw.v, rw.v, la.v, ra.v), value };
      },
    };
  }

  function makeJumpFeature() {
    const hipSmooth = new Smoother(0.55);
    const ankleSmooth = new Smoother(0.55);
    const scaleSmooth = new Smoother(0.4);
    const maxBaseline = { hip: null, ankle: null };
    let air = false;
    let airStartMs = 0;
    let lastCountMs = -1e12;
    let count = 0;
    const reps = [];
    const state = { lastHipRise: 0, lastAnkleRise: 0 };

    return {
      getCount: () => count,
      getReps: () => reps,
      features: () => ({ ...state }),
      sample(points, tMs) {
        const shoulderMid = midpoint(points, LM.L_SHOULDER, LM.R_SHOULDER);
        const hipMid = midpoint(points, LM.L_HIP, LM.R_HIP);
        const ankleMid = midpoint(points, LM.L_ANKLE, LM.R_ANKLE);
        const leftAnkle = points[LM.L_ANKLE];
        const rightAnkle = points[LM.R_ANKLE];
        if (!shoulderMid || !hipMid) return { valid: false };
        const hasAnkles = pointVisible(leftAnkle) && pointVisible(rightAnkle) && Boolean(ankleMid);
        const torsoScaleRaw = dist3(shoulderMid, hipMid);
        if (!(torsoScaleRaw > 0.025)) return { valid: false };
        const torsoScale = scaleSmooth.push(torsoScaleRaw);
        const hipY = hipSmooth.push((points[LM.L_HIP].y + points[LM.R_HIP].y) / 2);
        const ankleY = hasAnkles
          ? ankleSmooth.push((leftAnkle.y + rightAnkle.y) / 2)
          : null;

        // Прыжок определяем по отрыву стоп от пола в кадре: приседание
        // опускает таз, но стопы остаются на месте, поэтому не считается.
        if (!air) {
          maxBaseline.hip = maxBaseline.hip == null ? hipY : Math.max(maxBaseline.hip, hipY);
          if (ankleY != null) {
            maxBaseline.ankle = maxBaseline.ankle == null ? ankleY : Math.max(maxBaseline.ankle, ankleY);
          }
        }
        if (maxBaseline.hip == null) maxBaseline.hip = hipY;
        if (hasAnkles && maxBaseline.ankle == null) maxBaseline.ankle = ankleY;

        const hipRise = hasAnkles ? maxBaseline.hip - hipY : (maxBaseline.hip - hipY) * 0.95;
        const ankleRise = hasAnkles ? maxBaseline.ankle - ankleY : 0;
        state.lastHipRise = Math.round((hipRise / torsoScale) * 100) / 100;
        state.lastAnkleRise = hasAnkles ? Math.round((ankleRise / torsoScale) * 100) / 100 : null;

        if (!hasAnkles) {
          // Без видимых стоп надёжно отличить прыжок от приседа нельзя.
          return { valid: false };
        }

        const isAirborne = hipRise > 0.17 * torsoScale && ankleRise > 0.075 * torsoScale;
        if (!air && isAirborne) {
          air = true;
          airStartMs = tMs;
        } else if (air) {
          const landed = hipRise < 0.08 * torsoScale && ankleRise < 0.035 * torsoScale;
          const tooLong = tMs - airStartMs > 2500;
          if (landed || tooLong) {
            const airMs = tMs - airStartMs;
            if (landed && airMs >= 90 && (tMs - lastCountMs) >= 250) {
              count += 1;
              lastCountMs = tMs;
              reps.push(Math.round(tMs) / 1000);
            }
            air = false;
            maxBaseline.hip = hipY;
            maxBaseline.ankle = ankleY;
          }
        }
        return { valid: true, vis: Math.min(shoulderMid.v, hipMid.v, ankleMid.v), value: hipRise / torsoScale };
      },
    };
  }

  function makeFeature(type) {
    switch (type) {
      case 'squats': return makeSquatFeature();
      case 'pushups': return makePushupFeature();
      case 'pullups': return makePullupFeature();
      case 'situps': return makeSitupFeature();
      case 'jumping_jacks': return makeJumpingJackFeature();
      case 'jumps': return makeJumpFeature();
      default: throw new Error(`Unsupported exercise type: ${type}`);
    }
  }

  // Разброс интервалов между повторами: коэффициент вариации (СКО / среднее).
  // Ровный темп — около 0.1–0.25; рваный ритм и «дребезг» счётчика — больше.
  function repRhythmCv(reps) {
    if (!Array.isArray(reps) || reps.length < 3) return null;
    const gaps = [];
    for (let i = 1; i < reps.length; i += 1) {
      const gap = reps[i] - reps[i - 1];
      if (Number.isFinite(gap)) gaps.push(gap);
    }
    if (gaps.length < 2) return null;
    const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
    if (!(mean > 0.05)) return null;
    const variance = gaps.reduce((sum, gap) => sum + (gap - mean) ** 2, 0) / gaps.length;
    return Math.sqrt(variance) / mean;
  }

  // -------------------------------------------------------------------------
  // Свои упражнения учителя: ИИ учится по видео-эталону.
  // Учитель записывает короткое видео, как выполнять упражнение. Из него
  // берётся самый выраженный канал движения (угол колена, локтя, бедра,
  // плеча, высота таза, подъём корпуса, разведение рук и ног, подъём рук или
  // прыжок) и форма одного повтора (шаблон «верх → низ → верх»). У ученика
  // ИИ ищет циклы этого же канала и засчитывает только те, что по форме
  // совпадают с эталоном.
  // -------------------------------------------------------------------------

  const REF_CHANNELS = [
    { key: 'knee', label: 'сгибание колен', kind: 'angle', threshold: 12 },
    { key: 'elbow', label: 'сгибание рук', kind: 'angle', threshold: 18 },
    { key: 'hip', label: 'сгибание в бедре', kind: 'angle', threshold: 12 },
    { key: 'shoulder', label: 'движение рук', kind: 'angle', threshold: 12 },
    { key: 'hipHeight', label: 'опускание таза', kind: 'ratio', threshold: 0.16 },
    { key: 'torsoRaise', label: 'подъём корпуса', kind: 'ratio', threshold: 0.16 },
    { key: 'spread', label: 'разведение рук и ног', kind: 'ratio', threshold: 0.28 },
    { key: 'armRaise', label: 'подъём рук', kind: 'ratio', threshold: 0.2 },
    { key: 'bounce', label: 'прыжки', kind: 'ratio', threshold: 0.12 },
  ];
  const REF_CHANNEL_BY_KEY = {};
  for (const ch of REF_CHANNELS) REF_CHANNEL_BY_KEY[ch.key] = ch;
  const REF_TEMPLATE_LEN = 32;
  // Параметры поиска циклов повтора. Пороги заданы долями устойчивого
  // диапазона канала (5–95% квантили), а не абсолютными значениями, чтобы
  // работать при любом росте, ракурсе и расстоянии до камеры.
  const REF_SCAN_DEFAULTS = {
    lowFrac: 0.32,
    highFrac: 0.68,
    minPhaseMs: 70,
    minIntervalMs: 220,
    endPartial: 0.6,
  };
  // Сетка для подстройки под число повторов, которое указал учитель.
  // highFrac ближе к 0.5 и lowFrac ближе к 0.45 — чувствительнее (больше
  // повторов), дальше от середины — строже (меньше повторов).
  const REF_SCAN_GRID = {
    lowFrac: [0.08, 0.14, 0.20, 0.26, 0.32, 0.38, 0.44],
    highFrac: [0.46, 0.50, 0.54, 0.58, 0.62, 0.66, 0.68, 0.72, 0.76, 0.80, 0.86],
    minIntervalMs: [140, 180, 220, 280, 360],
  };
  const REF_MAX_SERIES_POINTS = 360;
  // Сколько принятых учителем выполнений учеников храним в профиле как
  // примеры для дообучения (старые вытесняются).
  const REF_MAX_LEARNED = 8;
  // Минимальная корреляция формы повтора с шаблоном. Порог невысокий:
  // на тёмных/далёких видео поза шумит, и реальный повтор может совпасть по
  // форме лишь частично. Совсем непохожие циклы (случайный шум) отсекаются.
  const REF_MATCH_MIN = 0.35;
  const REF_ANGLE_TRIPLES = {
    knee: [[LM.L_HIP, LM.L_KNEE, LM.L_ANKLE], [LM.R_HIP, LM.R_KNEE, LM.R_ANKLE]],
    elbow: [[LM.L_SHOULDER, LM.L_ELBOW, LM.L_WRIST], [LM.R_SHOULDER, LM.R_ELBOW, LM.R_WRIST]],
    hip: [[LM.L_SHOULDER, LM.L_HIP, LM.L_KNEE], [LM.R_SHOULDER, LM.R_HIP, LM.R_KNEE]],
    shoulder: [[LM.L_ELBOW, LM.L_SHOULDER, LM.L_HIP], [LM.R_ELBOW, LM.R_SHOULDER, LM.R_HIP]],
  };

  function round2(n) { return Math.round(n * 100) / 100; }
  function round3(n) { return Math.round(n * 1000) / 1000; }

  // Каналы движения считаются по мировым координатам (они не зависят от
  // ракурса), кроме прыжка: отрыв стоп от пола виден только в кадре.
  class RefFeatureTracker {
    constructor() {
      this.baseHipY = null;
      this.baseAnkleY = null;
    }

    compute(frame = {}) {
      const normPts = toPoints(frame.landmarks, frame.aspect);
      if (!normPts) return { values: null, vis: 0, pose: false };
      const visibility = normPts.map((p) => p.v);
      let points = normPts;
      if (Array.isArray(frame.worldLandmarks) && frame.worldLandmarks.length >= 29) {
        const world = toPoints(frame.worldLandmarks, 1, visibility);
        if (world) points = world;
      }
      const values = {};
      const visList = [];
      for (const key of ['knee', 'elbow', 'hip', 'shoulder']) {
        const res = pairAngle(points, REF_ANGLE_TRIPLES[key]);
        values[key] = res ? res.value : null;
        if (res) visList.push(res.vis);
      }
      const shoulderMid = midpoint(points, LM.L_SHOULDER, LM.R_SHOULDER);
      const hipMid = midpoint(points, LM.L_HIP, LM.R_HIP);
      const ankleMid = midpoint(points, LM.L_ANKLE, LM.R_ANKLE);
      const wristMid = midpoint(points, LM.L_WRIST, LM.R_WRIST);
      const torso = shoulderMid && hipMid ? dist3(shoulderMid, hipMid) : 0;
      if (torso > 1e-4) {
        values.hipHeight = ankleMid ? Math.abs(hipMid.y - ankleMid.y) / torso : null;
        values.torsoRaise = clamp((hipMid.y - shoulderMid.y) / torso, -1.5, 1.5);
        values.armRaise = wristMid ? (shoulderMid.y - wristMid.y) / torso : null;
        if (ankleMid && wristMid && [LM.L_SHOULDER, LM.R_SHOULDER, LM.L_WRIST, LM.R_WRIST, LM.L_ANKLE, LM.R_ANKLE].every((i) => pointVisible(points[i]))) {
          const shoulderWidth = dist3(points[LM.L_SHOULDER], points[LM.R_SHOULDER]);
          values.spread = shoulderWidth > 0.03
            ? (dist3(points[LM.L_WRIST], points[LM.R_WRIST]) + dist3(points[LM.L_ANKLE], points[LM.R_ANKLE])) / shoulderWidth
            : null;
        } else {
          values.spread = null;
        }
        if (values.hipHeight != null && ankleMid) visList.push(Math.min(hipMid.v, ankleMid.v));
        if (values.torsoRaise != null) visList.push(Math.min(shoulderMid.v, hipMid.v));
        if (values.armRaise != null) visList.push(Math.min(shoulderMid.v, wristMid.v));
      } else {
        values.hipHeight = null;
        values.torsoRaise = null;
        values.armRaise = null;
        values.spread = null;
      }

      // Прыжок: подъём таза и стоп в кадре относительно самого нижнего
      // положения (пола). При приседе стопы остаются на месте, поэтому
      // этот канал не срабатывает.
      const nShoulder = midpoint(normPts, LM.L_SHOULDER, LM.R_SHOULDER);
      const nHip = midpoint(normPts, LM.L_HIP, LM.R_HIP);
      const nTorso = nShoulder && nHip ? dist3(nShoulder, nHip) : 0;
      let bounce = null;
      if (nTorso > 1e-4 && nHip) {
        const hipY = (normPts[LM.L_HIP].y + normPts[LM.R_HIP].y) / 2;
        this.baseHipY = this.baseHipY == null ? hipY : Math.max(this.baseHipY, hipY);
        const hipRise = Math.max(0, this.baseHipY - hipY) / nTorso;
        const la = normPts[LM.L_ANKLE];
        const ra = normPts[LM.R_ANKLE];
        if (pointVisible(la) && pointVisible(ra)) {
          const ankleY = (la.y + ra.y) / 2;
          this.baseAnkleY = this.baseAnkleY == null ? ankleY : Math.max(this.baseAnkleY, ankleY);
          const ankleRise = Math.max(0, this.baseAnkleY - ankleY) / nTorso;
          bounce = ankleRise;
          visList.push(Math.min(la.v, ra.v));
        } else {
          bounce = hipRise * 0.5;
        }
      }
      values.bounce = bounce;

      const vis = visList.length ? visList.reduce((a, b) => a + b, 0) / visList.length : 0;
      return { values, vis, pose: basicPoseVisible(normPts) };
    }
  }

  function refQuantile(sorted, q) {
    if (!sorted.length) return null;
    const pos = (sorted.length - 1) * clamp(q, 0, 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  function refRobustRange(values) {
    const sorted = values.slice().sort((a, b) => a - b);
    const lo = refQuantile(sorted, 0.05);
    const hi = refQuantile(sorted, 0.95);
    return { lo, hi, range: hi - lo };
  }

  // Плотный сглаженный ряд канала: пропуски интерполируются, края
  // заполняются ближайшим значением. Возвращает null, если годных кадров < 2.
  function densifyRefSeries(samples, channel) {
    const pts = [];
    for (const s of samples) {
      const v = s.values ? s.values[channel] : null;
      if (Number.isFinite(v)) pts.push({ t: s.tMs, v });
    }
    if (pts.length < 2) return null;
    const n = samples.length;
    const raw = new Array(n);
    let cursor = 0;
    for (let i = 0; i < n; i += 1) {
      const t = samples[i].tMs;
      while (cursor < pts.length - 1 && pts[cursor + 1].t < t) cursor += 1;
      const a = pts[cursor];
      const b = pts[cursor + 1];
      if (!b || t <= a.t) raw[i] = a.v;
      else if (t >= b.t) raw[i] = b.v;
      else raw[i] = a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
    }
    const smooth = raw.slice();
    for (let pass = 0; pass < 2; pass += 1) {
      let prev = null;
      for (let i = 0; i < n; i += 1) {
        prev = prev == null ? smooth[i] : prev + 0.5 * (smooth[i] - prev);
        smooth[i] = prev;
      }
    }
    return { smooth, times: samples.map((s) => s.tMs), validCount: pts.length };
  }

  // Цикл повтора: пересечение верхнего порога → спуск ниже нижнего →
  // возврат к верхнему. Порог берётся от устойчивого диапазона самого ряда,
  // поэтому не зависит от роста, ракурса и глубины наклона.
  function scanRefCycles(smooth, times, { lowT, highT, minLowMs = 80, minIntervalMs = 250 }) {
    const cycles = [];
    let phase = 'unknown';
    let startIdx = null;
    let lowIdx = null;
    let lastEndT = -1e12;
    for (let i = 0; i < smooth.length; i += 1) {
      const v = smooth[i];
      if (phase === 'unknown') {
        if (v >= highT) {
          phase = 'high';
          startIdx = i;
        } else if (v <= lowT) {
          phase = 'low';
          lowIdx = i;
        }
      } else if (phase === 'high') {
        if (v <= lowT) {
          phase = 'low';
          lowIdx = i;
        }
      } else if (phase === 'low' && v >= highT) {
        if (startIdx != null) {
          const lowMs = times[i] - times[lowIdx];
          const intervalMs = times[i] - lastEndT;
          if (lowMs >= minLowMs && intervalMs >= minIntervalMs) {
            cycles.push({ startIdx, lowIdx, endIdx: i });
            lastEndT = times[i];
          }
        }
        phase = 'high';
        startIdx = i;
        lowIdx = null;
      }
    }
    return cycles;
  }

  function resampleRefSegment(values, startIdx, endIdx, len, minVal, maxVal) {
    const span = Math.max(1, endIdx - startIdx);
    const denom = Math.max(1e-9, maxVal - minVal);
    const out = [];
    for (let k = 0; k < len; k += 1) {
      const pos = startIdx + (span * k) / (len - 1);
      const i0 = Math.min(values.length - 1, Math.floor(pos));
      const i1 = Math.min(values.length - 1, i0 + 1);
      const frac = pos - i0;
      const v = values[i0] + (values[i1] - values[i0]) * frac;
      out.push(clamp((v - minVal) / denom, -0.25, 1.25));
    }
    return out;
  }

  function pearsonRef(a, b) {
    const n = Math.min(a.length, b.length);
    if (!n) return 0;
    let ma = 0;
    let mb = 0;
    for (let i = 0; i < n; i += 1) { ma += a[i]; mb += b[i]; }
    ma /= n;
    mb /= n;
    let sxy = 0;
    let sxx = 0;
    let syy = 0;
    for (let i = 0; i < n; i += 1) {
      const da = a[i] - ma;
      const db = b[i] - mb;
      sxy += da * db;
      sxx += da * da;
      syy += db * db;
    }
    if (sxx < 1e-9 || syy < 1e-9) return 0;
    return sxy / Math.sqrt(sxx * syy);
  }

  function isValidReferenceProfile(profile) {
    if (!(profile
      && Number(profile.v) === 1
      && REF_CHANNEL_BY_KEY[profile.channel]
      && Array.isArray(profile.template)
      && profile.template.length === REF_TEMPLATE_LEN
      && profile.template.every((v) => Number.isFinite(Number(v)) && Number(v) >= -1 && Number(v) <= 2)
      && Array.isArray(profile.range)
      && profile.range.length === 2
      && Number.isFinite(Number(profile.range[0]))
      && Number.isFinite(Number(profile.range[1]))
      && Number(profile.range[1]) > Number(profile.range[0]))) return false;
    if (profile.dir != null && profile.dir !== 'high' && profile.dir !== 'low') return false;
    if (profile.scan != null) {
      const s = profile.scan;
      const low = Number(s && s.lowFrac);
      const high = Number(s && s.highFrac);
      if (!Number.isFinite(low) || !Number.isFinite(high) || !(high > low)) return false;
    }
    if (profile.refSeries != null) {
      const series = profile.refSeries;
      if (!series || !Array.isArray(series.timesMs) || series.timesMs.length < 2
        || !series.channels || typeof series.channels !== 'object') return false;
    }
    if (profile.learned != null) {
      if (!Array.isArray(profile.learned) || profile.learned.length > 64) return false;
      for (const item of profile.learned) {
        if (!item || typeof item !== 'object') return false;
        const reps = Number(item.reps);
        if (!Number.isInteger(reps) || reps < 0 || reps > 9999) return false;
        const series = item.series;
        if (!series || !Array.isArray(series.timesMs) || series.timesMs.length < 2
          || !series.channels || typeof series.channels !== 'object') return false;
      }
    }
    return true;
  }

  // Профиль эталона — данные только из видео учителя. Перед подсчётом у
  // ученика делаем личную копию: анализ чужого видео не должен (и не сможет)
  // изменить эталон, даже если что-то попытается дописать поле в профиль.
  function cloneRefProfile(profile) {
    try {
      return JSON.parse(JSON.stringify(profile));
    } catch (err) {
      return {
        ...profile,
        template: profile.template.slice(),
        range: profile.range.slice(),
      };
    }
  }

  function normalizeRefScan(value) {
    const s = value && typeof value === 'object' ? value : {};
    const num = (v, min, max, def) => {
      const n = Number(v);
      return Number.isFinite(n) ? clamp(n, min, max) : def;
    };
    let lowFrac = num(s.lowFrac, 0.02, 0.48, REF_SCAN_DEFAULTS.lowFrac);
    let highFrac = num(s.highFrac, 0.52, 0.98, REF_SCAN_DEFAULTS.highFrac);
    if (!(highFrac > lowFrac + 0.04)) {
      lowFrac = REF_SCAN_DEFAULTS.lowFrac;
      highFrac = REF_SCAN_DEFAULTS.highFrac;
    }
    return {
      lowFrac: round3(lowFrac),
      highFrac: round3(highFrac),
      minPhaseMs: Math.round(num(s.minPhaseMs, 20, 500, REF_SCAN_DEFAULTS.minPhaseMs)),
      minIntervalMs: Math.round(num(s.minIntervalMs, 100, 2000, REF_SCAN_DEFAULTS.minIntervalMs)),
      endPartial: round2(num(s.endPartial, 0.3, 0.95, REF_SCAN_DEFAULTS.endPartial)),
    };
  }

  // Исходное положение упражнения: у приседаний/отжиманий/подтягиваний
  // «покой» — верх диапазона (стоя/вис), а у подъёмов рук, подъёмов корпуса
  // и разведений — низ. Направление важно не только для формы шаблона: если
  // перепутать покой и рабочую фазу, у ученика, который начинает ролик из
  // исходного положения, первый повтор потеряется на краю записи.
  // Поэтому смотрим, где человек проводит больше времени (между повторами
  // обычно возвращаются в покой) и в каком положении начинается/кончается
  // ролик. Раньше края имели слишком большой вес, и на записи, начатой из
  // приседа, направление переворачивалось.
  function detectRefDirection(smooth, rr) {
    const n = smooth && smooth.length ? smooth.length : 0;
    if (!n || !(rr.range > 1e-9)) return 'high';
    const range = Math.max(1e-9, rr.range);
    const edge = Math.max(1, Math.min(8, Math.round(n * 0.08)));
    let start = 0;
    let end = 0;
    let hi = 0;
    let lo = 0;
    for (let i = 0; i < n; i += 1) {
      const u = clamp((smooth[i] - rr.lo) / range, -0.25, 1.25);
      if (i < edge) start += u;
      if (i >= n - edge) end += u;
      if (u >= 0.62) hi += 1;
      else if (u <= 0.38) lo += 1;
    }
    const edgeAvg = clamp((start / edge + end / edge) / 2, 0, 1);
    const hold = hi + lo > 0 ? (hi - lo) / (hi + lo) : 0;
    // Покой сверху (направление 'high'): края у верхнего порога и больше
    // времени в верхней части диапазона.
    const restHigh = edgeAvg * 0.35 + (hold * 0.5 + 0.5) * 0.65;
    return restHigh >= 0.5 ? 'high' : 'low';
  }

  // Приводим ряд к каноническому виду: «покой» — сверху (≈1), рабочая
  // фаза — снизу (≈0). Для упражнений с низким исходным положением просто
  // зеркалим сигнал, и дальше вся логика (пороги, шаблон, сверка) общая.
  function canonicalizeRefSeries(smooth, rr, dir) {
    const range = Math.max(1e-9, rr.range);
    return smooth.map((v) => {
      const u = (v - rr.lo) / range;
      return dir === 'low' ? 1 - u : u;
    });
  }

  // Поиск циклов «покой → рабочая фаза → покой» с поддержкой неполных
  // циклов в начале и конце видео (ролик часто начинается уже в движении
  // или обрывается, когда ученик возвращается в исходное положение).
  function scanRefCyclesNormalized(canon, times, scanInput) {
    const scan = normalizeRefScan(scanInput);
    const { lowFrac, highFrac, minPhaseMs, minIntervalMs, endPartial } = scan;
    const cycles = [];
    const n = canon.length;
    let phase = 'unknown';
    let startIdx = null;
    let startPartial = false;
    let lowStartIdx = null;
    let lowMinIdx = null;
    let midIdx = null;
    let lastEndT = -1e12;
    for (let i = 0; i < n; i += 1) {
      const v = canon[i];
      const t = times[i];
      if (phase === 'unknown') {
        if (v <= lowFrac) {
          phase = 'low';
          lowStartIdx = i;
          lowMinIdx = i;
          // Видео началось на середине спуска: начало повтора осталось за
          // кадром, но рабочая фаза и возврат в исходное положение видны.
          // Если же ролик сразу начинается в нижней точке, повтор тоже уже
          // идёт: засчитываем подъём из этой точки в исходное положение как
          // первый (неполный) повтор — иначе он потеряется.
          startIdx = midIdx;
          startPartial = midIdx != null;
        } else if (v >= highFrac) {
          phase = 'high';
          startIdx = i;
          startPartial = false;
          midIdx = null;
        } else if (midIdx == null) {
          midIdx = i;
        }
      } else if (phase === 'high') {
        if (v <= lowFrac) {
          phase = 'low';
          lowStartIdx = i;
          lowMinIdx = i;
          // Если до спуска было долгое стояние/пауза в исходном положении,
          // цикл начинается с последнего кадра у верхнего порога, а не с
          // первого: иначе пауза растягивает шаблон и портит сравнение.
          if (!startPartial && startIdx != null) {
            let k = i - 1;
            while (k > startIdx && canon[k] < highFrac) k -= 1;
            if (k >= startIdx && canon[k] >= highFrac) startIdx = k;
          }
        }
      } else if (phase === 'low') {
        if (lowMinIdx != null && v < canon[lowMinIdx]) lowMinIdx = i;
        if (v >= highFrac) {
          const lowMs = t - times[lowStartIdx];
          const intervalMs = t - lastEndT;
          let cycStart = startIdx;
          let cycPartial = startPartial;
          if (cycStart == null && lowMinIdx != null) {
            // Ролик начался уже в рабочей фазе: начало повтора — самая
            // нижняя точка до подъёма в исходное положение.
            cycStart = lowMinIdx;
            cycPartial = true;
          }
          if (cycStart != null && lowMs >= minPhaseMs && intervalMs >= minIntervalMs) {
            cycles.push({
              startIdx: cycStart, lowIdx: lowStartIdx, endIdx: i,
              partialStart: cycPartial, partialEnd: false,
            });
            lastEndT = t;
          }
          phase = 'high';
          startIdx = i;
          startPartial = false;
          lowMinIdx = null;
        }
      }
    }
    // Видео обрывается, пока человек возвращается в исходное положение.
    // Если возврат уже прошёл большую часть пути — повтор засчитываем.
    if (phase === 'low' && startIdx != null && lowStartIdx != null && endPartial > 0) {
      const lastIdx = n - 1;
      let minV = Infinity;
      for (let k = lowStartIdx; k < n; k += 1) {
        if (canon[k] < minV) minV = canon[k];
      }
      const lastV = canon[lastIdx];
      const span = highFrac - minV;
      const rise = lastV - minV;
      const lowMs = times[lastIdx] - times[lowStartIdx];
      const intervalMs = times[lastIdx] - lastEndT;
      const rising = lastIdx === 0 || lastV >= canon[lastIdx - 1] - 1e-6;
      if (span > 1e-6 && rise / span >= endPartial && (rising || lastV >= highFrac * 0.85)
        && lowMs >= minPhaseMs && intervalMs >= minIntervalMs) {
        cycles.push({
          startIdx, lowIdx: lowStartIdx, endIdx: lastIdx,
          partialStart: startPartial, partialEnd: true,
        });
      }
    }
    return cycles;
  }

  function scanRefCyclesFromRaw(smooth, times, rr, dir, scanInput) {
    const scan = normalizeRefScan(scanInput);
    const canon = canonicalizeRefSeries(smooth, rr, dir);
    return { scan, canon, cycles: scanRefCyclesNormalized(canon, times, scan) };
  }

  function buildRefTemplate(canon, cycles) {
    if (!Array.isArray(cycles) || !cycles.length) return null;
    // Для шаблона берём полные циклы; обрезанный край видео не должен
    // растягивать форму повтора. Если полных нет — хотя бы не финальный обрез.
    let source = cycles.filter((c) => !c.partialStart && !c.partialEnd);
    if (!source.length) source = cycles.filter((c) => !c.partialEnd);
    if (!source.length) source = cycles;
    const mats = source.map((c) => resampleRefSegment(canon, c.startIdx, c.endIdx, REF_TEMPLATE_LEN, 0, 1));
    const template = [];
    for (let k = 0; k < REF_TEMPLATE_LEN; k += 1) {
      const vals = mats.map((m) => m[k]).sort((a, b) => a - b);
      template.push(round3(refQuantile(vals, 0.5)));
    }
    return template;
  }

  function fallbackRefTemplate(canon) {
    let minIdx = 0;
    let maxIdx = 0;
    for (let i = 1; i < canon.length; i += 1) {
      if (canon[i] < canon[minIdx]) minIdx = i;
      if (canon[i] > canon[maxIdx]) maxIdx = i;
    }
    const halfLen = REF_TEMPLATE_LEN / 2 + 1;
    const half = minIdx < maxIdx
      ? resampleRefSegment(canon, minIdx, maxIdx, halfLen, 0, 1).reverse()
      : resampleRefSegment(canon, maxIdx, minIdx, halfLen, 0, 1);
    return half.concat(half.slice(1, REF_TEMPLATE_LEN - halfLen + 1).reverse());
  }

  function templateValueAt(template, t) {
    const len = template.length;
    if (!len) return 0;
    const pos = clamp(t, 0, 1) * (len - 1);
    const i0 = Math.floor(pos);
    const i1 = Math.min(len - 1, i0 + 1);
    const frac = pos - i0;
    return template[i0] + (template[i1] - template[i0]) * frac;
  }

  // Неполный повтор на краю видео (начали спуск до старта записи или
  // обрезали возврат) короче полного шаблона. Чтобы честно сравнить форму,
  // берём из шаблона только тот участок фазы, который попал в кадр.
  function partialTemplateBounds(template, cycle, canon) {
    const len = template.length;
    const midT = 0.5;
    const bottom = templateValueAt(template, midT);
    let a = 0;
    let b = 1;
    if (cycle.partialStart) {
      const v0 = canon[cycle.startIdx];
      const top = template[0];
      if (v0 >= top) a = 0;
      else if (v0 <= bottom) a = midT;
      else {
        let prevT = 0;
        let prevV = top;
        const lastK = Math.floor((len - 1) / 2);
        for (let k = 1; k <= lastK; k += 1) {
          const t = k / (len - 1);
          const val = templateValueAt(template, t);
          if (val <= v0) {
            a = prevV === val ? t : prevT + (t - prevT) * ((prevV - v0) / (prevV - val));
            break;
          }
          prevT = t;
          prevV = val;
        }
        a = clamp(a, 0, midT);
      }
    }
    if (cycle.partialEnd) {
      const v1 = canon[cycle.endIdx];
      const top = template[len - 1];
      if (v1 >= top) b = 1;
      else if (v1 <= bottom) b = midT;
      else {
        let prevT = midT;
        let prevV = bottom;
        for (let k = Math.floor((len - 1) / 2) + 1; k < len; k += 1) {
          const t = k / (len - 1);
          const val = templateValueAt(template, t);
          if (val >= v1) {
            b = prevV === val ? t : prevT + (t - prevT) * ((v1 - prevV) / (val - prevV));
            break;
          }
          prevT = t;
          prevV = val;
        }
        b = clamp(b, midT, 1);
      }
    }
    if (!(b > a + 0.08)) return { a: 0, b: 1 };
    return { a, b };
  }

  function templateForRefCycle(template, cycle, canon) {
    if (!cycle.partialStart && !cycle.partialEnd) return template;
    const { a, b } = partialTemplateBounds(template, cycle, canon);
    const out = [];
    for (let k = 0; k < REF_TEMPLATE_LEN; k += 1) {
      out.push(templateValueAt(template, a + ((b - a) * k) / (REF_TEMPLATE_LEN - 1)));
    }
    return out;
  }

  function refCv(values) {
    if (!Array.isArray(values) || values.length < 2) return null;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    if (!(mean > 1e-9)) return null;
    const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
    return Math.sqrt(variance) / mean;
  }

  // Оценка того, насколько найденные циклы похожи на настоящие повторы:
  // среднее и «худшее» совпадение с шаблоном, ровность темпа и амплитуд.
  // По ней ИИ выбирает канал и чувствительность, а не по одному размаху.
  // Циклы, форма которых не совпала с общей (случайный шум, ложный подъём),
  // отбрасываются: иначе они попадают в число повторов эталона.
  function evaluateRefCycles(canon, times, cycles) {
    if (!Array.isArray(cycles) || !cycles.length) return null;
    let template = buildRefTemplate(canon, cycles);
    if (!template) return null;
    const scoreOne = (c, tpl) => {
      const seg = resampleRefSegment(canon, c.startIdx, c.endIdx, REF_TEMPLATE_LEN, 0, 1);
      return pearsonRef(seg, templateForRefCycle(tpl, c, canon));
    };
    const allSims = cycles.map((c) => scoreOne(c, template));
    const passIdx = [];
    for (let i = 0; i < cycles.length; i += 1) {
      if (allSims[i] >= REF_MATCH_MIN) passIdx.push(i);
    }
    if (!passIdx.length) return null;
    let kept = passIdx.map((i) => cycles[i]);
    let sims = passIdx.map((i) => allSims[i]);
    let rejected = cycles.length - kept.length;
    if (rejected > 0) {
      const tpl2 = buildRefTemplate(canon, kept);
      if (tpl2) {
        template = tpl2;
        const sims2 = kept.map((c) => scoreOne(c, template));
        const keep2 = [];
        for (let i = 0; i < kept.length; i += 1) {
          if (sims2[i] >= REF_MATCH_MIN) keep2.push(i);
        }
        if (keep2.length) {
          kept = keep2.map((i) => kept[i]);
          sims = keep2.map((i) => sims2[i]);
        }
        rejected = cycles.length - kept.length;
      }
    }
    const sorted = sims.slice().sort((x, y) => x - y);
    const mean = sims.reduce((a, b) => a + b, 0) / sims.length;
    const ends = kept.map((c) => times[c.endIdx]);
    const gaps = [];
    for (let i = 1; i < ends.length; i += 1) gaps.push(ends[i] - ends[i - 1]);
    const full = kept.filter((c) => !c.partialStart && !c.partialEnd);
    const durs = full.map((c) => times[c.endIdx] - times[c.startIdx]);
    return {
      template,
      sims,
      mean,
      q25: refQuantile(sorted, 0.25),
      min: sorted[0],
      gapCv: refCv(gaps),
      durCv: refCv(durs),
      partials: kept.length - full.length,
      fullCount: full.length,
      cycles: kept,
      rejected,
    };
  }

  // Применяет готовые настройки детектора (шаблон, исходное положение и
  // чувствительность) к уже сглаженному плотному ряду канала — ровно так же,
  // как профиль учителя применяется к видео ученика. Через эту функцию идут
  // и подсчёт у ученика, и проверка кандидатов при калибровке под число
  // учителя, поэтому achieved/exact в профиле совпадают с реальным подсчётом.
  function applyRefDetector(dense, templateInput, dirInput, scanInput) {
    const dir = dirInput === 'low' ? 'low' : 'high';
    const scan = normalizeRefScan(scanInput);
    const template = Array.isArray(templateInput) ? templateInput.map(Number) : [];
    const rr = refRobustRange(dense.smooth);
    const canon = canonicalizeRefSeries(dense.smooth, rr, dir);
    const rawCycles = scanRefCyclesNormalized(canon, dense.times, scan);
    const cycles = [];
    const sims = [];
    const reps = [];
    for (const c of rawCycles) {
      const seg = resampleRefSegment(canon, c.startIdx, c.endIdx, REF_TEMPLATE_LEN, 0, 1);
      const tpl = templateForRefCycle(template, c, canon);
      const sim = pearsonRef(seg, tpl);
      sims.push(sim);
      if (sim >= REF_MATCH_MIN) {
        cycles.push(c);
        reps.push(round2(dense.times[c.endIdx] / 1000));
      }
    }
    return {
      rr,
      canon,
      scan,
      dir,
      rawCycles,
      cycles,
      sims,
      reps,
      count: cycles.length,
      rejected: rawCycles.length - cycles.length,
      candidate: rawCycles.length,
      simMean: sims.length ? sims.reduce((a, b) => a + b, 0) / sims.length : null,
    };
  }

  function refScanDeviation(scan) {
    return Math.abs(scan.lowFrac - REF_SCAN_DEFAULTS.lowFrac)
      + Math.abs(scan.highFrac - REF_SCAN_DEFAULTS.highFrac)
      + Math.abs(scan.minIntervalMs - REF_SCAN_DEFAULTS.minIntervalMs) / 1000
      + Math.abs(scan.minPhaseMs - REF_SCAN_DEFAULTS.minPhaseMs) / 1000;
  }

  function scoreRefFit(cycles, q, scan, extra = {}) {
    const n = cycles.length;
    if (!n || !q) return -Infinity;
    // Шаблон из одного-двух повторов менее надёжен: поджимаем оценку к 0.5,
    // чтобы канал с парой случайных совпадений не обошёл ровную серию.
    const shrink = 2;
    const adjMean = (q.mean * n + 0.5 * shrink) / (n + shrink);
    const adjQ25 = (q.q25 * n + 0.35 * shrink) / (n + shrink);
    let score = adjMean * 2.4 + adjQ25 * 1.8 + Math.max(-0.2, q.min) * 0.4;
    if (q.gapCv != null) score -= Math.min(q.gapCv, 1.5) * (extra.calibrating ? 1.7 : 1.3);
    if (q.durCv != null) score -= Math.min(q.durCv, 1.5) * 0.8;
    score -= q.partials * 0.2;
    // При калибровке под число учителя сильнее штрафуем уход от штатной
    // чувствительности: подгонка порогов «в упор» под один ряд ловит шум и
    // даёт лишний/потерянный повтор при повторном анализе того же видео.
    score -= refScanDeviation(scan) * (extra.calibrating ? 3 : 1.2);
    score += Math.min(n, 12) * 0.05;
    if (extra.channelScore != null) score += Math.min(extra.channelScore, 10) * 0.015;
    if (extra.channelPreferred) score += 0.1;
    if (extra.dirPreferred) score += extra.dirPreferredBonus != null ? extra.dirPreferredBonus : 0.06;
    return score;
  }

  // Все варианты чувствительности детектора: сначала штатный, затем сетка.
  function listRefScans(baseScan, useGrid) {
    const base = normalizeRefScan(baseScan);
    const list = [base];
    if (!useGrid) return list;
    const seen = new Set([`${round3(base.lowFrac)}|${round3(base.highFrac)}|${base.minIntervalMs}|${base.minPhaseMs}`]);
    for (const lowFrac of REF_SCAN_GRID.lowFrac) {
      for (const highFrac of REF_SCAN_GRID.highFrac) {
        if (highFrac - lowFrac < 0.12 - 1e-9) continue;
        for (const minIntervalMs of REF_SCAN_GRID.minIntervalMs) {
          const key = `${round3(lowFrac)}|${round3(highFrac)}|${minIntervalMs}|${base.minPhaseMs}`;
          if (seen.has(key)) continue;
          seen.add(key);
          list.push(normalizeRefScan({ ...base, lowFrac, highFrac, minIntervalMs }));
        }
      }
    }
    return list;
  }

  // Насколько серия повторов заслуживает доверия как настоящая, а не как
  // подгонка порогов под шум.
  function isCredibleRefFit(q, cycles) {
    if (!q || !Array.isArray(cycles) || !cycles.length) return false;
    if (q.mean < 0.6 || q.q25 < 0.46) return false;
    const n = cycles.length;
    if (n >= 4 && q.gapCv != null && q.gapCv > 0.65) return false;
    if (n >= 4 && q.durCv != null && q.durCv > 0.75) return false;
    if (q.partials > Math.max(2, Math.floor(n * 0.25))) return false;
    return true;
  }

  // Вес голоса канала в общем голосовании: качество серии, её длина и
  // покрытие канала. Короткие серии из 1–2 повторов почти не влияют на итог:
  // по двум одинаковым буграм легко получить красивую корреляцию случайно.
  function refVoteWeight(opt) {
    if (!opt || !opt.q || !opt.cycles.length) return 0;
    const n = opt.cycles.length;
    const rel = (n / (n + 4)) * Math.min(1, n / 3);
    const partialFactor = Math.max(0.4, 1 - 0.12 * (opt.q.partials || 0));
    const fit = Math.max(0.2, opt.fit + 0.6);
    return fit * fit * rel * partialFactor * (0.55 + 0.45 * opt.cov);
  }

  function buildRefOptions(candidates, scans) {
    const options = [];
    for (const cand of candidates) {
      const restDir = detectRefDirection(cand.dense.smooth, cand.rr);
      const canonByDir = {
        high: canonicalizeRefSeries(cand.dense.smooth, cand.rr, 'high'),
        low: canonicalizeRefSeries(cand.dense.smooth, cand.rr, 'low'),
      };
      for (const dir of ['high', 'low']) {
        const canon = canonByDir[dir];
        for (const scan of scans) {
          const rawCycles = scanRefCyclesNormalized(canon, cand.dense.times, scan);
          if (!rawCycles.length) continue;
          const q = evaluateRefCycles(canon, cand.dense.times, rawCycles);
          if (!q || !q.cycles.length) continue;
          const isRest = dir === restDir;
          const fit = scoreRefFit(q.cycles, q, scan, {
            channelScore: cand.score,
            dirPreferred: isRest,
          });
          options.push({
            cand,
            channel: cand.ch.key,
            dir,
            restDir,
            isRest,
            canon,
            scan,
            cycles: q.cycles,
            rawCount: rawCycles.length,
            q,
            fit,
            cov: cand.coverage,
            credible: isCredibleRefFit(q, q.cycles),
          });
        }
      }
    }
    return options;
  }

  // По каждому каналу — один голос: лучший вариант (из двух направлений и
  // чувствительностей). Направление «покой сверху» получает небольшой бонус,
  // чтобы при почти равном совпадении выбрать физически правильное.
  function pickChannelVotes(options) {
    const byChannel = new Map();
    for (const opt of options) {
      if (!opt.credible) continue;
      const eff = opt.fit + (opt.isRest ? 0.08 : 0);
      const cur = byChannel.get(opt.channel);
      if (!cur || eff > cur.eff) byChannel.set(opt.channel, { opt, eff });
    }
    return Array.from(byChannel.values()).map((v) => v.opt);
  }

  function consensusRefCount(options) {
    const votes = new Map();
    for (const opt of pickChannelVotes(options)) {
      const n = opt.cycles.length;
      const w = refVoteWeight(opt);
      let v = votes.get(n);
      if (!v) {
        v = { count: n, weight: 0, channels: 0, options: [] };
        votes.set(n, v);
      }
      v.weight += w;
      v.channels += 1;
      v.options.push(opt);
    }
    if (!votes.size) return null;
    const list = Array.from(votes.values()).sort((a, b) => {
      if (Math.abs(b.weight - a.weight) > 1e-9) return b.weight - a.weight;
      if (b.channels !== a.channels) return b.channels - a.channels;
      return b.count - a.count;
    });
    return list[0];
  }

  // Автовыбор канала, направления и чувствительности для нового
  // видео-эталона. Сначала пробуем штатную чувствительность: у большинства
  // роликов она уже даёт правильные повторы. Каждый канал голосует за своё
  // число повторов, побеждает число с наибольшей суммарной уверенностью.
  // Сетку порогов подключаем только если штатный режим не нашёл ничего
  // правдоподобного (например, очень неглубокие или быстрые повторы).
  function chooseReferenceSegmentation(candidates) {
    const defScan = normalizeRefScan(REF_SCAN_DEFAULTS);
    let options = buildRefOptions(candidates, [defScan]);
    let consensus = consensusRefCount(options);
    const weak = !consensus || consensus.weight < 1.5;
    if (weak) {
      const gridOptions = buildRefOptions(candidates, listRefScans(defScan, true));
      const gridConsensus = consensusRefCount(gridOptions);
      if (gridConsensus && (!consensus || gridConsensus.weight > consensus.weight * 1.15 + 0.4)) {
        options = gridOptions;
        consensus = gridConsensus;
      }
    }
    if (consensus) {
      let pool = options.filter((o) => o.cycles.length === consensus.count && o.credible);
      if (!pool.length) pool = options.filter((o) => o.cycles.length === consensus.count);
      if (!pool.length) pool = consensus.options;
      pool.sort((a, b) => {
        const sa = a.fit + (a.isRest ? 0.05 : 0);
        const sb = b.fit + (b.isRest ? 0.05 : 0);
        return sb - sa;
      });
      const best = pool[0];
      return { ...best, score: best.fit, consensus };
    }
    // Ни один канал не дал полного цикла: оставляем самый выраженный канал,
    // шаблон достроим зеркалированием одной фазы.
    let top = null;
    for (const cand of candidates) {
      if (!top || cand.score > top.score) top = cand;
    }
    const dir = detectRefDirection(top.dense.smooth, top.rr);
    const canon = canonicalizeRefSeries(top.dense.smooth, top.rr, dir);
    return {
      cand: top,
      channel: top.ch.key,
      dir,
      restDir: dir,
      isRest: true,
      canon,
      scan: defScan,
      cycles: [],
      q: null,
      fit: -Infinity,
      score: -Infinity,
      cov: top.coverage,
      consensus: null,
    };
  }

  function fillRefGaps(values) {
    const out = values.slice();
    const valid = [];
    for (let i = 0; i < out.length; i += 1) {
      if (Number.isFinite(out[i])) valid.push(i);
    }
    if (!valid.length) return out;
    let cursor = 0;
    for (let i = 0; i < out.length; i += 1) {
      if (Number.isFinite(out[i])) { cursor = i; continue; }
      while (cursor < valid.length - 1 && valid[cursor + 1] < i) cursor += 1;
      const a = valid[Math.max(0, cursor)];
      const b = valid[Math.min(valid.length - 1, cursor + 1)];
      if (a === b) out[i] = Number.isFinite(out[a]) ? out[a] : null;
      else out[i] = out[a] + ((out[b] - out[a]) * (i - a)) / (b - a);
    }
    return out.map((v) => (Number.isFinite(v) ? v : 0));
  }

  function buildRefCandidatesFromSamples(samples) {
    const totalFrames = samples.length;
    const list = [];
    for (const ch of REF_CHANNELS) {
      const dense = densifyRefSeries(samples, ch.key);
      if (!dense) continue;
      const coverage = totalFrames ? dense.validCount / totalFrames : 0;
      if (coverage < 0.2) continue;
      const rr = refRobustRange(dense.smooth);
      if (!(rr.range > 1e-6) || rr.range < ch.threshold * 0.4) continue;
      list.push({ ch, dense, rr, coverage, score: rr.range / ch.threshold });
    }
    return list;
  }

  function buildRefCandidatesFromSeries(series) {
    if (!series || typeof series !== 'object') return [];
    if (!Array.isArray(series.timesMs) || series.timesMs.length < 2) return [];
    if (!series.channels || typeof series.channels !== 'object') return [];
    const times = series.timesMs.map(Number);
    if (!times.every(Number.isFinite)) return [];
    const list = [];
    for (const ch of REF_CHANNELS) {
      const raw = series.channels[ch.key];
      const arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.values) ? raw.values : null);
      if (!arr || arr.length !== times.length) continue;
      const values = arr.map((v) => (v == null || v === '' ? NaN : Number(v)));
      const validCount = values.filter(Number.isFinite).length;
      if (validCount < 2 || validCount / times.length < 0.2) continue;
      const smooth = fillRefGaps(values);
      const rr = refRobustRange(smooth);
      if (!(rr.range > 1e-6) || rr.range < ch.threshold * 0.4) continue;
      const coverage = raw && Number.isFinite(Number(raw.coverage))
        ? clamp(Number(raw.coverage), 0, 1)
        : validCount / times.length;
      list.push({
        ch,
        dense: { smooth, times, validCount },
        rr,
        coverage,
        score: rr.range / ch.threshold,
      });
    }
    return list;
  }

  // Проверка компактного сигнала позы ученика (тот же формат, что refSeries
  // эталона). Чужие/битые поля отбрасываем, чтобы сервер и профиль не приняли
  // мусор; полностью пустой сигнал → null.
  function sanitizeRefSeriesInput(value) {
    let obj = value;
    if (typeof value === 'string') {
      try { obj = JSON.parse(value); } catch (err) { return null; }
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    if (!Array.isArray(obj.timesMs) || obj.timesMs.length < 2
      || obj.timesMs.length > REF_MAX_SERIES_POINTS) return null;
    const times = obj.timesMs.map(Number);
    if (!times.every(Number.isFinite)) return null;
    for (let i = 1; i < times.length; i += 1) {
      if (!(times[i] > times[i - 1])) return null;
    }
    if (!obj.channels || typeof obj.channels !== 'object' || Array.isArray(obj.channels)) return null;
    const channels = {};
    let any = false;
    for (const ch of REF_CHANNELS) {
      const raw = obj.channels[ch.key];
      const arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.values) ? raw.values : null);
      if (!arr || arr.length !== times.length) continue;
      const values = [];
      let valid = 0;
      let ok = true;
      for (const v of arr) {
        if (v === null || v === undefined || v === '') { values.push(null); continue; }
        const num = Number(v);
        if (!Number.isFinite(num)) { ok = false; break; }
        values.push(round3(num));
        valid += 1;
      }
      if (!ok || valid < 2) continue;
      const rawCov = !Array.isArray(raw) && raw && Number.isFinite(Number(raw.coverage))
        ? clamp(Number(raw.coverage), 0, 1) : null;
      channels[ch.key] = {
        values,
        coverage: round2(rawCov == null ? valid / times.length : rawCov),
      };
      any = true;
    }
    if (!any) return null;
    return { v: 1, timesMs: times.map((t) => round2(t)), channels };
  }

  function refCandidatesMap(series) {
    const list = buildRefCandidatesFromSeries(series);
    const map = {};
    for (const cand of list) map[cand.ch.key] = cand;
    return { list, map };
  }

  // Подбор порогов детектора под число повторов, которое указал учитель:
  // перебираем каналы, исходное положение и чувствительность, пока на
  // видео-эталоне не получится ровно столько повторов. Именно эти настройки
  // затем применяются к видео ученика.
  // Прежние канал/направление не тянем как приоритет: они могли быть
  // подогнаны под ошибочное число. Ориентируемся на физически правильное
  // исходное положение (isRest) и минимальную правку штатной чувствительности;
  // число повторов проверяем тем же способом, каким его считает ученик.
  function calibrateRefCandidates(candidates, targetReps, opts = {}) {
    if (!candidates || !candidates.length) return null;
    const base = normalizeRefScan(opts.baseScan || REF_SCAN_DEFAULTS);
    let exactCredible = null;
    let exactAny = null;
    let bestFit = null;
    let bestCredible = null;
    const scans = listRefScans(base, true);
    for (const cand of candidates) {
      const restDir = detectRefDirection(cand.dense.smooth, cand.rr);
      for (const dir of ['high', 'low']) {
        const canon = canonicalizeRefSeries(cand.dense.smooth, cand.rr, dir);
        const isRest = dir === restDir;
        for (const scan of scans) {
          const rawCycles = scanRefCyclesNormalized(canon, cand.dense.times, scan);
          if (!rawCycles.length) continue;
          const q = evaluateRefCycles(canon, cand.dense.times, rawCycles);
          if (!q || !q.cycles.length) continue;
          const applied = applyRefDetector(cand.dense, q.template, dir, scan);
          const count = applied.count;
          const fit = scoreRefFit(q.cycles, q, scan, {
            channelScore: cand.score,
            dirPreferred: isRest,
            dirPreferredBonus: 0.08,
            calibrating: true,
          });
          const entry = {
            cand,
            channel: cand.ch.key,
            dir,
            isRest,
            canon,
            scan,
            cycles: applied.cycles,
            q,
            fit,
            count,
            credible: count > 0 && count === q.cycles.length
              && isCredibleRefFit(q, applied.cycles),
          };
          if (!bestFit || fit > bestFit.fit) bestFit = entry;
          if (entry.credible && (!bestCredible || fit > bestCredible.fit)) bestCredible = entry;
          if (entry.count === targetReps) {
            if (!exactAny || fit > exactAny.fit) exactAny = entry;
            if (entry.credible && (!exactCredible || fit > exactCredible.fit)) exactCredible = entry;
          }
        }
      }
    }
    if (!bestFit) return null;
    return { exactCredible, exactAny, bestFit, bestCredible };
  }

  function buildRefSeriesPayload(samples, candidates) {
    const n = samples.length;
    if (!n) return null;
    const idxs = [];
    if (n <= REF_MAX_SERIES_POINTS) {
      for (let i = 0; i < n; i += 1) idxs.push(i);
    } else {
      for (let k = 0; k < REF_MAX_SERIES_POINTS; k += 1) {
        idxs.push(Math.round((k * (n - 1)) / (REF_MAX_SERIES_POINTS - 1)));
      }
    }
    const timesMs = idxs.map((i) => round2(samples[i].tMs));
    const channels = {};
    for (const cand of candidates) {
      channels[cand.ch.key] = {
        values: idxs.map((i) => round3(cand.dense.smooth[i])),
        coverage: round2(cand.coverage),
      };
    }
    return { v: 1, timesMs, channels };
  }

  // Один вариант настроек детектора: канал, исходное положение и
  // чувствительность. Кроме основного эталона учителя проверяем, сколько
  // повторов он насчитывает на принятых учителем видео учеников.
  function buildRefConfigEntry(cand, dir, scan, isRest, q, applied) {
    const fit = scoreRefFit(q.cycles, q, scan, {
      channelScore: cand.score,
      dirPreferred: isRest,
      dirPreferredBonus: 0.08,
      calibrating: true,
    });
    return {
      cand,
      channel: cand.ch.key,
      channelLabel: cand.ch.label,
      threshold: cand.ch.threshold,
      dir,
      isRest,
      scan,
      q,
      cycles: applied.cycles,
      fit,
      count: applied.count,
      credible: applied.count > 0 && applied.count === q.cycles.length
        && isCredibleRefFit(q, applied.cycles),
      learnedEvaluated: false,
      learnedCounts: [],
      learnedSat: 0,
      learnedSim: 0,
    };
  }

  function buildRefConfigEntries(candidates, learnedItems, baseScan, target) {
    const scans = listRefScans(baseScan || REF_SCAN_DEFAULTS, true);
    const learnedCands = (learnedItems || []).map((item) => ({
      reps: Math.round(Number(item.reps) || 0),
      ...refCandidatesMap(item.series),
    }));
    const entries = [];
    for (const cand of candidates) {
      const restDir = detectRefDirection(cand.dense.smooth, cand.rr);
      for (const dir of ['high', 'low']) {
        const canon = canonicalizeRefSeries(cand.dense.smooth, cand.rr, dir);
        const isRest = dir === restDir;
        for (const scan of scans) {
          const rawCycles = scanRefCyclesNormalized(canon, cand.dense.times, scan);
          if (!rawCycles.length) continue;
          const q = evaluateRefCycles(canon, cand.dense.times, rawCycles);
          if (!q || !q.cycles.length) continue;
          const applied = applyRefDetector(cand.dense, q.template, dir, scan);
          const entry = buildRefConfigEntry(cand, dir, scan, isRest, q, applied);
          // Примеры учеников проверяем только на настройках, которые уже дают
          // число учителя на эталоне: остальные всё равно не будут выбраны.
          if (learnedCands.length && applied.count === target) {
            entry.learnedEvaluated = true;
            for (const lc of learnedCands) {
              const lcand = lc.map[entry.channel];
              if (!lcand) {
                entry.learnedCounts.push(null);
                continue;
              }
              const la = applyRefDetector(lcand.dense, q.template, dir, scan);
              const sat = la.count === lc.reps;
              entry.learnedCounts.push({ count: la.count, sat, simMean: la.simMean });
              if (sat) {
                entry.learnedSat += 1;
                entry.learnedSim += Number.isFinite(la.simMean) ? la.simMean : 0;
              }
            }
          }
          entries.push(entry);
        }
      }
    }
    return { entries, learnedCands };
  }

  function pickRefConfig(entries, target, learnedTotal) {
    if (!entries || !entries.length) return null;
    let exactCredible = null;
    let exactAny = null;
    let bestFit = null;
    let bestCredible = null;
    for (const e of entries) {
      if (!bestFit || e.fit > bestFit.fit) bestFit = e;
      if (e.credible && (!bestCredible || e.fit > bestCredible.fit)) bestCredible = e;
      if (e.count === target) {
        if (!exactAny || e.fit > exactAny.fit) exactAny = e;
        if (e.credible && (!exactCredible || e.fit > exactCredible.fit)) exactCredible = e;
      }
    }
    if (!learnedTotal) {
      // Прежнее поведение без примеров учеников.
      let chosen = exactCredible || exactAny || bestCredible || bestFit;
      const exact = chosen.count === target;
      // Пороги, натянутые на число учителя, могут поймать шум вместо реальных
      // повторов. Если точное попадание вышло некрасивым, а естественная серия
      // заметно надёжнее — сохраняем число учителя для показа, но считаем по
      // проверенной серии (в calibrated.exact будет false).
      if (exact && !chosen.credible && bestCredible && bestCredible.count !== target
        && bestCredible.fit > chosen.fit + 0.25) {
        return { chosen: bestCredible, exact: false };
      }
      return { chosen, exact };
    }
    const combined = (e) => e.fit + e.learnedSim * 0.15;
    const pickBest = (list) => list.reduce((best, e) => (
      !best || combined(e) > combined(best) + 1e-9 ? e : best
    ), null);
    const exactEntries = entries.filter((e) => e.count === target && e.learnedEvaluated);
    const allSat = exactEntries.filter((e) => e.learnedSat === learnedTotal);
    let chosen = null;
    if (allSat.length) {
      // Настройки, которые совпали и с эталоном учителя, и со всеми
      // принятыми ответами учеников: среди надёжных выбираем самый ровный.
      const cred = allSat.filter((e) => e.credible);
      chosen = pickBest(cred.length ? cred : allSat);
    } else if (exactEntries.length) {
      chosen = exactEntries.reduce((best, e) => {
        if (!best) return e;
        if (e.learnedSat !== best.learnedSat) return e.learnedSat > best.learnedSat ? e : best;
        if (e.credible !== best.credible) return e.credible ? e : best;
        return combined(e) > combined(best) + 1e-9 ? e : best;
      }, null);
    }
    if (!chosen) {
      chosen = exactCredible || exactAny || bestCredible || bestFit;
      return { chosen, exact: chosen.count === target };
    }
    const exact = chosen.count === target;
    // Если совпавших примеров нет, действует прежнее правило про некрасивую
    // подгонку; когда примеры учеников совпали — это и есть цель дообучения.
    if (exact && !chosen.credible && !chosen.learnedSat && bestCredible && bestCredible.count !== target
      && bestCredible.fit > chosen.fit + 0.25) {
      return { chosen: bestCredible, exact: false };
    }
    return { chosen, exact };
  }

  function applyRefConfigToProfile(profile, base, chosen, target) {
    const canon = canonicalizeRefSeries(chosen.cand.dense.smooth, chosen.cand.rr, chosen.dir);
    const template = chosen.q && chosen.q.template
      ? chosen.q.template
      : (buildRefTemplate(canon, chosen.cycles) || profile.template.map(Number));
    const ch = chosen.cand.ch;
    const rr = chosen.cand.rr;
    // achieved — сколько повторов реально насчитает ученический путь
    // (applyRefDetector) с этими шаблоном, направлением и чувствительностью.
    const achieved = chosen.count;
    const out = {
      ...base,
      channel: ch.key,
      channelLabel: ch.label,
      threshold: ch.threshold,
      range: [round2(rr.lo), round2(rr.hi)],
      template: template.map(round3),
      dir: chosen.dir,
      scan: normalizeRefScan(chosen.scan),
      calibrated: {
        target, achieved, exact: achieved === target, credible: Boolean(chosen.credible),
      },
      refSeries: profile.refSeries,
    };
    if (Array.isArray(profile.learned) && profile.learned.length) out.learned = profile.learned;
    return out;
  }

  // Пересобрать профиль под новое число повторов от учителя, используя
  // сохранённый компактный сигнал эталона и принятые учителем ответы учеников
  // (если они уже есть в профиле). Возвращает null, если сигнала эталона нет
  // (старый профиль) — тогда сервер просто обновит число.
  function recalibrateReferenceProfile(profile, targetReps) {
    if (!isValidReferenceProfile(profile)) return null;
    const target = Number(targetReps);
    const hasTarget = targetReps !== null && targetReps !== undefined && targetReps !== ''
      && typeof targetReps !== 'boolean';
    if (!hasTarget || !Number.isInteger(target) || target < 0 || target > 9999) return null;
    const aiRaw = profile.aiReps != null && Number.isFinite(Number(profile.aiReps))
      ? Math.round(Number(profile.aiReps))
      : Math.round(Number(profile.reps) || 0);
    const base = { ...profile, reps: target, aiReps: aiRaw };
    if (target <= 0) {
      return { ...base, calibrated: { target: 0, achieved: 0, exact: true, credible: true } };
    }
    const candidates = buildRefCandidatesFromSeries(profile.refSeries);
    if (!candidates.length) return null;
    const learned = Array.isArray(profile.learned) ? profile.learned : [];
    const collection = buildRefConfigEntries(candidates, learned, profile.scan || REF_SCAN_DEFAULTS, target);
    const picked = pickRefConfig(collection.entries, target, collection.learnedCands.length);
    if (!picked) return null;
    return applyRefConfigToProfile(profile, base, picked.chosen, target);
  }

  // Сколько повторов насчитает готовый детектор профиля на произвольном
  // компактном сигнале (нужно, чтобы проверить пример ученика).
  function applyProfileDetectorToSeries(profile, seriesValue) {
    const series = sanitizeRefSeriesInput(seriesValue);
    if (!series) return null;
    const { map } = refCandidatesMap(series);
    const cand = map[profile.channel];
    if (!cand) return null;
    const template = Array.isArray(profile.template) ? profile.template.map(Number) : [];
    const dir = profile.dir === 'low' ? 'low' : 'high';
    const scan = normalizeRefScan(profile.scan);
    const applied = applyRefDetector(cand.dense, template, dir, scan);
    return { count: applied.count, simMean: applied.simMean, coverage: cand.coverage };
  }

  // Дообучение эталона по ответу ученика, который принял учитель: видео
  // ученика (компактный сигнал его позы) и зачтённое число сохраняются в
  // профиле как пример. Детектор пересобирается так, чтобы он давал число
  // учителя на эталоне и принятое число на примере ученика; если подходящих
  // настроек нет, пример всё равно запоминается, а прежний детектор не
  // портится. Исходный объект профиля не меняется.
  function learnReferenceProfile(profile, seriesValue, acceptedReps) {
    if (!isValidReferenceProfile(profile)) return null;
    const repsNum = Number(acceptedReps);
    if (!Number.isInteger(repsNum) || repsNum <= 0 || repsNum > 9999) return null;
    const series = sanitizeRefSeriesInput(seriesValue);
    if (!series) return null;
    if (!profile.refSeries || !buildRefCandidatesFromSeries(profile.refSeries).length) return null;
    const base = cloneRefProfile(profile);
    base.learned = Array.isArray(base.learned) ? base.learned.slice() : [];
    base.learned.push({ reps: repsNum, series });
    if (base.learned.length > REF_MAX_LEARNED) {
      base.learned.splice(0, base.learned.length - REF_MAX_LEARNED);
    }
    const learnedList = base.learned;
    const before = applyProfileDetectorToSeries(profile, series);
    const target = Math.round(Number(profile.reps) || 0);
    const currentOnRef = applyProfileDetectorToSeries(profile, profile.refSeries);
    const currentOk = Boolean(currentOnRef) && currentOnRef.count === target
      && learnedList.every((item) => {
        const res = applyProfileDetectorToSeries(profile, item.series);
        return Boolean(res) && res.count === Math.round(Number(item.reps) || 0);
      });
    // Текущий детектор уже считает все примеры как принял учитель — настройки
    // не трогаем, только запоминаем новый пример.
    if (currentOk) {
      return {
        profile: base,
        changed: false,
        satisfied: true,
        achieved: before ? before.count : null,
        learnedCount: base.learned.length,
      };
    }
    const candidates = buildRefCandidatesFromSeries(base.refSeries);
    if (!candidates.length) return null;
    const collection = buildRefConfigEntries(candidates, learnedList, base.scan || REF_SCAN_DEFAULTS, target);
    const picked = pickRefConfig(collection.entries, target, collection.learnedCands.length);
    const chosen = picked ? picked.chosen : null;
    const newIdx = learnedList.length - 1;
    const newEval = chosen && chosen.learnedEvaluated ? chosen.learnedCounts[newIdx] : null;
    if (chosen && chosen.count === target && newEval && newEval.sat) {
      const updated = applyRefConfigToProfile(base, base, chosen, target);
      return {
        profile: updated,
        changed: true,
        satisfied: true,
        achieved: newEval.count,
        learnedCount: updated.learned.length,
      };
    }
    // Пример не удалось совместить с эталоном учителя — сохраняем его в
    // профиле, но рабочий детектор оставляем прежним.
    return {
      profile: base,
      changed: false,
      satisfied: Boolean(before && before.count === repsNum),
      achieved: before ? before.count : null,
      learnedCount: base.learned.length,
    };
  }

  function buildReferenceResult(samples, opts = {}) {
    const totalFrames = samples.length;
    const durationMs = opts.durationMs != null
      ? opts.durationMs
      : (totalFrames ? samples[totalFrames - 1].tMs : 0);
    const empty = {
      status: 'failed',
      reason: 'В видео-эталоне нет кадров для анализа',
      count: 0,
      type: 'reference',
      typeLabel: opts.label || 'Видео-эталон',
      confidence: 0.05,
      coverage: 0,
      poseCoverage: 0,
      meanVisibility: 0,
      totalFrames,
      poseFrames: 0,
      validFrames: 0,
      reps: [],
      warnings: [],
      features: null,
      profile: null,
    };
    if (!totalFrames) return empty;

    let poseFrames = 0;
    let visSum = 0;
    for (const s of samples) {
      if (s.pose) poseFrames += 1;
      visSum += clamp(s.vis || 0, 0, 1);
    }
    const poseCoverage = poseFrames / totalFrames;
    const meanVis = visSum / totalFrames;

    const warnings = [];
    if (opts.truncated && opts.maxSeconds) {
      warnings.push(`Видео длиннее ${opts.maxSeconds} с — проверены первые ${opts.maxSeconds} с.`);
    }

    const candidates = buildRefCandidatesFromSamples(samples);
    if (!candidates.length) {
      warnings.push('На видео-эталоне не видно повторяемого движения: снимайте человека целиком в кадре, крупнее и при хорошем свете.');
      if (poseCoverage < 0.2) warnings.unshift('Человек плохо распознаётся в видео-эталоне.');
      return {
        ...empty,
        reason: poseCoverage < 0.2 ? 'Человек не распознан в видео-эталоне' : 'Не удалось разобрать движение на видео-эталоне',
        poseCoverage: round2(poseCoverage),
        meanVisibility: round2(meanVis),
        poseFrames,
        warnings,
      };
    }

    const chosen = chooseReferenceSegmentation(candidates);
    const {
      cand, dir, canon, cycles, q, scan,
    } = chosen;
    const ch = cand.ch;
    const rr = cand.rr;
    const channelCoverage = cand.coverage;
    const reps = cycles.length;
    const rejectedCycles = q && q.rejected ? q.rejected : 0;
    const repTimes = cycles.map((c) => round2(cand.dense.times[c.endIdx] / 1000));
    // Шаблон всегда в каноническом виде: исходное положение — сверху (≈1),
    // рабочая фаза — снизу (≈0). Так одно и то же сравнение работает и для
    // приседаний, и для подъёмов рук/корпуса.
    const template = q && q.template ? q.template : fallbackRefTemplate(canon);

    let confidence = 0.2 + channelCoverage * 0.4 + poseCoverage * 0.15
      + clamp(meanVis, 0, 1) * 0.2 + (reps > 0 ? 0.05 : 0.02);
    if (reps === 0) confidence = Math.min(confidence, 0.6);
    if (channelCoverage < 0.5) confidence = Math.min(confidence, 0.55);
    confidence = round2(clamp(confidence, 0.05, 0.95));

    if (poseCoverage < 0.2) warnings.push('Человек плохо распознаётся в видео-эталоне.');
    if (reps === 0) warnings.push('В эталоне не видно полного повтора — ИИ будет сверять отдельные фазы движения.');
    if (rejectedCycles > 0 && reps > 0) {
      warnings.push(`Часть движений (${rejectedCycles}) не совпала с остальными повторами и не учтена.`);
    }
    if (confidence < 0.5) warnings.push('Невысокая уверенность эталона — проверяйте результат ученика внимательнее.');

    const profile = {
      v: 1,
      channel: ch.key,
      channelLabel: ch.label,
      threshold: ch.threshold,
      range: [round2(rr.lo), round2(rr.hi)],
      template: template.map(round3),
      reps,
      aiReps: reps,
      confidence,
      samples: totalFrames,
      durationMs: Math.round(durationMs),
      coverage: round2(channelCoverage),
      dir,
      scan: normalizeRefScan(scan),
      // Компактный сигнал эталона: по нему сервер пересоберёт детектор под
      // число повторов, если учитель исправит число после загрузки.
      refSeries: buildRefSeriesPayload(samples, candidates),
    };

    return {
      status: 'ok',
      reason: null,
      count: reps,
      type: 'reference',
      typeLabel: opts.label || 'Видео-эталон',
      confidence,
      coverage: round2(channelCoverage),
      poseCoverage: round2(poseCoverage),
      meanVisibility: round2(meanVis),
      totalFrames,
      poseFrames,
      validFrames: Math.round(channelCoverage * totalFrames),
      reps: repTimes,
      warnings,
      features: {
        channel: ch.key,
        channelLabel: ch.label,
        range: [round2(rr.lo), round2(rr.hi)],
        reps,
        rejected: rejectedCycles,
        consensus: chosen.consensus ? round2(chosen.consensus.weight) : null,
      },
      profile,
    };
  }

  class ReferenceProfileBuilder {
    constructor() {
      this.tracker = new RefFeatureTracker();
      this.samples = [];
      this.lastTimestampMs = -Infinity;
      this._result = null;
    }

    get count() {
      return this._result ? this._result.count : 0;
    }

    addFrame(frame = {}) {
      const tMs = Number.isFinite(frame.tMs) ? frame.tMs : Number(frame.t) * 1000;
      if (!Number.isFinite(tMs)) return false;
      const safeT = Math.max(tMs, this.lastTimestampMs + 1);
      this.lastTimestampMs = safeT;
      const feat = this.tracker.compute(frame);
      this.samples.push({ tMs: safeT, values: feat.values, vis: feat.vis, pose: feat.pose });
      return Boolean(feat.values);
    }

    finish(opts = {}) {
      const result = buildReferenceResult(this.samples, opts);
      this._result = result;
      return result;
    }
  }

  class ReferenceRepCounter {
    constructor(profile) {
      if (!isValidReferenceProfile(profile)) throw new Error('Invalid reference profile');
      // Готовый эталон только читается: подсчёт видео ученика не меняет
      // профиль. Дообучение идёт отдельно и только по решению учителя
      // (learnReferenceProfile), поэтому счётчик работает с копией профиля.
      this.profile = cloneRefProfile(profile);
      this.channel = REF_CHANNEL_BY_KEY[this.profile.channel];
      this.tracker = new RefFeatureTracker();
      this.samples = [];
      this.totalFrames = 0;
      this.poseFrames = 0;
      this.validFrames = 0;
      this.visSum = 0;
      this.scaleSum = 0;
      this.scaleFrames = 0;
      this.lastTimestampMs = -Infinity;
      this._result = null;
    }

    get count() {
      return this._result ? this._result.count : 0;
    }

    addFrame(frame = {}) {
      this.totalFrames += 1;
      const tMs = Number.isFinite(frame.tMs) ? frame.tMs : Number(frame.t) * 1000;
      if (!Number.isFinite(tMs)) return false;
      const safeT = Math.max(tMs, this.lastTimestampMs + 1);
      this.lastTimestampMs = safeT;

      const normPts = toPoints(frame.landmarks, frame.aspect);
      if (normPts) {
        if (basicPoseVisible(normPts)) this.poseFrames += 1;
        const nShoulder = midpoint(normPts, LM.L_SHOULDER, LM.R_SHOULDER);
        const nHip = midpoint(normPts, LM.L_HIP, LM.R_HIP);
        if (nShoulder && nHip) {
          const torsoNorm = dist3(nShoulder, nHip);
          if (torsoNorm > 1e-4 && torsoNorm < 1.5) {
            this.scaleSum += torsoNorm;
            this.scaleFrames += 1;
          }
        }
      }
      const feat = normPts ? this.tracker.compute(frame) : { values: null, vis: 0, pose: false };
      this.samples.push({ tMs: safeT, values: feat.values, vis: feat.vis, pose: feat.pose });
      const value = feat.values ? feat.values[this.profile.channel] : null;
      if (!Number.isFinite(value)) return false;
      this.validFrames += 1;
      this.visSum += clamp(feat.vis, 0, 1);
      return true;
    }

    finish(opts = {}) {
      const total = this.totalFrames;
      const coverage = total ? this.validFrames / total : 0;
      const poseCoverage = total ? this.poseFrames / total : 0;
      const meanVisibility = this.validFrames ? this.visSum / this.validFrames : 0;
      const personScale = this.scaleFrames ? this.scaleSum / this.scaleFrames : null;
      const ch = this.channel;
      const profile = this.profile;
      const template = profile.template.map(Number);
      const refRange = Math.max(1e-6, Number(profile.range[1]) - Number(profile.range[0]));
      const refConf = profile.confidence != null && Number.isFinite(Number(profile.confidence))
        ? clamp(Number(profile.confidence), 0, 1) : 0.7;
      const warnings = [];
      if (opts.truncated && opts.maxSeconds) {
        warnings.push(`Видео длиннее ${opts.maxSeconds} с — проверены первые ${opts.maxSeconds} с.`);
      }

      const dense = coverage >= 0.15 ? densifyRefSeries(this.samples, profile.channel) : null;
      let rr = null;
      let amplitudeRatio = null;
      let ampOk = false;
      const minAmp = Math.max(ch.threshold * 0.8, refRange * 0.35);
      if (dense) {
        rr = refRobustRange(dense.smooth);
        amplitudeRatio = rr.range / refRange;
        ampOk = rr.range >= minAmp;
      }

      let count = 0;
      let simMean = null;
      let rejected = 0;
      let candidate = 0;
      const reps = [];
      // Старые профили (без dir/scan) хранят шаблон в исходном, не
      // каноническом виде — для них оставляем прежний путь подсчёта.
      const legacyProfile = profile.dir == null && profile.scan == null;
      if (dense && ampOk) {
        let cycles;
        const sims = [];
        if (legacyProfile) {
          const lowT = rr.lo + rr.range * 0.32;
          const highT = rr.lo + rr.range * 0.68;
          cycles = scanRefCycles(dense.smooth, dense.times, {
            lowT, highT, minLowMs: 80, minIntervalMs: 260,
          });
          for (const c of cycles) {
            const seg = resampleRefSegment(dense.smooth, c.startIdx, c.endIdx, REF_TEMPLATE_LEN, rr.lo, rr.hi);
            const sim = pearsonRef(seg, template);
            sims.push(sim);
            if (sim >= REF_MATCH_MIN) {
              count += 1;
              reps.push(round2(dense.times[c.endIdx] / 1000));
            } else {
              rejected += 1;
            }
          }
        } else {
          // Новый профиль: тот же канал, исходное положение и чувствительность
          // (scan), что ИИ подобрал по видео-эталону, в том числе с поправкой
          // учителя на реальное число повторов. Тот же путь подсчёта
          // (applyRefDetector), которым проверяется калибровка.
          const dir = profile.dir === 'low' ? 'low' : 'high';
          const scan = normalizeRefScan(profile.scan);
          const applied = applyRefDetector(dense, template, dir, scan);
          cycles = applied.rawCycles;
          count = applied.count;
          rejected = applied.rejected;
          candidate = applied.candidate;
          if (applied.sims.length) simMean = applied.simMean;
          for (const rep of applied.reps) reps.push(rep);
        }
        if (legacyProfile) {
          candidate = cycles.length;
          if (sims.length) simMean = sims.reduce((a, b) => a + b, 0) / sims.length;
        }
      }

      const rhythmCv = repRhythmCv(reps);
      let confidence = clamp(0.2 + coverage * 0.45 + meanVisibility * 0.2 + (count > 0 ? 0.05 : 0), 0, 0.95);
      if (personScale != null && personScale < 0.14) {
        confidence *= clamp(0.6 + (personScale / 0.14) * 0.4, 0.6, 1);
      }
      if (count >= 3 && rhythmCv != null) {
        confidence *= clamp(1.12 - rhythmCv * 0.65, 0.55, 1);
      }
      if (simMean != null) {
        confidence *= clamp(0.62 + (simMean - 0.5) * 0.75, 0.55, 1.04);
      }
      confidence *= 0.8 + refConf * 0.2;
      if (count === 0) confidence = Math.min(confidence, 0.35);
      if (coverage < 0.35) confidence = Math.min(confidence, 0.45);
      confidence = round2(clamp(confidence, 0.05, 0.95));

      let status = 'failed';
      let reason = null;
      if (count > 0 && coverage >= 0.2) {
        status = 'ok';
      } else if (!dense || coverage < 0.2) {
        reason = poseCoverage < 0.2 ? 'Человек не распознан в кадре' : 'Поза не подходит под упражнение-эталон';
      } else if (!ampOk) {
        const moved = rr && rr.range >= ch.threshold * 0.8;
        reason = moved ? 'Амплитуда движения меньше, чем в эталоне' : 'Движение не совпадает с видео-эталоном';
      } else if (candidate === 0) {
        reason = 'ИИ не нашёл ни одного полного повтора';
      } else if (count === 0) {
        reason = 'Движение не совпадает с видео-эталоном';
      } else {
        reason = 'ИИ не нашёл полных повторов';
      }

      if (poseCoverage < 0.2) {
        warnings.push('Человек плохо распознаётся в кадре.');
      } else if (coverage < 0.35) {
        warnings.push('Поза не подходит под упражнение-эталон — проверьте, что видно всё тело и выбрано нужное упражнение.');
      }
      if (dense && !ampOk && count === 0) {
        warnings.push('Движение в кадре не похоже на эталон или меньше по амплитуде.');
      }
      if (count === 0) warnings.push('ИИ не нашёл ни одного полного повтора.');
      if (rejected > 0 && count > 0) {
        warnings.push(`Часть повторов не совпала с эталоном (${rejected}) — проверьте результат вручную.`);
      }
      if (refConf < 0.5) warnings.push('Невысокая уверенность видео-эталона — проверьте результат вручную.');
      if (count > 0 && confidence < 0.5) warnings.push('Низкая уверенность — проверьте результат вручную.');

      // Компактный сигнал этого видео (все выраженные каналы движения):
      // нужен только серверу, если учитель примет ручное число ученика и ИИ
      // дообучится на его выполнении. Сам подсчёт профиль не меняет.
      let series = null;
      if (total >= 2 && coverage >= 0.15) {
        const seriesCandidates = buildRefCandidatesFromSamples(this.samples);
        if (seriesCandidates.length) series = buildRefSeriesPayload(this.samples, seriesCandidates);
      }

      const result = {
        status,
        reason,
        count,
        type: 'reference',
        typeLabel: opts.label || 'по эталону',
        confidence,
        coverage: round2(coverage),
        poseCoverage: round2(poseCoverage),
        meanVisibility: round2(meanVisibility),
        personScale: personScale == null ? null : round2(personScale),
        rhythmCv: rhythmCv == null ? null : round2(rhythmCv),
        totalFrames: total,
        poseFrames: this.poseFrames,
        validFrames: this.validFrames,
        reps,
        warnings,
        features: {
          channel: profile.channel,
          channelLabel: ch.label,
          correlation: simMean == null ? null : round2(simMean),
          amplitudeRatio: amplitudeRatio == null ? null : round2(amplitudeRatio),
          candidates: candidate,
          rejected,
        },
        series,
      };
      this._result = result;
      return result;
    }
  }

  function analyzeReferenceSequence(frames, opts = {}) {
    const builder = new ReferenceProfileBuilder();
    for (const frame of frames || []) builder.addFrame(frame);
    return builder.finish(opts);
  }

  function analyzeWithReference(frames, profile, opts = {}) {
    const counter = new ReferenceRepCounter(profile);
    for (const frame of frames || []) counter.addFrame(frame);
    return counter.finish(opts);
  }

  class PoseRepCounter {
    constructor(type) {
      if (!TYPE_LABELS[type]) throw new Error(`Unsupported exercise type: ${type}`);
      this.type = type;
      this.feature = makeFeature(type);
      this.totalFrames = 0;
      this.poseFrames = 0;
      this.validFrames = 0;
      this.visSum = 0;
      this.scaleSum = 0;
      this.scaleFrames = 0;
      this.lastTimestampMs = -Infinity;
      this.reps = [];
    }

    get count() {
      return this.feature.getCount();
    }

    addFrame(frame = {}) {
      this.totalFrames += 1;
      const tMs = Number.isFinite(frame.tMs)
        ? frame.tMs
        : Number(frame.t) * 1000;
      if (!Number.isFinite(tMs)) return false;
      // Защита от немонотонных меток времени (MediaPipe VIDEO mode).
      const safeT = Math.max(tMs, this.lastTimestampMs + 1);
      this.lastTimestampMs = safeT;

      const normPts = toPoints(frame.landmarks, frame.aspect);
      if (!normPts) return false;
      if (basicPoseVisible(normPts)) this.poseFrames += 1;
      const visibility = normPts.map((p) => p.v);

      // Насколько крупно человек в кадре: длина корпуса в долях высоты кадра.
      // Мелкая фигура (съёмка экрана, дальний план) — поза шумная, уверенность ниже.
      const normShoulder = midpoint(normPts, LM.L_SHOULDER, LM.R_SHOULDER);
      const normHip = midpoint(normPts, LM.L_HIP, LM.R_HIP);
      if (normShoulder && normHip) {
        const torsoNorm = dist3(normShoulder, normHip);
        if (torsoNorm > 1e-4 && torsoNorm < 1.5) {
          this.scaleSum += torsoNorm;
          this.scaleFrames += 1;
        }
      }

      let points = normPts;
      if (Array.isArray(frame.worldLandmarks) && frame.worldLandmarks.length >= 29) {
        // worldLandmarks уже в метрах; x не умножаем на aspect.
        const world = toPoints(frame.worldLandmarks, 1, visibility);
        if (world) points = world;
      }

      const result = this.type === 'jumps'
        ? this.feature.sample(normPts, safeT, frame.aspect)
        : this.feature.sample(points, safeT, frame.aspect);

      if (!result || !result.valid) return false;
      this.validFrames += 1;
      this.visSum += clamp(result.vis, 0, 1);
      this.reps = this.feature.getReps();
      return true;
    }

    finish(opts = {}) {
      const coverage = this.totalFrames > 0 ? this.validFrames / this.totalFrames : 0;
      const poseCoverage = this.totalFrames > 0 ? this.poseFrames / this.totalFrames : 0;
      const meanVisibility = this.validFrames > 0 ? this.visSum / this.validFrames : 0;
      const count = this.count;
      const personScale = this.scaleFrames > 0 ? this.scaleSum / this.scaleFrames : null;
      const rhythmCv = repRhythmCv(this.reps);
      let confidence = clamp(0.2 + coverage * 0.5 + meanVisibility * 0.22 + (count > 0 ? 0.03 : 0), 0, 0.95);
      if (personScale != null && personScale < 0.14) {
        confidence *= clamp(0.6 + (personScale / 0.14) * 0.4, 0.6, 1);
      }
      if (count >= 3 && rhythmCv != null) {
        confidence *= clamp(1.12 - rhythmCv * 0.65, 0.55, 1);
      }
      if (coverage < 0.35) confidence = Math.min(confidence, 0.42);
      if (count === 0) confidence = Math.min(confidence, 0.35);
      confidence = Math.round(clamp(confidence, 0.05, 0.95) * 100) / 100;

      const warnings = [];
      if (opts.truncated && opts.maxSeconds) {
        warnings.push(`Видео длиннее ${opts.maxSeconds} с — проверены первые ${opts.maxSeconds} с.`);
      }
      if (poseCoverage < 0.2) {
        warnings.push('Человек плохо распознаётся в кадре.');
      } else if (coverage < 0.35) {
        warnings.push('Поза не подходит под упражнение — проверьте, что выбрано нужное упражнение и видно всё тело.');
      }
      if (count === 0) warnings.push('ИИ не нашёл ни одного полного повтора.');
      if (count > 0 && confidence < 0.5) warnings.push('Низкая уверенность — проверьте результат вручную.');

      const status = (count > 0 && coverage >= 0.2) ? 'ok' : 'failed';
      let reason = null;
      if (status === 'failed') {
        if (poseCoverage < 0.2) reason = 'Человек не распознан в кадре';
        else if (coverage < 0.2) reason = 'Не удалось распознать упражнение в кадре';
        else reason = 'ИИ не нашёл полных повторов';
      }

      return {
        status,
        reason,
        count,
        type: this.type,
        typeLabel: TYPE_LABELS[this.type],
        confidence,
        coverage: Math.round(coverage * 100) / 100,
        poseCoverage: Math.round(poseCoverage * 100) / 100,
        meanVisibility: Math.round(meanVisibility * 100) / 100,
        personScale: personScale == null ? null : Math.round(personScale * 100) / 100,
        rhythmCv: rhythmCv == null ? null : Math.round(rhythmCv * 100) / 100,
        totalFrames: this.totalFrames,
        poseFrames: this.poseFrames,
        validFrames: this.validFrames,
        reps: this.feature.getReps().slice(),
        warnings,
        features: this.feature.features(),
      };
    }
  }

  function analyzePoseSequence(frames, type, opts = {}) {
    const counter = new PoseRepCounter(type);
    for (const frame of frames || []) counter.addFrame(frame);
    return counter.finish(opts);
  }

  return {
    TYPE_LABELS,
    REP_UNITS,
    detectExerciseType,
    PoseRepCounter,
    analyzePoseSequence,
    ReferenceProfileBuilder,
    ReferenceRepCounter,
    isValidReferenceProfile,
    analyzeReferenceSequence,
    analyzeWithReference,
    recalibrateReferenceProfile,
    learnReferenceProfile,
  };
});
