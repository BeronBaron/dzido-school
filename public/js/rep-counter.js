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
    return Boolean(
      profile
      && Number(profile.v) === 1
      && REF_CHANNEL_BY_KEY[profile.channel]
      && Array.isArray(profile.template)
      && profile.template.length === REF_TEMPLATE_LEN
      && profile.template.every((v) => Number.isFinite(Number(v)) && Number(v) >= -1 && Number(v) <= 2)
      && Array.isArray(profile.range)
      && profile.range.length === 2
      && Number.isFinite(Number(profile.range[0]))
      && Number.isFinite(Number(profile.range[1]))
      && Number(profile.range[1]) > Number(profile.range[0]),
    );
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

    let best = null;
    for (const ch of REF_CHANNELS) {
      const dense = densifyRefSeries(samples, ch.key);
      if (!dense) continue;
      const channelCoverage = dense.validCount / totalFrames;
      if (channelCoverage < 0.3) continue;
      const rr = refRobustRange(dense.smooth);
      if (!(rr.range >= ch.threshold)) continue;
      const score = rr.range / ch.threshold;
      if (!best || score > best.score) best = { ch, dense, rr, channelCoverage, score };
    }

    const warnings = [];
    if (opts.truncated && opts.maxSeconds) {
      warnings.push(`Видео длиннее ${opts.maxSeconds} с — проверены первые ${opts.maxSeconds} с.`);
    }

    if (!best) {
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

    const { ch, dense, rr, channelCoverage } = best;
    const lowT = rr.lo + rr.range * 0.32;
    const highT = rr.lo + rr.range * 0.68;
    const cycles = scanRefCycles(dense.smooth, dense.times, {
      lowT, highT, minLowMs: 70, minIntervalMs: 220,
    });
    let template;
    let reps = 0;
    let repTimes = [];
    if (cycles.length) {
      reps = cycles.length;
      repTimes = cycles.map((c) => round2(dense.times[c.endIdx] / 1000));
      const mats = cycles.map((c) => resampleRefSegment(dense.smooth, c.startIdx, c.endIdx, REF_TEMPLATE_LEN, rr.lo, rr.hi));
      template = [];
      for (let k = 0; k < REF_TEMPLATE_LEN; k += 1) {
        const vals = mats.map((m) => m[k]).sort((a, b) => a - b);
        template.push(round3(refQuantile(vals, 0.5)));
      }
    } else {
      // В эталоне нет полного цикла (учитель показал только одну фазу):
      // зеркалим переход между экстремумами в полный цикл «верх → низ → верх».
      let minIdx = 0;
      let maxIdx = 0;
      for (let i = 1; i < dense.smooth.length; i += 1) {
        if (dense.smooth[i] < dense.smooth[minIdx]) minIdx = i;
        if (dense.smooth[i] > dense.smooth[maxIdx]) maxIdx = i;
      }
      const halfLen = REF_TEMPLATE_LEN / 2 + 1;
      const half = minIdx < maxIdx
        ? resampleRefSegment(dense.smooth, minIdx, maxIdx, halfLen, rr.lo, rr.hi).reverse()
        : resampleRefSegment(dense.smooth, maxIdx, minIdx, halfLen, rr.lo, rr.hi);
      template = half.concat(half.slice(1, REF_TEMPLATE_LEN - halfLen + 1).reverse());
    }

    let confidence = 0.2 + channelCoverage * 0.4 + poseCoverage * 0.15
      + clamp(meanVis, 0, 1) * 0.2 + (reps > 0 ? 0.05 : 0.02);
    if (reps === 0) confidence = Math.min(confidence, 0.6);
    if (channelCoverage < 0.5) confidence = Math.min(confidence, 0.55);
    confidence = round2(clamp(confidence, 0.05, 0.95));

    if (poseCoverage < 0.2) warnings.push('Человек плохо распознаётся в видео-эталоне.');
    if (reps === 0) warnings.push('В эталоне не видно полного повтора — ИИ будет сверять отдельные фазы движения.');
    if (confidence < 0.5) warnings.push('Невысокая уверенность эталона — проверяйте результат ученика внимательнее.');

    const profile = {
      v: 1,
      channel: ch.key,
      channelLabel: ch.label,
      threshold: ch.threshold,
      range: [round2(rr.lo), round2(rr.hi)],
      template: template.map(round3),
      reps,
      confidence,
      samples: totalFrames,
      durationMs: Math.round(durationMs),
      coverage: round2(channelCoverage),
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
      features: { channel: ch.key, channelLabel: ch.label, range: [round2(rr.lo), round2(rr.hi)], reps },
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
      this.profile = profile;
      this.channel = REF_CHANNEL_BY_KEY[profile.channel];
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
      if (dense && ampOk) {
        const lowT = rr.lo + rr.range * 0.32;
        const highT = rr.lo + rr.range * 0.68;
        const cycles = scanRefCycles(dense.smooth, dense.times, {
          lowT, highT, minLowMs: 80, minIntervalMs: 260,
        });
        candidate = cycles.length;
        const sims = [];
        for (const c of cycles) {
          const seg = resampleRefSegment(dense.smooth, c.startIdx, c.endIdx, REF_TEMPLATE_LEN, rr.lo, rr.hi);
          const sim = pearsonRef(seg, template);
          sims.push(sim);
          if (sim >= 0.55) {
            count += 1;
            reps.push(round2(dense.times[c.endIdx] / 1000));
          } else {
            rejected += 1;
          }
        }
        if (sims.length) simMean = sims.reduce((a, b) => a + b, 0) / sims.length;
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
  };
});
