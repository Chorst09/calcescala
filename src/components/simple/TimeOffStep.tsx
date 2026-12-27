import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { formatDateBr } from '../../constants/brazilHolidays';
import { DAYS } from '../../constants/wfmRules';
import type {
  AbsenceType,
  DayKey,
  Employee,
  EmployeeAbsence,
  ScaleRecord,
} from '../../types/wfm';
import { getScaleSlots } from '../../utils/scaleWorkflow';
import { getScaleCalendarPeriod } from '../../utils/wfmEngine';
import {
  Field,
  Notice,
  StepHeading,
  cardClass,
  headCellClass,
  inputClass,
  primaryButtonClass,
} from './ui';

interface TimeOffStepProps {
  scale: ScaleRecord;
  onUpdateScale: (updater: (prev: ScaleRecord) => ScaleRecord) => void;
  onAddAbsence: (absence: EmployeeAbsence) => void;
  onRemoveAbsence: (absenceId: string) => void;
}

const ABSENCE_LABELS: Record<AbsenceType, string> = {
  vacation: 'Férias',
  medical: 'Atestado ou afastamento',
  bank_hours: 'Folga do banco de horas',
  license: 'Licença',
};

export const TimeOffStep: React.FC<TimeOffStepProps> = ({
  scale,
  onUpdateScale,
  onAddAbsence,
  onRemoveAbsence,
}) => {
  const slots = getScaleSlots(scale);
  const firstDay = slots[0].dateIso;
  const lastDay = slots[slots.length - 1].dateIso;
  const { monthLabel, monthHolidays } = getScaleCalendarPeriod(scale);

  const [employeeId, setEmployeeId] = useState('');
  const [type, setType] = useState<AbsenceType>('vacation');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const nameById = new Map(scale.employees.map((e) => [e.id, e.name]));
  const monthAbsences = (scale.absences ?? [])
    .filter(
      (a) =>
        nameById.has(a.employeeId) &&
        a.startDate <= lastDay &&
        a.endDate >= firstDay
    )
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

  const datesInverted = Boolean(startDate && endDate && endDate < startDate);
  const canAdd =
    nameById.has(employeeId) && startDate && endDate && !datesInverted;

  const addAbsence = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canAdd) return;
    onAddAbsence({
      id: `abs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      employeeId,
      type,
      startDate,
      endDate,
    });
    setEmployeeId('');
    setStartDate('');
    setEndDate('');
  };

  const updateEmployee = (id: string, changes: Partial<Employee>) =>
    onUpdateScale((prev) => ({
      ...prev,
      employees: prev.employees.map((e) =>
        e.id === id ? { ...e, ...changes } : e
      ),
    }));

  if (scale.employees.length === 0) {
    return (
      <div className="space-y-5">
        <StepHeading
          title="Quem vai estar fora?"
          hint="Férias, atestados e folgas preferidas."
        />
        <Notice tone="warning">
          Adicione a equipe no passo 1 para lançar férias e folgas.
        </Notice>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <StepHeading
        title={`Quem vai estar fora em ${monthLabel}?`}
        hint="Quem está ausente não recebe turno. Se ninguém estiver fora, siga para o próximo passo."
      />

      <form onSubmit={addAbsence} className={`${cardClass} space-y-3`}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1.2fr_1fr_1fr_auto] lg:items-end">
          <Field label="Pessoa">
            <select
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              className={inputClass}
            >
              <option value="">Escolha</option>
              {scale.employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Motivo">
            <select
              value={type}
              onChange={(e) => setType(e.target.value as AbsenceType)}
              className={inputClass}
            >
              {Object.entries(ABSENCE_LABELS).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Primeiro dia fora">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="Último dia fora">
            <input
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)}
              className={inputClass}
            />
          </Field>
          <button type="submit" disabled={!canAdd} className={primaryButtonClass}>
            <Plus className="w-4 h-4" />
            Lançar
          </button>
        </div>
        {datesInverted && (
          <p className="text-sm text-red-700 dark:text-red-400">
            O último dia precisa ser igual ou depois do primeiro.
          </p>
        )}

        {monthAbsences.length > 0 && (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
            {monthAbsences.map((absence) => (
              <li
                key={absence.id}
                className="flex items-center justify-between gap-3 py-2 text-sm text-slate-800 dark:text-slate-100"
              >
                <span>
                  <strong>{nameById.get(absence.employeeId)}</strong>:{' '}
                  {ABSENCE_LABELS[absence.type].toLowerCase()} de{' '}
                  {formatDateBr(absence.startDate)} a{' '}
                  {formatDateBr(absence.endDate)}
                </span>
                <button
                  type="button"
                  aria-label={`Excluir ausência de ${nameById.get(absence.employeeId)}`}
                  onClick={() => onRemoveAbsence(absence.id)}
                  className="p-2 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </form>

      {monthHolidays.length > 0 && (
        <p className="text-sm text-slate-600 dark:text-slate-400">
          <strong>Feriados do mês:</strong>{' '}
          {monthHolidays
            .map((h) => `${h.date.slice(8)}/${h.date.slice(5, 7)} ${h.name}`)
            .join('; ')}
          . O sistema escala a equipe normalmente nesses dias. Se não houver
          expediente, ajuste a grade no passo 4.
        </p>
      )}

      <div className={`${cardClass} overflow-x-auto`}>
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
          Folgas de cada pessoa
        </h3>
        <p className="mt-1 mb-3 text-sm text-slate-600 dark:text-slate-400">
          O dia preferido é atendido sempre que o mínimo de pessoas permitir. A
          CLT (art. 386) prevê folga em domingos alternados para mulheres.
        </p>
        <table className="w-full min-w-[520px]">
          <thead>
            <tr>
              <th className={headCellClass}>Nome</th>
              <th className={headCellClass}>Dia preferido de folga</th>
              <th className={headCellClass}>Folga em domingos alternados</th>
            </tr>
          </thead>
          <tbody>
            {scale.employees.map((emp) => (
              <tr
                key={emp.id}
                className="border-t border-slate-100 dark:border-slate-800"
              >
                <td className="px-2 py-2 text-sm font-medium text-slate-800 dark:text-slate-100">
                  {emp.name}
                </td>
                <td className="px-2 py-2">
                  <select
                    aria-label={`Dia preferido de folga de ${emp.name}`}
                    value={emp.preferredRestDay || 'none'}
                    onChange={(e) =>
                      updateEmployee(emp.id, {
                        preferredRestDay: e.target.value as DayKey | 'none',
                      })
                    }
                    className={inputClass}
                  >
                    <option value="none">Sem preferência</option>
                    {DAYS.map((d) => (
                      <option key={d.key} value={d.key}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-2 py-2">
                  <input
                    type="checkbox"
                    aria-label={`${emp.name} folga em domingos alternados`}
                    checked={emp.art386}
                    onChange={(e) =>
                      updateEmployee(emp.id, { art386: e.target.checked })
                    }
                    className="w-4 h-4 accent-emerald-600"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
