import React, { useMemo, useState } from 'react';
import { FileDown, FileSpreadsheet, Printer, Sparkles, Users } from 'lucide-react';
import type { CalendarSlot } from '../../constants/brazilHolidays';
import { DAYS } from '../../constants/wfmRules';
import type {
  Employee,
  ScaleCalculationResult,
  ScaleRecord,
  ShiftCell,
  WorkspaceTab,
} from '../../types/wfm';
import { getCellForSlot } from '../../utils/calendarWeeks';
import {
  GRID_LEGEND,
  buildMonthGrid,
  getCellText,
  type DayCell,
  type MonthGridData,
} from '../../utils/monthGrid';
import { buildMonthSummary, buildMonthSummaryCsv } from '../../utils/monthSummary';
import { buildMonthlyPdf } from '../../utils/monthlyPdf';
import {
  buildIndividualSchedulesPdf,
  sanitizeFileName,
} from '../../utils/pdfExporter';
import {
  applyDayChanges,
  getGenerationStatus,
  getManualEdits,
  getMonthBoundaryAlerts,
  getNewProblems,
  getScheduleAlerts,
  hasManualEdits,
  setDayCell,
  suggestCover,
  type DayChange,
} from '../../utils/scaleWorkflow';
import { formatDuration, getScaleCalendarPeriod } from '../../utils/wfmEngine';
import {
  Dialog,
  Field,
  Notice,
  StepHeading,
  cardClass,
  headCellClass,
  inputClass,
  linkButtonClass,
  primaryButtonClass,
  secondaryButtonClass,
} from './ui';

interface ScheduleStepProps {
  scale: ScaleRecord;
  calc: ScaleCalculationResult;
  /** Mês anterior da mesma escala, para conferir a virada. */
  previous?: ScaleRecord;
  onUpdateScale: (updater: (prev: ScaleRecord) => ScaleRecord) => void;
  onGenerate: (options: { keepEdits: boolean }) => Promise<void>;
  onSelectTab: (tab: WorkspaceTab) => void;
}

const VISIBLE_ALERTS = 4;

const CELL_STYLES: Record<DayCell['kind'], string> = {
  work: 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100',
  rest: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-semibold',
  absence:
    'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 font-semibold',
  closed: 'bg-slate-50 dark:bg-slate-950 text-slate-400 dark:text-slate-600',
  inactive: 'bg-slate-200 dark:bg-slate-800',
};

export const ScheduleStep: React.FC<ScheduleStepProps> = ({
  scale,
  calc,
  previous,
  onUpdateScale,
  onGenerate,
  onSelectTab,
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
  const edits = useMemo(() => getManualEdits(scale), [scale]);
  const editCount = [...edits.values()].reduce((sum, days) => sum + days.size, 0);
  const provisionalNames = scale.employees.filter((e) =>
    /^Colaborador \d+$/.test(e.name.trim())
  ).length;
  const alerts = [
    ...getMonthBoundaryAlerts(scale, previous),
    ...getScheduleAlerts(calc.alerts),
  ];
  const visibleAlerts = showAllAlerts ? alerts : alerts.slice(0, VISIBLE_ALERTS);
  const isOpenSomeDay = scale.operation.some((o) => o.active);
  const canGenerate = scale.employees.length > 0 && isOpenSomeDay;

  const generate = async (keepEdits: boolean) => {
    setConfirming(false);
    setError('');
    try {
      await onGenerate({ keepEdits });
    } catch {
      setError('Não foi possível gerar a escala. Tente de novo.');
    }
  };

  const downloadPdf = (build: typeof buildMonthlyPdf) => {
    setError('');
    try {
      const { doc, fileName } = build(scale);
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
              ? 'Confira a equipe e os horários e gere a escala do mês inteiro.'
              : 'Clique em um dia para ajustar o turno de alguém.'
          }
        />

        {!canGenerate && (
          <Notice tone="warning">
            {scale.employees.length === 0
              ? 'Para começar, adicione quem trabalha nesta escala. '
              : 'Marque pelo menos um dia aberto para gerar a escala. '}
            <button
              type="button"
              onClick={() =>
                onSelectTab(scale.employees.length === 0 ? 'people' : 'hours')
              }
              className="font-semibold underline cursor-pointer"
            >
              {scale.employees.length === 0 ? 'Cadastrar pessoas' : 'Abrir Horários'}
            </button>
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
                : generate(false)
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
                onClick={() => downloadPdf(buildMonthlyPdf)}
                className={secondaryButtonClass}
              >
                <FileDown className="w-4 h-4" />
                Baixar PDF
              </button>
              <button
                type="button"
                onClick={() => downloadPdf(buildIndividualSchedulesPdf)}
                title="Um PDF com uma página por pessoa e espaço para assinatura"
                className={secondaryButtonClass}
              >
                <Users className="w-4 h-4" />
                Escalas para assinar
              </button>
            </>
          )}
        </div>

        {status !== 'empty' && provisionalNames > 0 && (
          <Notice tone="warning">
            {provisionalNames === 1
              ? '1 pessoa ainda está com nome provisório'
              : `${provisionalNames} pessoas ainda estão com nome provisório`}{' '}
            (“Colaborador 1”). Troque pelo nome real antes de
            imprimir.{' '}
            <button
              type="button"
              onClick={() => onSelectTab('people')}
              className="font-semibold underline cursor-pointer"
            >
              Trocar os nomes
            </button>
          </Notice>
        )}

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
            edits={edits}
            onSelect={(employee, slot) => setEditing({ employee, slot })}
          />
          <p className="no-print text-xs text-slate-500 dark:text-slate-400">
            {GRID_LEGEND}
            {editCount > 0 && ' · • = ajustado à mão'}
          </p>
          <MonthSummary scale={scale} calc={calc} />
          <PrintableMonth scale={scale} grid={grid} monthLabel={monthLabel} />
        </>
      )}

      {confirming && (
        <Dialog
          title="Gerar a escala de novo?"
          onClose={() => setConfirming(false)}
        >
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {editCount > 0
              ? `Você ajustou ${editCount === 1 ? '1 dia' : `${editCount} dias`} à mão. Se mantiver, o sistema refaz só o resto da escala em volta deles.`
              : 'Se houver ajustes feitos à mão neste mês, eles serão substituídos pela nova escala.'}
          </p>
          <div className="flex flex-wrap justify-end gap-3">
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
              onClick={() => generate(false)}
              className={
                editCount > 0 ? secondaryButtonClass : primaryButtonClass
              }
            >
              {editCount > 0 ? 'Descartar ajustes' : 'Gerar de novo'}
            </button>
            {editCount > 0 && (
              <button
                type="button"
                onClick={() => generate(true)}
                className={primaryButtonClass}
              >
                Manter ajustes
              </button>
            )}
          </div>
        </Dialog>
      )}

      {editing && (
        <DayEditor
          scale={scale}
          employee={editing.employee}
          slot={editing.slot}
          previous={previous}
          onClose={() => setEditing(null)}
          onSave={(changes) => {
            onUpdateScale((prev) => applyDayChanges(prev, changes));
            setEditing(null);
          }}
        />
      )}
    </div>
  );
};

const MonthTable: React.FC<{
  grid: MonthGridData;
  holidays: Map<string, { name: string; closed?: boolean }>;
  edits: Map<string, Map<string, ShiftCell>>;
  onSelect: (employee: Employee, slot: CalendarSlot) => void;
}> = ({ grid, holidays, edits, onSelect }) => (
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
              const locked = cell.kind === 'absence' || cell.kind === 'inactive';
              const edited = !locked && edits.get(employee.id)?.has(slot.dateIso);
              return (
                <td
                  key={slot.dateIso}
                  className="p-0 border-r border-slate-100 dark:border-slate-800"
                >
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => onSelect(employee, slot)}
                    aria-label={`${employee.name}, dia ${slot.dayOfMonth}: ${getCellText(cell).replace('\n', ' às ')}${edited ? ', ajustado à mão' : ''}`}
                    className={`relative w-full h-11 px-0.5 whitespace-pre-line leading-tight text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 ${
                      CELL_STYLES[cell.kind]
                    } ${
                      locked
                        ? ''
                        : 'cursor-pointer hover:bg-emerald-100 dark:hover:bg-emerald-950'
                    }`}
                  >
                    {edited && (
                      <span
                        aria-hidden="true"
                        className="absolute right-0.5 top-0.5 w-1.5 h-1.5 rounded-full bg-emerald-600"
                      />
                    )}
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
  previous?: ScaleRecord;
  onSave: (changes: DayChange[]) => void;
  onClose: () => void;
}> = ({ scale, employee, slot, previous, onSave, onClose }) => {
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

  const [coverId, setCoverId] = useState('');

  const changed =
    working !== Boolean(current?.working) ||
    (working && (start !== current?.start || end !== current?.end));
  const problems = useMemo(
    () =>
      changed && (!working || (start && end))
        ? getNewProblems(
            scale,
            setDayCell(scale, employee.id, slot, { working, start, end }),
            previous
          )
        : [],
    [scale, previous, employee.id, slot, changed, working, start, end]
  );

  // Ao dar folga a quem trabalharia, oferece quem está de folga para cobrir.
  const freed = Boolean(current?.working) && !working;
  const covers = useMemo(
    () =>
      freed
        ? suggestCover(scale, slot, employee, previous)
        : [],
    [scale, previous, employee, slot, freed]
  );
  const cover = covers.find((c) => c.employee.id === coverId);
  const shownProblems = freed && cover ? cover.problems : problems;
  const day = buildMonthGrid(scale).staff[slot.dayOfMonth - 1];
  const remaining = day.count - 1 + (cover ? 1 : 0);

  return (
    <Dialog
      title={`${employee.name} — ${DAYS[slot.dowIdx].label}, ${slot.dateBr}`}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(
            freed && cover
              ? cover.changes
              : [
                  {
                    employeeId: employee.id,
                    slot,
                    cell: { working, start, end },
                  },
                ]
          );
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
        {freed && covers.length > 0 && (
          <Field label={`Quem cobre das ${current?.start} às ${current?.end}?`}>
            <select
              value={coverId}
              onChange={(e) => setCoverId(e.target.value)}
              className={inputClass}
            >
              <option value="">Ninguém</option>
              {covers.map(({ employee: person, problems: issues, swapSlot }) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                  {person.role ? ` (${person.role})` : ''}
                  {issues.length > 0
                    ? ' — quebra uma regra'
                    : swapSlot
                      ? ` — troca com a folga de ${DAYS[swapSlot.dowIdx].short} ${swapSlot.dateBr}`
                      : ' — pode cobrir'}
                </option>
              ))}
            </select>
          </Field>
        )}
        {freed && cover?.swapSlot && (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {employee.name} trabalha em {cover.swapSlot.dateBr} no lugar de{' '}
            {cover.employee.name}, que folga nesse dia. Ninguém perde folga na
            semana.
          </p>
        )}
        {freed && remaining < day.min && (
          <Notice tone="warning">
            O dia fica com {remaining} de {day.min} pessoas necessárias.
          </Notice>
        )}
        {shownProblems.length > 0 && (
          <Notice tone="warning">
            <p className="font-semibold">Esta mudança cria um problema:</p>
            <ul className="mt-1 list-disc pl-5 space-y-1">
              {shownProblems.map((p) => (
                <li key={`${p.id} ${p.detail}`}>
                  <strong>{p.title}:</strong> {p.detail}
                </li>
              ))}
            </ul>
          </Notice>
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

/** Totais previstos por pessoa, para conferir com o ponto e enviar à folha. */
const MonthSummary: React.FC<{
  scale: ScaleRecord;
  calc: ScaleCalculationResult;
}> = ({ scale, calc }) => {
  const rows = buildMonthSummary(scale, calc);
  const { year, month } = getScaleCalendarPeriod(scale);

  const downloadCsv = () => {
    const url = URL.createObjectURL(
      new Blob([buildMonthSummaryCsv(scale, calc)], {
        type: 'text/csv;charset=utf-8',
      })
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `resumo_${sanitizeFileName(scale.scaleName)}_${year}_${String(month).padStart(2, '0')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const cell = 'px-2 py-2 text-sm text-right tabular-nums';
  return (
    <section className={`no-print ${cardClass} space-y-3`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            Resumo do mês para a folha
          </h3>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Totais previstos na escala. Para pagar, confira com o ponto.
          </p>
        </div>
        <button
          type="button"
          onClick={downloadCsv}
          className={secondaryButtonClass}
        >
          <FileSpreadsheet className="w-4 h-4" />
          Baixar para Excel
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px]">
          <thead>
            <tr>
              <th className={headCellClass}>Nome</th>
              {[
                'Dias',
                'Folgas',
                'Ausências',
                'Horas',
                'Horas extras',
                'Horas noturnas',
                'Domingos',
              ].map((label) => (
                <th key={label} className={`${headCellClass} !text-right`}>
                  {label}
                </th>
              ))}
              <th className={headCellClass}>Feriados trabalhados</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.employee.id}
                className="border-t border-slate-100 dark:border-slate-800"
              >
                <td className="px-2 py-2 text-sm font-medium">
                  {row.employee.name}
                </td>
                <td className={cell}>{row.workedDays}</td>
                <td className={cell}>{row.restDays}</td>
                <td className={cell}>
                  {Object.values(row.absences).reduce((sum, n) => sum + n, 0)}
                </td>
                <td className={cell}>{formatDuration(row.workedMins)}</td>
                <td className={cell}>{formatDuration(row.overtimeMins)}</td>
                <td className={cell}>{formatDuration(row.nightMins)}</td>
                <td className={cell}>{row.sundays}</td>
                <td className="px-2 py-2 text-sm">
                  {[
                    row.holidaysPaid.length > 0 &&
                      `${row.holidaysPaid.join(', ')} em dobro`,
                    row.holidaysCompensated.length > 0 &&
                      `${row.holidaysCompensated.join(', ')} com folga a dar`,
                  ]
                    .filter(Boolean)
                    .join('; ') || '–'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {scale.scaleModel === '12x36' && (
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Na 12x36, as horas extras são o que passa da média semanal no mês
          (Decreto 13.173/2026, art. 3º); elas podem ser compensadas em vez de
          pagas. Confirme na convenção coletiva a regra dos feriados.
        </p>
      )}
    </section>
  );
};
