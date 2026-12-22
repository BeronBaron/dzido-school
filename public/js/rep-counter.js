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
  };
});
