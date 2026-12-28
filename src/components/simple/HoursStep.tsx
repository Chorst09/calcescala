import React from 'react';
import {
  CONTRACT_TYPE_META,
  DAYS,
  SCALE_MODELS,
  getPresetOperation,
} from '../../constants/wfmRules';
import type {
  ActivityType,
  Employee,
  OperationDay,
  ScaleModelId,
  ScaleRecord,
} from '../../types/wfm';
import {
  Field,
  Notice,
  StepHeading,
  cardClass,
  headCellClass,
  inputClass,
  linkButtonClass,
  secondaryButtonClass,
} from './ui';

interface HoursStepProps {
  scale: ScaleRecord;
  onUpdateScale: (updater: (prev: ScaleRecord) => ScaleRecord) => void;
}

const MODEL_LABELS: Record<ScaleModelId, string> = {
  '5x2': '5x2 — 5 dias de trabalho e 2 folgas por semana (mais comum)',
  '12x36': '12x36 — 12 horas de trabalho e 36 de descanso',
  '4x3': '4x3 — 4 dias de trabalho e 3 folgas',
  '4x2': '4x2 — 4 dias de trabalho e 2 folgas',
  '5x1': '5x1 — 5 dias de trabalho e 1 folga',
  '6x2': '6x2 — 6 dias de trabalho e 2 folgas',
  '18x36': '18x36 — 18 horas de trabalho e 36 de descanso',
  '24x48': '24x48 — 24 horas de trabalho e 48 de descanso',
  '6x1': '6x1 — 6 dias de trabalho e 1 folga (extinta como regra geral)',
};

const BREAK_OPTIONS = [
  ['auto', 'Automático — 1h; ou 15 min até 6h de trabalho'],
  ['0', 'Sem intervalo'],
  ['15', '15 minutos'],
  ['30', '30 minutos (depende de acordo coletivo)'],
  ['45', '45 minutos (depende de acordo coletivo)'],
  ['60', '1 hora'],
  ['90', '1 hora e 30 minutos'],
  ['120', '2 horas'],
] as const;

const PRESETS = [
  { id: 'regime_8x5', label: 'Segunda a sexta' },
  { id: 'mon_sat', label: 'Segunda a sábado' },
  { id: 'mon_sun', label: 'Todos os dias' },
  { id: 'regime_24x7', label: 'Aberto 24 horas' },
] as const;

export const HoursStep: React.FC<HoursStepProps> = ({
  scale,
  onUpdateScale,
}) => {
  const model = SCALE_MODELS[scale.scaleModel] || SCALE_MODELS['5x2'];
  const opensOnSunday = scale.operation[6]?.active;
  const shiftsNeeded = scale.operation
    .filter((o) => o.active)
    .reduce((sum, o) => sum + (Number(o.minStaff) || 0), 0);
  const shiftsAvailable = Math.floor(
    (scale.employees.length * 7 * model.cycleWork) /
      (model.cycleWork + model.cycleRest)
  );

  const updateDay = (dayIdx: number, changes: Partial<OperationDay>) =>
    onUpdateScale((prev) => ({
      ...prev,
      operation: prev.operation.map((o, i) =>
        i === dayIdx ? { ...o, ...changes } : o
      ),
    }));

  const updateEmployee = (id: string, changes: Partial<Employee>) =>
    onUpdateScale((prev) => ({
      ...prev,
      employees: prev.employees.map((e) =>
        e.id === id ? { ...e, ...changes } : e
      ),
    }));

  const updateFixedTime = (emp: Employee, start: string, end: string) => {
    if (!start || !end) return;
    updateEmployee(emp.id, {
      shiftMode: 'fixed',
      shiftStart: start,
      shiftEnd: end,
      shiftLabel: `${start}–${end}`,
    });
  };

  return (
    <div className="space-y-5">
      <StepHeading
        title="Quando a equipe trabalha?"
        hint="Informe o horário de funcionamento e quantas pessoas precisam estar trabalhando em cada dia."
      />

      <div className={`${cardClass} grid gap-4 sm:grid-cols-2`}>
        <Field label="Tipo de escala">
          <select
            value={scale.scaleModel}
            onChange={(e) =>
              onUpdateScale((prev) => ({
                ...prev,
                scaleModel: e.target.value as ScaleModelId,
              }))
            }
            className={inputClass}
          >
            {Object.entries(MODEL_LABELS).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {opensOnSunday && (
          <Field label="Atividade (define o rodízio de domingos)">
            <select
              value={scale.activityType}
              onChange={(e) =>
                onUpdateScale((prev) => ({
                  ...prev,
                  activityType: e.target.value as ActivityType,
                }))
              }
              className={inputClass}
            >
              <option value="commerce">
                Comércio — 1 domingo de folga a cada 3
              </option>
              <option value="general">
                Outras atividades — 1 domingo de folga a cada 4
              </option>
            </select>
          </Field>
        )}
        <Field label="Intervalo para refeição e descanso">
          <select
            value={scale.breakMinutes}
            onChange={(e) =>
              onUpdateScale((prev) => ({
                ...prev,
                breakMinutes: e.target.value,
              }))
            }
            className={inputClass}
          >
            {BREAK_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {value === 'auto' && scale.scaleModel === '12x36'
                  ? 'Automático — 12x36 sem desconto de intervalo'
                  : label}
              </option>
            ))}
          </select>
        </Field>
        {(model.requiresACT || model.extinctRule) && (
          <div className="sm:col-span-2">
            <Notice tone="warning">
              A escala {model.id} depende de acordo ou convenção coletiva.
              Confirme com o jurídico antes de usar.
            </Notice>
          </div>
        )}
      </div>

      <div className={`${cardClass} space-y-4`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-slate-600 dark:text-slate-400">
            Preencher com:
          </span>
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() =>
                onUpdateScale((prev) => ({
                  ...prev,
                  operation: getPresetOperation(preset.id).map((o, i) => ({
                    ...o,
                    minStaff: prev.operation[i]?.minStaff ?? o.minStaff,
                  })),
                }))
              }
              className={`${secondaryButtonClass} !py-1.5 !px-3`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead>
              <tr>
                <th className={headCellClass}>Dia</th>
                <th className={headCellClass}>Abre</th>
                <th className={headCellClass}>Fecha</th>
                <th className={headCellClass}>Mínimo de pessoas</th>
              </tr>
            </thead>
            <tbody>
              {scale.operation.map((op, idx) => {
                const label = DAYS[idx].label;
                return (
                  <tr
                    key={op.day}
                    className="border-t border-slate-100 dark:border-slate-800"
                  >
                    <td className="px-2 py-2">
                      <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-100 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={op.active}
                          onChange={(e) =>
                            updateDay(idx, { active: e.target.checked })
                          }
                          className="w-4 h-4 accent-emerald-600"
                        />
                        {label}
                      </label>
                    </td>
                    {op.active ? (
                      <>
                        <td className="px-2 py-2">
                          <input
                            type="time"
                            aria-label={`${label}: abre`}
                            value={op.open}
                            onChange={(e) =>
                              e.target.value &&
                              updateDay(idx, { open: e.target.value })
                            }
                            className={inputClass}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="time"
                            aria-label={`${label}: fecha`}
                            value={op.close}
                            onChange={(e) =>
                              e.target.value &&
                              updateDay(idx, { close: e.target.value })
                            }
                            className={inputClass}
                          />
                          {op.open === op.close && (
                            <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                              24 horas
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min={1}
                            max={100}
                            aria-label={`${label}: mínimo de pessoas`}
                            value={op.minStaff}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) =>
                              updateDay(idx, {
                                minStaff: Math.min(
                                  100,
                                  Math.max(1, Math.floor(Number(e.target.value)) || 1)
                                ),
                              })
                            }
                            className={`${inputClass} w-24`}
                          />
                        </td>
                      </>
                    ) : (
                      <td
                        colSpan={3}
                        className="px-2 py-4 text-sm text-slate-500 dark:text-slate-400"
                      >
                        Fechado
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <button
          type="button"
          onClick={() =>
            onUpdateScale((prev) => ({
              ...prev,
              operation: prev.operation.map((o) =>
                o.active
                  ? {
                      ...o,
                      open: prev.operation[0].open,
                      close: prev.operation[0].close,
                      minStaff: prev.operation[0].minStaff,
                    }
                  : o
              ),
            }))
          }
          className={linkButtonClass}
        >
          Copiar a segunda-feira para os outros dias abertos
        </button>

        {scale.employees.length > 0 && shiftsNeeded > shiftsAvailable && (
          <Notice tone="warning">
            O mínimo pedido soma {shiftsNeeded} turnos por semana, e{' '}
            {scale.employees.length} pessoa(s) na {model.id} fazem cerca de{' '}
            {shiftsAvailable}. Alguns dias vão ficar abaixo do mínimo.
          </Notice>
        )}
      </div>

      {scale.employees.length > 0 && (
        <details className={cardClass}>
          <summary className="cursor-pointer text-sm font-semibold text-slate-800 dark:text-slate-100">
            Horário fixo ou restrição de alguém (opcional)
          </summary>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Sem horário fixo, o sistema distribui as entradas entre a abertura e
            o fechamento.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[620px]">
              <thead>
                <tr>
                  <th className={headCellClass}>Nome</th>
                  <th className={headCellClass}>Horário</th>
                  <th className={headCellClass}>Entrada e saída</th>
                  <th className={headCellClass}>Não trabalha à noite</th>
                </tr>
              </thead>
              <tbody>
                {scale.employees.map((emp) => {
                  const fixed = emp.shiftMode === 'fixed';
                  const start = emp.shiftStart || '08:00';
                  const end = emp.shiftEnd || '17:24';
                  const nightAllowed =
                    CONTRACT_TYPE_META[emp.contractType || 'clt'].allowNightShift;
                  return (
                    <tr
                      key={emp.id}
                      className="border-t border-slate-100 dark:border-slate-800"
                    >
                      <td className="px-2 py-2 text-sm font-medium text-slate-800 dark:text-slate-100">
                        {emp.name}
                      </td>
                      <td className="px-2 py-2">
                        <select
                          aria-label={`Horário de ${emp.name}`}
                          value={fixed ? 'fixed' : 'auto'}
                          onChange={(e) =>
                            e.target.value === 'fixed'
                              ? updateFixedTime(emp, start, end)
                              : updateEmployee(emp.id, { shiftMode: 'auto' })
                          }
                          className={inputClass}
                        >
                          <option value="auto">Automático</option>
                          <option value="fixed">Fixo</option>
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        {fixed ? (
                          <span className="inline-flex items-center gap-2 text-sm text-slate-500">
                            <input
                              type="time"
                              aria-label={`Entrada de ${emp.name}`}
                              value={start}
                              onChange={(e) =>
                                updateFixedTime(emp, e.target.value, end)
                              }
                              className={inputClass}
                            />
                            às
                            <input
                              type="time"
                              aria-label={`Saída de ${emp.name}`}
                              value={end}
                              onChange={(e) =>
                                updateFixedTime(emp, start, e.target.value)
                              }
                              className={inputClass}
                            />
                          </span>
                        ) : (
                          <span className="text-sm text-slate-500 dark:text-slate-400">
                            Definido ao gerar
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="checkbox"
                          aria-label={`${emp.name} não trabalha à noite`}
                          checked={!nightAllowed || Boolean(emp.restrictNightShift)}
                          disabled={!nightAllowed}
                          onChange={(e) =>
                            updateEmployee(emp.id, {
                              restrictNightShift: e.target.checked,
                            })
                          }
                          className="w-4 h-4 accent-emerald-600"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
};
