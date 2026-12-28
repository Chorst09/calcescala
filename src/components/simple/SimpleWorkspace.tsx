import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Moon,
  Pencil,
  Plus,
  Settings2,
  Sun,
} from 'lucide-react';
import { MONTH_NAMES_PT } from '../../constants/brazilHolidays';
import type {
  EmployeeAbsence,
  ScaleCalculationResult,
  ScaleRecord,
} from '../../types/wfm';
import {
  findPreviousMonth,
  getSeriesId,
  hasShifts,
} from '../../utils/scaleWorkflow';
import { getScaleCalendarPeriod } from '../../utils/wfmEngine';
import { HoursStep } from './HoursStep';
import { ScheduleStep } from './ScheduleStep';
import { TeamStep } from './TeamStep';
import { TimeOffStep } from './TimeOffStep';
import {
  Dialog,
  Field,
  Notice,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
} from './ui';

interface SimpleWorkspaceProps {
  accountMenu: React.ReactNode;
  scale: ScaleRecord;
  scales: ScaleRecord[];
  calc: ScaleCalculationResult;
  saveState: 'saved' | 'saving' | 'failed';
  onUpdateScale: (updater: (prev: ScaleRecord) => ScaleRecord) => void;
  onSwitchScale: (scaleId: string) => Promise<void>;
  onOpenMonth: (year: number, month: number) => Promise<void>;
  onCreateScale: (fields: {
    companyName: string;
    scaleName: string;
    scaleUnit: string;
  }) => Promise<void>;
  onAddAbsence: (absence: EmployeeAbsence) => void;
  onRemoveAbsence: (absenceId: string) => void;
  /** Muda todos os meses da escala aberta. */
  onUpdateSeries: (change: (scale: ScaleRecord) => ScaleRecord) => void;
  onGenerate: (options: { keepEdits: boolean }) => Promise<void>;
  onToggleDarkMode: () => void;
  onOpenAdvanced: () => void;
}

const STEPS = [
  'Equipe',
  'Horários e mínimo por dia',
  'Férias e folgas',
  'Gerar e imprimir',
];

const SAVE_LABELS = {
  saved: 'Salvo',
  saving: 'Salvando…',
  failed: 'Não foi possível salvar',
};

/** Uma entrada por escala: o mês aberto ou, nas demais, o mês mais recente. */
function listSeries(scales: ScaleRecord[], active: ScaleRecord): ScaleRecord[] {
  const monthOf = (s: ScaleRecord) =>
    (s.calendarYear ?? 2026) * 12 + (s.calendarMonth ?? 12);
  const bySeries = new Map<string, ScaleRecord>();
  scales.forEach((s) => {
    const current = bySeries.get(getSeriesId(s));
    if (!current || monthOf(s) > monthOf(current)) {
      bySeries.set(getSeriesId(s), s);
    }
  });
  bySeries.set(getSeriesId(active), active);
  return [...bySeries.values()].sort((a, b) =>
    a.scaleName.localeCompare(b.scaleName, 'pt-BR')
  );
}

export const SimpleWorkspace: React.FC<SimpleWorkspaceProps> = ({
  accountMenu,
  scale,
  scales,
  calc,
  saveState,
  onUpdateScale,
  onSwitchScale,
  onOpenMonth,
  onCreateScale,
  onAddAbsence,
  onRemoveAbsence,
  onUpdateSeries,
  onGenerate,
  onToggleDarkMode,
  onOpenAdvanced,
}) => {
  const [step, setStep] = useState(() => (hasShifts(scale) ? 3 : 0));
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const previous = useMemo(
    () => findPreviousMonth(scale, scales),
    [scale, scales]
  );
  const { year, month } = getScaleCalendarPeriod(scale);

  const goTo = (next: number) => {
    setStep(next);
    window.scrollTo(0, 0);
  };

  const shiftMonth = (delta: number) => {
    const target = new Date(year, month - 1 + delta, 1);
    onOpenMonth(target.getFullYear(), target.getMonth() + 1);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 print:bg-white text-slate-900 dark:text-slate-100">
      <header className="no-print border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-[1500px] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-end gap-x-4 gap-y-3">
          <Field label="Escala">
            <select
              value={scale.id}
              onChange={(e) => onSwitchScale(e.target.value)}
              className={`${inputClass} sm:max-w-72`}
            >
              {listSeries(scales, scale).map((s) => (
                <option key={s.id} value={s.id}>
                  {[s.scaleName, s.companyName].filter(Boolean).join(' — ')}
                </option>
              ))}
            </select>
          </Field>
          <button
            type="button"
            aria-label="Mudar o nome da escala"
            title="Mudar o nome da escala"
            onClick={() => setRenaming(true)}
            className={`${secondaryButtonClass} !p-2.5 -ml-2`}
          >
            <Pencil className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className={`${secondaryButtonClass} !py-2`}
          >
            <Plus className="w-4 h-4" />
            Nova escala
          </button>

          <div className="flex items-center gap-1" role="group" aria-label="Mês">
            <button
              type="button"
              aria-label="Mês anterior"
              onClick={() => shiftMonth(-1)}
              className={`${secondaryButtonClass} !p-2.5`}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <span className="w-40 text-center text-sm font-bold" aria-live="polite">
              {MONTH_NAMES_PT[month - 1]} de {year}
            </span>
            <button
              type="button"
              aria-label="Próximo mês"
              onClick={() => shiftMonth(1)}
              className={`${secondaryButtonClass} !p-2.5`}
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <span
              role="status"
              className={`text-xs ${
                saveState === 'failed'
                  ? 'font-semibold text-red-700 dark:text-red-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {SAVE_LABELS[saveState]}
            </span>
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label={scale.darkMode ? 'Usar tema claro' : 'Usar tema escuro'}
              className={`${secondaryButtonClass} !p-2.5`}
            >
              {scale.darkMode ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={onOpenAdvanced}
              className={`${secondaryButtonClass} !py-2`}
            >
              <Settings2 className="w-4 h-4" />
              Avançado
            </button>
            {accountMenu}
          </div>
        </div>
      </header>

      <main className="max-w-[1500px] mx-auto px-4 sm:px-6 py-6 space-y-6 print:p-0 print:max-w-none">
        <nav aria-label="Passos" className="no-print">
          <ol className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {STEPS.map((label, idx) => {
              const active = idx === step;
              return (
                <li key={label}>
                  <button
                    type="button"
                    onClick={() => goTo(idx)}
                    aria-current={active ? 'step' : undefined}
                    className={`w-full h-full flex items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm font-semibold cursor-pointer ${
                      active
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span
                      className={`flex w-6 h-6 shrink-0 items-center justify-center rounded-full text-xs ${
                        active
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    {label}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {saveState === 'failed' && (
          <Notice tone="error">
            As últimas alterações ainda não foram gravadas. Não feche esta
            página: o sistema tenta de novo a cada 5 segundos. Se continuar,
            confira a internet.
          </Notice>
        )}

        <div key={scale.id}>
          {step === 0 && (
            <TeamStep scale={scale} onUpdateScale={onUpdateScale} />
          )}
          {step === 1 && (
            <HoursStep scale={scale} onUpdateScale={onUpdateScale} />
          )}
          {step === 2 && (
            <TimeOffStep
              scale={scale}
              onUpdateScale={onUpdateScale}
              onAddAbsence={onAddAbsence}
              onRemoveAbsence={onRemoveAbsence}
            />
          )}
          {step === 3 && (
            <ScheduleStep
              scale={scale}
              calc={calc}
              previous={previous}
              onUpdateScale={onUpdateScale}
              onGenerate={onGenerate}
            />
          )}
        </div>

        <div className="no-print flex justify-between gap-3">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => goTo(step - 1)}
              className={secondaryButtonClass}
            >
              <ArrowLeft className="w-4 h-4" />
              Voltar
            </button>
          ) : (
            <span />
          )}
          {step < STEPS.length - 1 && (
            <button
              type="button"
              onClick={() => goTo(step + 1)}
              className={primaryButtonClass}
            >
              Continuar
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </main>

      {creating && (
        <ScaleDialog
          title="Nova escala"
          submitLabel="Criar escala"
          initial={{
            scaleName: '',
            companyName: scale.companyName ?? '',
            scaleUnit: '',
          }}
          onClose={() => setCreating(false)}
          onSubmit={async (fields) => {
            await onCreateScale(fields);
            setCreating(false);
            goTo(0);
          }}
        />
      )}
      {renaming && (
        <ScaleDialog
          title="Dados da escala"
          submitLabel="Salvar"
          initial={{
            scaleName: scale.scaleName,
            companyName: scale.companyName ?? '',
            scaleUnit: scale.scaleUnit,
          }}
          onClose={() => setRenaming(false)}
          onSubmit={async (fields) => {
            onUpdateSeries((s) => ({ ...s, ...fields }));
            setRenaming(false);
          }}
        />
      )}
    </div>
  );
};

const ScaleDialog: React.FC<{
  title: string;
  submitLabel: string;
  initial: { scaleName: string; companyName: string; scaleUnit: string };
  onClose: () => void;
  onSubmit: SimpleWorkspaceProps['onCreateScale'];
}> = ({ title, submitLabel, initial, onClose, onSubmit }) => {
  const [scaleName, setScaleName] = useState(initial.scaleName);
  const [companyName, setCompanyName] = useState(initial.companyName);
  const [scaleUnit, setScaleUnit] = useState(initial.scaleUnit);

  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!scaleName.trim()) return;
          onSubmit({
            scaleName: scaleName.trim(),
            companyName: companyName.trim(),
            scaleUnit: scaleUnit.trim(),
          });
        }}
        className="space-y-3"
      >
        <Field label="Nome da escala">
          <input
            autoFocus
            required
            value={scaleName}
            onChange={(e) => setScaleName(e.target.value)}
            placeholder="Ex.: Atendimento"
            className={inputClass}
          />
        </Field>
        <Field label="Empresa">
          <input
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Setor ou unidade (opcional)">
          <input
            value={scaleUnit}
            onChange={(e) => setScaleUnit(e.target.value)}
            placeholder="Ex.: Loja Centro"
            className={inputClass}
          />
        </Field>
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Cancelar
          </button>
          <button type="submit" className={primaryButtonClass}>
            {submitLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
};
