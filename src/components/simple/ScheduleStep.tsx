import React, { useMemo, useState } from 'react';
import { FileDown, Printer, Sparkles } from 'lucide-react';
import type { CalendarSlot } from '../../constants/brazilHolidays';
import { DAYS } from '../../constants/wfmRules';
import type {
  Employee,
  ScaleCalculationResult,
  ScaleRecord,
  ShiftCell,
} from '../../types/wfm';
import { getCellForSlot } from '../../utils/calendarWeeks';
import {
  GRID_LEGEND,
  buildMonthGrid,
  getCellText,
  type DayCell,
  type MonthGridData,
} from '../../utils/monthGrid';
import { buildMonthlyPdf } from '../../utils/monthlyPdf';
import {
  getGenerationStatus,
  getScheduleAlerts,
  hasManualEdits,
  setDayCell,
} from '../../utils/scaleWorkflow';
import { getScaleCalendarPeriod } from '../../utils/wfmEngine';
import {
  Dialog,
  Field,
  Notice,
  StepHeading,
  inputClass,
  linkButtonClass,
  primaryButtonClass,
  secondaryButtonClass,
} from './ui';

interface ScheduleStepProps {
  scale: ScaleRecord;
  calc: ScaleCalculationResult;
  onUpdateScale: (updater: (prev: ScaleRecord) => ScaleRecord) => void;
  onGenerate: () => Promise<void>;
}

const VISIBLE_ALERTS = 4;

const CELL_STYLES: Record<DayCell['kind'], string> = {
  work: 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100',
  rest: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-semibold',
  absence:
    'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 font-semibold',
  closed: 'bg-slate-50 dark:bg-slate-950 text-slate-400 dark:text-slate-600',
};

export const ScheduleStep: React.FC<ScheduleStepProps> = ({
  scale,
  calc,
  onUpdateScale,
  onGenerate,
}) => {
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState<{
    employee: Employee;
    slot: CalendarSlot;
  } | null>(null);
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [error, setError] = useState('');

  const { monthLabel, holidayMap } = getScaleCalendarPeriod(scale);
  const status = getGenerationStatus(scale);
  const grid = useMemo(() => buildMonthGrid(scale), [scale]);
  const alerts = getScheduleAlerts(calc.alerts);
  const visibleAlerts = showAllAlerts ? alerts : alerts.slice(0, VISIBLE_ALERTS);
  const isOpenSomeDay = scale.operation.some((o) => o.active);
  const canGenerate = scale.employees.length > 0 && isOpenSomeDay;

  const generate = async () => {
    setConfirming(false);
    setError('');
    try {
      await onGenerate();
    } catch {
      setError('Não foi possível gerar a escala. Tente de novo.');
    }
  };

  const downloadPdf = () => {
    setError('');
    try {
      const { doc, fileName } = buildMonthlyPdf(scale);
      doc.save(fileName);
    } catch {
      setError('Não foi possível criar o PDF. Tente de novo.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="no-print space-y-5">
        <StepHeading
          title={`Escala de ${monthLabel}`}
          hint={
            status === 'empty'
              ? 'Confira os passos anteriores e gere a escala do mês inteiro.'
              : 'Clique em um dia para ajustar o turno de alguém.'
          }
        />

        {!canGenerate && (
          <Notice tone="warning">
            {scale.employees.length === 0
              ? 'Adicione a equipe no passo 1 para gerar a escala.'
              : 'Marque pelo menos um dia aberto no passo 2 para gerar a escala.'}
          </Notice>
        )}
        {canGenerate && status === 'outdated' && (
          <Notice tone="warning">
            {scale.generation
              ? 'A equipe, os horários ou as ausências mudaram depois que esta escala foi gerada. Gere de novo para aplicar as mudanças.'
              : 'Esta escala foi gerada em uma versão anterior do sistema. Gere de novo para aplicar as regras atuais.'}
          </Notice>
        )}
        {error && <Notice tone="error">{error}</Notice>}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!canGenerate}
            onClick={() =>
              status !== 'empty' && hasManualEdits(scale)
                ? setConfirming(true)
                : generate()
            }
            className={
              status === 'current' ? secondaryButtonClass : primaryButtonClass
            }
          >
            <Sparkles className="w-4 h-4" />
            {status === 'empty' ? 'Gerar escala' : 'Gerar de novo'}
          </button>
          {status !== 'empty' && (
            <>
              <button
                type="button"
                onClick={() => window.print()}
                className={
                  status === 'current' ? primaryButtonClass : secondaryButtonClass
                }
              >
                <Printer className="w-4 h-4" />
                Imprimir
              </button>
              <button
                type="button"
                onClick={downloadPdf}
                className={secondaryButtonClass}
              >
                <FileDown className="w-4 h-4" />
                Baixar PDF
              </button>
            </>
          )}
        </div>

        {status !== 'empty' &&
          (alerts.length === 0 ? (
            <Notice tone="success">
              Nenhum problema encontrado nas folgas, nos domingos e no mínimo de
              pessoas por dia.
            </Notice>
          ) : (
            <Notice tone="error">
              <p className="font-semibold">
                {alerts.length === 1
                  ? '1 ponto para revisar'
                  : `${alerts.length} pontos para revisar`}
              </p>
              <ul className="mt-2 space-y-1.5 list-disc pl-5">
                {visibleAlerts.map((alert) => (
                  <li key={alert.id}>
                    <strong>{alert.title}:</strong> {alert.detail}
                  </li>
                ))}
              </ul>
              {alerts.length > VISIBLE_ALERTS && (
                <button
                  type="button"
                  onClick={() => setShowAllAlerts((v) => !v)}
                  className="mt-2 font-semibold underline cursor-pointer"
                >
                  {showAllAlerts ? 'Mostrar menos' : 'Mostrar todos'}
                </button>
              )}
            </Notice>
          ))}
      </div>

      {status !== 'empty' && (
        <>
          <MonthTable
            grid={grid}
            holidays={holidayMap}
            onSelect={(employee, slot) => setEditing({ employee, slot })}
          />
          <p className="no-print text-xs text-slate-500 dark:text-slate-400">
            {GRID_LEGEND}
          </p>
          <PrintableMonth scale={scale} grid={grid} monthLabel={monthLabel} />
        </>
      )}

      {confirming && (
        <Dialog
          title="Gerar a escala de novo?"
          onClose={() => setConfirming(false)}
        >
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {scale.generation
              ? 'Os ajustes feitos à mão neste mês serão substituídos pela nova escala.'
              : 'Se houver ajustes feitos à mão neste mês, eles serão substituídos pela nova escala.'}
          </p>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              autoFocus
              onClick={() => setConfirming(false)}
              className={secondaryButtonClass}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={generate}
              className={primaryButtonClass}
            >
              Gerar de novo
            </button>
          </div>
        </Dialog>
      )}

      {editing && (
        <DayEditor
          scale={scale}
          employee={editing.employee}
          slot={editing.slot}
          onClose={() => setEditing(null)}
          onSave={(cell) => {
            onUpdateScale((prev) =>
              setDayCell(prev, editing.employee.id, editing.slot, cell)
            );
            setEditing(null);
          }}
        />
      )}
    </div>
  );
};

const MonthTable: React.FC<{
  grid: MonthGridData;
  holidays: Map<string, { name: string }>;
  onSelect: (employee: Employee, slot: CalendarSlot) => void;
}> = ({ grid, holidays, onSelect }) => (
  <div className="no-print overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
    <table className="border-collapse text-xs tabular-nums w-full">
      <thead>
        <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
          <th className="sticky left-0 z-10 bg-slate-100 dark:bg-slate-800 px-3 py-2 text-left min-w-36">
            Nome
          </th>
          {grid.slots.map((slot) => {
            const holiday = holidays.get(slot.dateIso);
            return (
              <th
                key={slot.dateIso}
                title={holiday?.name}
                className={`px-1 py-1.5 min-w-11 font-semibold ${
                  slot.dowIdx === 6 || holiday
                    ? 'bg-slate-200 dark:bg-slate-700'
                    : ''
                }`}
              >
                <div className="text-sm">{slot.dayOfMonth}</div>
                <div className="font-normal">
                  {holiday ? 'Feriado' : DAYS[slot.dowIdx].short}
                </div>
              </th>
            );
          })}
          <th className="px-2 py-1.5 font-semibold">Dias</th>
        </tr>
      </thead>
      <tbody>
        {grid.rows.map(({ employee, cells, workedDays }) => (
          <tr
            key={employee.id}
            className="border-t border-slate-200 dark:border-slate-800"
          >
            <th className="sticky left-0 z-10 bg-white dark:bg-slate-900 px-3 py-1 text-left font-normal border-r border-slate-200 dark:border-slate-800">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                {employee.name}
              </div>
              <div className="text-slate-500 dark:text-slate-400">
                {employee.role}
              </div>
            </th>
            {cells.map((cell, idx) => {
              const slot = grid.slots[idx];
              return (
                <td
                  key={slot.dateIso}
                  className="p-0 border-r border-slate-100 dark:border-slate-800"
                >
                  <button
                    type="button"
                    disabled={cell.kind === 'absence'}
                    onClick={() => onSelect(employee, slot)}
                    aria-label={`${employee.name}, dia ${slot.dayOfMonth}: ${getCellText(cell).replace('\n', ' às ')}`}
                    className={`w-full h-11 px-0.5 whitespace-pre-line leading-tight text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 ${
                      CELL_STYLES[cell.kind]
                    } ${
                      cell.kind === 'absence'
                        ? ''
                        : 'cursor-pointer hover:bg-emerald-100 dark:hover:bg-emerald-950'
                    }`}
                  >
                    {getCellText(cell)}
                  </button>
                </td>
              );
            })}
            <td className="px-2 text-center font-semibold text-slate-800 dark:text-slate-100">
              {workedDays}
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t-2 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200">
          <th className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-left font-semibold">
            Pessoas no dia
          </th>
          {grid.staff.map(({ count, min }, idx) => (
            <td
              key={grid.slots[idx].dateIso}
              title={min > 0 ? `Mínimo: ${min}` : undefined}
              className={`text-center font-semibold ${
                count < min
                  ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200'
                  : ''
              }`}
            >
              {min === 0 && count === 0
                ? '–'
                : count < min
                  ? `${count}/${min}`
                  : count}
            </td>
          ))}
          <td />
        </tr>
      </tfoot>
    </table>
  </div>
);

/** Versão em papel: preto no branco e sem os controles da tela. */
const PrintableMonth: React.FC<{
  scale: ScaleRecord;
  grid: MonthGridData;
  monthLabel: string;
}> = ({ scale, grid, monthLabel }) => (
  <div className="month-print hidden print:block text-black">
    <h1 className="text-base font-bold">
      {scale.scaleName} — {monthLabel}
    </h1>
    <p className="text-xs mb-2">
      {[scale.companyName, scale.scaleUnit].filter(Boolean).join(' · ')}
    </p>
    <table className="w-[99.5%] table-fixed border-collapse text-[7px] leading-tight text-center">
      <thead>
        <tr>
          <th className="w-[11%] border border-slate-400 p-0.5 text-left text-[9px]">
            Nome
          </th>
          {grid.slots.map((slot) => (
            <th key={slot.dateIso} className="border border-slate-400 py-0.5">
              {slot.dayOfMonth}
              <br />
              {DAYS[slot.dowIdx].short}
            </th>
          ))}
          <th className="w-[3%] border border-slate-400">Dias</th>
        </tr>
      </thead>
      <tbody>
        {grid.rows.map(({ employee, cells, workedDays }) => (
          <tr key={employee.id} className="break-inside-avoid">
            <th className="border border-slate-400 p-0.5 text-left text-[9px] font-semibold break-words">
              {employee.name}
              <div className="font-normal text-[7px]">{employee.role}</div>
            </th>
            {cells.map((cell, idx) => (
              <td
                key={grid.slots[idx].dateIso}
                className={`border border-slate-400 py-0.5 whitespace-pre-line ${
                  cell.kind === 'work'
                    ? ''
                    : 'bg-slate-200 font-bold [print-color-adjust:exact]'
                }`}
              >
                {getCellText(cell)}
              </td>
            ))}
            <td className="border border-slate-400 text-[9px] font-semibold">
              {workedDays}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    <p className="mt-1 text-[8px]">{GRID_LEGEND}</p>
  </div>
);

const DayEditor: React.FC<{
  scale: ScaleRecord;
  employee: Employee;
  slot: CalendarSlot;
  onSave: (cell: ShiftCell) => void;
  onClose: () => void;
}> = ({ scale, employee, slot, onSave, onClose }) => {
  const current = getCellForSlot(employee, slot);
  const usual = Object.values(employee.weeks[0])
    .concat(...employee.weeks.slice(1).map((w) => Object.values(w)))
    .find((c) => c.working);
  const suggested = current?.working ? current : usual;
  const [working, setWorking] = useState(Boolean(current?.working));
  const [start, setStart] = useState(
    suggested?.start ?? scale.operation[slot.dowIdx].open
  );
  const [end, setEnd] = useState(
    suggested?.end ?? scale.operation[slot.dowIdx].close
  );

  return (
    <Dialog
      title={`${employee.name} — ${DAYS[slot.dowIdx].label}, ${slot.dateBr}`}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ working, start, end });
        }}
        className="space-y-4"
      >
        <div className="flex gap-6 text-sm text-slate-800 dark:text-slate-100">
          {[
            { value: true, label: 'Trabalha' },
            { value: false, label: 'Folga' },
          ].map((option) => (
            <label
              key={option.label}
              className="inline-flex items-center gap-2 cursor-pointer"
            >
              <input
                type="radio"
                name="working"
                autoFocus={working === option.value}
                checked={working === option.value}
                onChange={() => setWorking(option.value)}
                className="w-4 h-4 accent-emerald-600"
              />
              {option.label}
            </label>
          ))}
        </div>
        {working && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Entrada">
              <input
                type="time"
                required
                value={start}
                onChange={(e) => setStart(e.target.value)}
                className={inputClass}
              />
            </Field>
            <Field label="Saída">
              <input
                type="time"
                required
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
        )}
        <div className="flex items-center justify-end gap-3">
          <button type="button" onClick={onClose} className={linkButtonClass}>
            Cancelar
          </button>
          <button type="submit" className={primaryButtonClass}>
            Salvar
          </button>
        </div>
      </form>
    </Dialog>
  );
};
