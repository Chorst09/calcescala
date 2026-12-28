import {
  getMonthCalendarSlots,
  type CalendarSlot,
} from '../constants/brazilHolidays';
import {
  CONTRACT_TYPE_META,
  DAYS,
  LEGAL_STAGES,
  SCALE_MODELS,
  createEmptyMonthExtraDays,
  createEmptyWeek,
  type ScaleModelMeta,
} from '../constants/wfmRules';
import type { Employee, ScaleRecord, ShiftCell } from '../types/wfm';
import {
  buildSundayRotation,
  getCellForSlot,
  getAbsoluteDay,
  getAbsoluteWeek,
  getCalendarWeeks,
} from './calendarWeeks';
import {
  getConfiguredBreakMinutes,
  getEmployeeAbsenceOnDate,
  getMinMonthlyRestForDays,
  getScaleCalendarPeriod,
  isEmployedOnDate,
  isOpenOnDate,
  minutesToTime,
  timeToMinutes,
} from './wfmEngine';

const MIN_INTERSHIFT_REST = 660;
const NIGHT_START = 22 * 60;
const NIGHT_END = 5 * 60;
const BIN = 30;
const BINS_PER_DAY = 1440 / BIN;
export const MAX_CONSECUTIVE_WORK_DAYS = 6;

/**
 * Pesos da distribuição de folgas, do mais ao menos importante. A quantidade de
 * folgas por semana e o domingo do revezamento não entram aqui: são fixos.
 */
const COST = {
  overMaxStreak: 1_000_000,
  missingStaff: 20_000,
  missingRole: 8_000,
  preferredRestDay: 3_000,
  emptyHalfHour: 400,
  longMonthEdge: 200,
  overModelStreak: 50,
  cycleDeviation: 40,
  isolatedRest: 40,
  belowMinHalfHour: 20,
  extraStaff: 15,
};

interface ShiftTime {
  start: number;
  end: number; // pode passar de 1440 quando vira a noite
}

function isContinuousModel(model: ScaleModelMeta): boolean {
  return model.id === '12x36' || model.id === '18x36' || model.id === '24x48';
}

/** Modelos definidos por semana; os demais giram em ciclo corrido (4x2, 5x1, 6x2). */
function isWeeklyModel(model: ScaleModelMeta): boolean {
  return model.cycleWork + model.cycleRest === 7;
}

function getOperationWindow(scale: ScaleRecord, dowIdx: number): ShiftTime {
  const op = scale.operation[dowIdx];
  const start = timeToMinutes(op?.open || '08:00');
  let end = timeToMinutes(op?.close || '20:00');
  if (end <= start) end += 1440;
  return { start, end };
}

export interface GenerationOptions {
  /** Mês anterior da mesma escala, para respeitar folgas e descanso na virada. */
  previous?: ScaleRecord;
  /** Dias que a geração não pode mudar: id do colaborador e data. */
  pinned?: Map<string, Map<string, ShiftCell>>;
}

/** O que o fim do mês anterior impõe ao começo deste. */
interface MonthCarry {
  /** Dias seguidos trabalhados até o último dia do mês anterior. */
  streak: number;
  /** Fim da última jornada em minutos, relativo ao dia 1º (sempre negativo ou da madrugada). */
  previousEnd: number;
  /** Folgas já dadas na semana que atravessa a virada; indefinido se não há como saber. */
  weekRests?: number;
}

const NO_CARRY: MonthCarry = { streak: 0, previousEnd: -Infinity };

function getMonthCarry(
  emp: Employee,
  previous: ScaleRecord | undefined,
  daysOfFirstWeekBefore: number
): MonthCarry {
  const before = previous?.employees.find((e) => e.id === emp.id);
  if (!previous || !before) return NO_CARRY;
  const { year, month } = getScaleCalendarPeriod(previous);
  const slots = getMonthCalendarSlots(year, month);
  const isAway = (slot: CalendarSlot) =>
    Boolean(getEmployeeAbsenceOnDate(previous, before.id, slot.dateIso)) ||
    !isEmployedOnDate(before, slot.dateIso);
  const shiftOn = (slot: CalendarSlot) => {
    const cell = getCellForSlot(before, slot);
    return cell?.working && !isAway(slot) ? cell : undefined;
  };
  // Mês anterior ainda sem escala gerada não diz nada sobre as folgas.
  if (!slots.some(shiftOn)) return NO_CARRY;

  let streak = 0;
  while (streak < slots.length && shiftOn(slots[slots.length - 1 - streak])) {
    streak++;
  }
  const last = shiftOn(slots[slots.length - 1]);
  let previousEnd = -Infinity;
  if (last) {
    const start = timeToMinutes(last.start);
    const end = timeToMinutes(last.end);
    previousEnd = (end <= start ? end + 1440 : end) - 1440;
  }
  const sameWeek = slots.slice(slots.length - daysOfFirstWeekBefore);
  return {
    streak,
    previousEnd,
    weekRests:
      daysOfFirstWeekBefore > 0 && !sameWeek.some(isAway)
        ? sameWeek.filter((s) => isOpenOnDate(previous, s) && !shiftOn(s)).length
        : undefined,
  };
}

/** Tempo de permanência diário (jornada + intervalo) de cada colaborador. */
function getPresenceMinutes(scale: ScaleRecord, emp: Employee): number {
  const stage = LEGAL_STAGES[scale.legalStage];
  const model = SCALE_MODELS[scale.scaleModel] || SCALE_MODELS['5x2'];
  const contract = emp.contractType || 'clt';
  const cMeta = CONTRACT_TYPE_META[contract];

  if (isContinuousModel(model)) {
    // Plantões têm duração própria: o teto diário comum da CLT não se aplica.
    const shift = model.id === '12x36' ? 720 : model.id === '18x36' ? 1080 : 1440;
    return contract === 'clt' ? shift : Math.min(shift, cMeta.maxDailyMins);
  }

  let worked = stage.dailyLimitMinutes;
  if (model.id === '5x1' || model.id === '6x1') {
    worked = Math.min(420, Math.floor(stage.weeklyLimitMinutes / 6));
  } else if (model.id === '6x2') worked = 360;
  else if (model.id === '4x3' || model.id === '4x2') worked = 480;

  worked = Math.min(worked, cMeta.maxDailyMins);
  if (contract !== 'clt') {
    worked = Math.min(
      worked,
      Math.floor(cMeta.maxWeeklyMins / model.maxWorkDaysPerWeek)
    );
  }
  const estimated =
    worked +
    getConfiguredBreakMinutes(scale.breakMinutes, scale.scaleModel, worked + 60);
  return (
    worked +
    getConfiguredBreakMinutes(scale.breakMinutes, scale.scaleModel, estimated)
  );
}

function isNightRestricted(emp: Employee): boolean {
  return (
    Boolean(emp.restrictNightShift) ||
    !CONTRACT_TYPE_META[emp.contractType || 'clt'].allowNightShift
  );
}

function touchesNight(shift: ShiftTime): boolean {
  return shift.start < NIGHT_END || shift.end > NIGHT_START;
}

/** Entradas distribuídas da abertura ao fechamento, sem deixar buraco entre os turnos. */
function getSlotCount(window: ShiftTime, presence: number): number {
  return Math.max(1, Math.ceil((window.end - window.start) / presence));
}

function getSlotShift(
  window: ShiftTime,
  presence: number,
  position: number
): ShiftTime {
  const count = getSlotCount(window, presence);
  const index = Math.round(position * (count - 1));
  const gap =
    count > 1 ? (window.end - window.start - presence) / (count - 1) : 0;
  const start = Math.round(window.start + index * gap);
  return { start, end: start + presence };
}

function getShiftForDay(
  emp: Employee,
  window: ShiftTime,
  presence: number,
  position: number
): ShiftTime {
  if (emp.shiftMode === 'fixed' && emp.shiftStart && emp.shiftEnd) {
    const start = timeToMinutes(emp.shiftStart);
    let end = timeToMinutes(emp.shiftEnd);
    if (end <= start) end += 1440;
    return { start, end };
  }
  const shift = getSlotShift(window, presence, position);
  if (!isNightRestricted(emp) || !touchesNight(shift)) return shift;

  // Sem turno noturno: encaixa a jornada entre 05h e 22h, dentro da operação.
  const latestEnd = Math.min(NIGHT_START, window.end);
  const earliestStart = Math.max(NIGHT_END, window.start);
  const start = Math.max(
    earliestStart,
    Math.min(shift.start, latestEnd - presence)
  );
  return { start, end: Math.max(start + 60, Math.min(start + presence, latestEnd)) };
}

/**
 * Define a faixa de horário (0 = abertura, 1 = fechamento) de cada colaborador.
 * A faixa vale para o mês todo, para o horário ficar estável.
 */
function assignShiftPositions(
  scale: ScaleRecord,
  presences: number[],
  available: boolean[][]
): number[] {
  const model = SCALE_MODELS[scale.scaleModel] || SCALE_MODELS['5x2'];
  const cycleLen = model.cycleWork + model.cycleRest;
  const firstOpenDow = scale.operation.findIndex((op) => op.active);
  const window = getOperationWindow(scale, Math.max(0, firstOpenDow));
  const positions = scale.employees.map(() => 0);
  const loadByPosition = new Map<number, number>();

  const order = scale.employees
    .map((emp, idx) => ({ emp, idx }))
    .filter(({ emp }) => emp.shiftMode !== 'fixed')
    .sort(
      (a, b) => Number(isNightRestricted(b.emp)) - Number(isNightRestricted(a.emp))
    );

  order.forEach(({ emp, idx }) => {
    const count = getSlotCount(window, presences[idx]);
    const options = Array.from({ length: count }, (_, i) =>
      count > 1 ? i / (count - 1) : 0
    );
    if (isContinuousModel(model)) {
      // Equipes: uma em cada fase do ciclo para cada faixa de horário.
      positions[idx] = options[Math.floor(idx / cycleLen) % count];
      return;
    }
    const allowed = isNightRestricted(emp)
      ? options.filter(
          (p) => !touchesNight(getSlotShift(window, presences[idx], p))
        )
      : options;
    const candidates = allowed.length > 0 ? allowed : options;
    const chosen = candidates.reduce((best, p) =>
      (loadByPosition.get(p) ?? 0) < (loadByPosition.get(best) ?? 0) ? p : best
    );
    positions[idx] = chosen;
    loadByPosition.set(
      chosen,
      (loadByPosition.get(chosen) ?? 0) + available[idx].filter(Boolean).length
    );
  });
  return positions;
}

/** Plantões (12x36, 18x36, 24x48): ciclo corrido, contínuo na virada do mês. */
function buildContinuousPlan(
  scale: ScaleRecord,
  slots: CalendarSlot[],
  firstAbsoluteDay: number,
  available: boolean[][]
): boolean[][] {
  const model = SCALE_MODELS[scale.scaleModel];
  const cycleLen = model.cycleWork + model.cycleRest;
  return scale.employees.map((_, e) =>
    slots.map(
      (_slot, d) =>
        available[e][d] &&
        (firstAbsoluteDay + d + e) % cycleLen < model.cycleWork
    )
  );
}

/** Ponto de partida: quantidade correta de folgas por semana e domingos do revezamento. */
function buildInitialPlan(
  scale: ScaleRecord,
  slots: CalendarSlot[],
  weeks: number[][],
  firstAbsoluteDay: number,
  available: boolean[][],
  absent: boolean[][],
  lockedRest: boolean[][],
  pinnedWork: boolean[][],
  carries: MonthCarry[]
): boolean[][] {
  const model = SCALE_MODELS[scale.scaleModel] || SCALE_MODELS['5x2'];
  const cycleLen = model.cycleWork + model.cycleRest;
  const openPerWeek = scale.operation.filter((op) => op.active).length;
  const useCycle = !isWeeklyModel(model) && openPerWeek === 7;

  return scale.employees.map((_, e) => {
    const works = slots.map((_slot, d) => available[e][d] && !lockedRest[e][d]);

    if (useCycle) {
      // Fases de 2 em 2 dias (0, 2, 4, 1, 3, 5...) formam equipes complementares.
      const phase = e * 2 + Math.floor((e * 2) / cycleLen);
      const base = slots.map(
        (_slot, d) => (firstAbsoluteDay + d + phase) % cycleLen < model.cycleWork
      );
      weeks.forEach((week) => {
        const lostToSunday = week.some((d) => lockedRest[e][d] && base[d]);
        const give = lostToSunday
          ? week.find((d) => works[d] && !base[d])
          : undefined;
        week.forEach((d) => {
          works[d] =
            pinnedWork[e][d] || (works[d] && (base[d] || d === give));
        });
      });
      return works;
    }

    const restsOnOpenDays = Math.max(0, openPerWeek - model.cycleWork);
    const quotas = weeks.map((week, w) => {
      const open = week.filter((d) => available[e][d]);
      // Feriado fechado não substitui a folga semanal: entra na conta da semana.
      const workable = week.filter(
        (d) => scale.operation[slots[d].dowIdx]?.active && !absent[e][d]
      ).length;
      // Semana cortada pela virada do mês (ou por ausência): folga proporcional.
      const proportional = openPerWeek
        ? Math.round((restsOnOpenDays * workable) / openPerWeek)
        : 0;
      const weekRests = w === 0 ? carries[e].weekRests : undefined;
      const wanted =
        weekRests !== undefined && workable > 0
          ? Math.max(0, restsOnOpenDays - weekRests)
          : proportional;
      const locked = open.filter((d) => lockedRest[e][d]).length;
      const free = open.filter((d) => !pinnedWork[e][d]).length;
      return { open, rests: Math.min(free, Math.max(wanted, locked)), free };
    });

    const minMonthlyRest = getMinMonthlyRestForDays(model.id, slots.length);
    let monthlyRest =
      slots.filter((_slot, d) => !available[e][d] || absent[e][d]).length +
      quotas.reduce((sum, q) => sum + q.rests, 0);
    while (monthlyRest < minMonthlyRest) {
      const target = quotas
        .filter((q) => q.rests < q.free)
        .sort(
          (a, b) => a.rests / a.open.length - b.rests / b.open.length
        )[0];
      if (!target) break;
      target.rests++;
      monthlyRest++;
    }

    quotas.forEach(({ open, rests }, w) => {
      let pending = rests - open.filter((d) => lockedRest[e][d]).length;
      for (let i = 0; pending > 0 && i < open.length; i++) {
        const d = open[(e * 2 + w + i) % open.length];
        if (works[d] && !pinnedWork[e][d]) {
          works[d] = false;
          pending--;
        }
      }
    });
    return works;
  });
}

/**
 * Melhora a distribuição trocando, para um colaborador por vez, um dia de trabalho
 * por uma folga da mesma semana. Assim a quantidade de folgas nunca muda.
 */
function optimizePlan(
  scale: ScaleRecord,
  slots: CalendarSlot[],
  weeks: number[][],
  works: boolean[][],
  available: boolean[][],
  lockedRest: boolean[][],
  shifts: ShiftTime[][],
  presences: number[],
  pinnedWork: boolean[][],
  carries: MonthCarry[]
): void {
  const model = SCALE_MODELS[scale.scaleModel] || SCALE_MODELS['5x2'];
  const sevenDayOperation = scale.operation.every((op) => op.active);
  const keepsCycle = !isWeeklyModel(model) && sevenDayOperation;
  const base = works.map((row) => [...row]);

  const requirements = (scale.roleRequirements ?? [])
    .filter((r) => r.role.trim() && r.minStaffPerDay > 0)
    .map((r) => ({
      role: r.role.trim().toLowerCase(),
      min: r.minStaffPerDay,
      perDay: slots.map(() => 0),
    }));
  const rolesOf = scale.employees.map((emp) =>
    requirements.filter((r) => r.role === (emp.role || '').trim().toLowerCase())
  );

  const minStaff = slots.map((s) => {
    const op = scale.operation[s.dowIdx];
    return isOpenOnDate(scale, s) ? op.minStaff : 0;
  });
  const staff = slots.map(() => 0);
  const binDemand = Array<number>((slots.length + 2) * BINS_PER_DAY).fill(0);
  const binStaff = binDemand.map(() => 0);
  slots.forEach((s, d) => {
    if (!isOpenOnDate(scale, s)) return;
    const window = getOperationWindow(scale, s.dowIdx);
    for (let m = window.start; m < window.end; m += BIN) {
      const bin = d * BINS_PER_DAY + Math.floor(m / BIN);
      binDemand[bin] = Math.max(binDemand[bin], minStaff[d]);
    }
  });

  const binCost = (bin: number): number => {
    const missing = binDemand[bin] - binStaff[bin];
    if (missing <= 0) return 0;
    return (
      missing * COST.belowMinHalfHour +
      (binStaff[bin] === 0 ? COST.emptyHalfHour : 0)
    );
  };
  const dayCost = (d: number, e: number): number => {
    const diff = staff[d] - minStaff[d];
    let cost =
      diff * diff * (diff < 0 ? COST.missingStaff : COST.extraStaff);
    rolesOf[e].forEach((r) => {
      const missing = Math.max(0, r.min - r.perDay[d]);
      cost += missing * missing * COST.missingRole;
    });
    return cost;
  };

  /** Liga ou desliga um dia de trabalho e devolve a variação do custo da equipe. */
  const setDay = (e: number, d: number, value: boolean): number => {
    const step = value ? 1 : -1;
    const from = d * BINS_PER_DAY + Math.floor(shifts[e][d].start / BIN);
    const to = d * BINS_PER_DAY + Math.ceil(shifts[e][d].end / BIN);
    let delta = -dayCost(d, e);
    for (let b = from; b < to && b < binStaff.length; b++) {
      delta -= binCost(b);
      binStaff[b] += step;
      delta += binCost(b);
    }
    staff[d] += step;
    rolesOf[e].forEach((r) => {
      r.perDay[d] += step;
    });
    works[e][d] = value;
    return delta + dayCost(d, e);
  };

  const rowCost = (e: number): number => {
    const row = works[e];
    const pref = scale.employees[e].preferredRestDay;
    let cost = 0;
    let streak = carries[e].streak;
    let seenRest = streak > 0;
    for (let d = 0; d <= row.length; d++) {
      if (d < row.length && row[d]) {
        streak++;
        if (streak > MAX_CONSECUTIVE_WORK_DAYS) cost += COST.overMaxStreak;
        else if (streak > model.cycleWork) cost += COST.overModelStreak;
        if (pref && pref !== 'none' && slots[d].dayKey === pref) {
          cost += COST.preferredRestDay;
        }
        if (keepsCycle && !base[e][d]) cost += COST.cycleDeviation;
        continue;
      }
      // Sequências curtas nas pontas do mês evitam estourar o limite na virada.
      const atEdge = !seenRest || d === row.length;
      if (sevenDayOperation && atEdge && streak > MAX_CONSECUTIVE_WORK_DAYS / 2) {
        cost += (streak - MAX_CONSECUTIVE_WORK_DAYS / 2) * COST.longMonthEdge;
      }
      seenRest = true;
      streak = 0;
      if (d > 0 && d < row.length - 1 && row[d - 1] && row[d + 1]) {
        cost += COST.isolatedRest;
      }
    }
    return cost;
  };

  works.forEach((row, e) => {
    row.forEach((value, d) => {
      if (value) setDay(e, d, true);
    });
  });

  for (let pass = 0; pass < 30; pass++) {
    let improved = false;
    for (let e = 0; e < works.length; e++) {
      let currentRow = rowCost(e);
      for (const week of weeks) {
        const movable = week.filter(
          (d) => available[e][d] && !lockedRest[e][d] && !pinnedWork[e][d]
        );
        for (const from of movable) {
          for (const to of movable) {
            if (!works[e][from] || works[e][to]) continue;
            const delta = setDay(e, from, false) + setDay(e, to, true);
            const nextRow = rowCost(e);
            if (delta + nextRow - currentRow < -1e-6) {
              currentRow = nextRow;
              improved = true;
            } else {
              setDay(e, to, false);
              setDay(e, from, true);
            }
          }
        }
      }
    }
    if (!improved) break;
  }

  // Garantia final: se só trocar folgas não bastou (comum em 5x1 e 6x2 com domingo
  // de folga), concede uma folga extra no dia com mais gente dentro da sequência.
  works.forEach((row, e) => {
    let first = -carries[e].streak; // primeiro dia da sequência atual
    for (let d = 0; d < row.length; d++) {
      if (!row[d]) {
        first = d + 1;
      } else if (d - first >= MAX_CONSECUTIVE_WORK_DAYS) {
        let rest = -1;
        for (let c = Math.max(0, first + 1); c <= d; c++) {
          if (pinnedWork[e][c]) continue;
          if (
            rest < 0 ||
            staff[c] - minStaff[c] >= staff[rest] - minStaff[rest]
          ) {
            rest = c;
          }
        }
        // Sequência toda fixada à mão: fica como está, e o alerta avisa.
        if (rest < 0) continue;
        setDay(e, rest, false);
        first = rest + 1;
      }
    }
  });

  // Se ainda sobrar horário sem ninguém, muda o turno de alguém só naquele dia,
  // desde que mantenha 11h de descanso em relação aos dias vizinhos.
  const keepsIntershiftRest = (e: number, d: number, shift: ShiftTime) =>
    (!works[e][d - 1] ||
      shift.start + 1440 - shifts[e][d - 1].end >= MIN_INTERSHIFT_REST) &&
    (!works[e][d + 1] ||
      shifts[e][d + 1].start + 1440 - shift.end >= MIN_INTERSHIFT_REST);

  slots.forEach((slot, d) => {
    if (!isOpenOnDate(scale, slot)) return;
    const window = getOperationWindow(scale, slot.dowIdx);
    scale.employees.forEach((emp, e) => {
      if (!works[e][d] || emp.shiftMode === 'fixed' || pinnedWork[e][d]) return;
      const count = getSlotCount(window, presences[e]);
      for (let i = 0; i < count; i++) {
        const current = shifts[e][d];
        const position = count > 1 ? i / (count - 1) : 0;
        const option = getShiftForDay(emp, window, presences[e], position);
        if (option.start === current.start) continue;
        if (!keepsIntershiftRest(e, d, option)) continue;
        let delta = setDay(e, d, false);
        shifts[e][d] = option;
        delta += setDay(e, d, true);
        if (delta <= -COST.emptyHalfHour) continue;
        setDay(e, d, false);
        shifts[e][d] = current;
        setDay(e, d, true);
      }
    });
  });
}

/**
 * Gera a escala do mês respeitando, nesta ordem: férias e ausências, folgas por
 * semana (segunda a domingo), revezamento de domingos, no máximo 6 dias seguidos,
 * mínimo de pessoas por dia e por cargo e, por fim, a folga preferida.
 */
export function generateFullCycleEmployees(
  scale: ScaleRecord,
  { previous, pinned }: GenerationOptions = {}
): Employee[] {
  const model = SCALE_MODELS[scale.scaleModel] || SCALE_MODELS['5x2'];
  const { year, month } = getScaleCalendarPeriod(scale);
  const slots = getMonthCalendarSlots(year, month);
  const weeks = getCalendarWeeks(year, month).map((week) =>
    week.slots.map((s) => s.dayOfMonth - 1)
  );
  const firstAbsoluteDay = getAbsoluteDay(year, month, 1);

  const employees: Employee[] = scale.employees.map((emp) => ({
    ...emp,
    weeks: [
      createEmptyWeek(),
      createEmptyWeek(),
      createEmptyWeek(),
      createEmptyWeek(),
    ],
    monthExtraDays: createEmptyMonthExtraDays(),
  }));
  if (!scale.operation.some((op) => op.active)) return employees;

  const absent = employees.map((emp) =>
    slots.map(
      (s) =>
        Boolean(getEmployeeAbsenceOnDate(scale, emp.id, s.dateIso)) ||
        !isEmployedOnDate(emp, s.dateIso)
    )
  );
  const pins = employees.map((emp, e) =>
    slots.map((s, d) =>
      absent[e][d] ? undefined : pinned?.get(emp.id)?.get(s.dateIso)
    )
  );
  const pinnedWork = pins.map((row) => row.map((pin) => Boolean(pin?.working)));
  const daysOfFirstWeekBefore = slots[0].dowIdx;
  const carries = employees.map((emp) =>
    getMonthCarry(emp, previous, daysOfFirstWeekBefore)
  );
  const available = employees.map((_, e) =>
    slots.map(
      (s, d) => pinnedWork[e][d] || (isOpenOnDate(scale, s) && !absent[e][d])
    )
  );
  const presences = employees.map((emp) => getPresenceMinutes(scale, emp));
  const positions = assignShiftPositions(scale, presences, available);
  const shifts = employees.map((emp, e) =>
    slots.map((s, d) => {
      const pin = pins[e][d];
      if (pin?.working) {
        const start = timeToMinutes(pin.start);
        const end = timeToMinutes(pin.end);
        return { start, end: end <= start ? end + 1440 : end };
      }
      return getShiftForDay(
        emp,
        getOperationWindow(scale, s.dowIdx),
        presences[e],
        positions[e]
      );
    })
  );

  let works: boolean[][];
  if (isContinuousModel(model)) {
    works = buildContinuousPlan(scale, slots, firstAbsoluteDay, available).map(
      (row, e) => row.map((value, d) => pins[e][d]?.working ?? value)
    );
  } else {
    const restsOnSunday = buildSundayRotation(employees, scale.activityType);
    const lockedRest = employees.map((_, e) =>
      slots.map(
        (s, d) =>
          available[e][d] &&
          !pinnedWork[e][d] &&
          (pins[e][d]?.working === false ||
            (s.dowIdx === 6 &&
              restsOnSunday(e, getAbsoluteWeek(firstAbsoluteDay + d))))
      )
    );
    works = buildInitialPlan(
      scale,
      slots,
      weeks,
      firstAbsoluteDay,
      available,
      absent,
      lockedRest,
      pinnedWork,
      carries
    );
    optimizePlan(
      scale,
      slots,
      weeks,
      works,
      available,
      lockedRest,
      shifts,
      presences,
      pinnedWork,
      carries
    );
  }

  employees.forEach((emp, e) => {
    // Fim da jornada anterior, em relação ao dia atual.
    let previousEnd = carries[e].previousEnd + 1440;
    slots.forEach((slot, d) => {
      previousEnd -= 1440;
      if (!works[e][d]) return;
      let { start, end } = shifts[e][d];
      const earliest = previousEnd + MIN_INTERSHIFT_REST;
      if (emp.shiftMode !== 'fixed' && !pinnedWork[e][d] && start < earliest) {
        const window = getOperationWindow(scale, slot.dowIdx);
        const adjusted = Math.min(window.end - (end - start), earliest);
        if (adjusted > start) {
          end += adjusted - start;
          start = adjusted;
        }
      }
      previousEnd = end;
      const cell: ShiftCell = {
        working: true,
        start: minutesToTime(start),
        end: minutesToTime(end),
      };
      if (slot.extraIdx !== undefined) emp.monthExtraDays![slot.extraIdx] = cell;
      else emp.weeks[slot.weekIdx][DAYS[slot.dowIdx].key] = cell;
    });
  });

  return employees;
}
