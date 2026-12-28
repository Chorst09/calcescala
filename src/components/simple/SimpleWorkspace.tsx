import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Moon,
  Pencil,
  Plus,
  Sun,
} from 'lucide-react';
import { MONTH_NAMES_PT } from '../../constants/brazilHolidays';
import type {
  EmployeeAbsence,
  ScaleCalculationResult,
  ScaleRecord,
  WorkspaceTab,
} from '../../types/wfm';
import {
  findPreviousMonth,
  getSeriesId,
} from '../../utils/scaleWorkflow';
import { getScaleCalendarPeriod } from '../../utils/wfmEngine';
import { HomePage } from './HomePage';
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
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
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
  /** Conteúdo das telas do menu "Mais". */
  children: React.ReactNode;
}

const MAIN_TABS: { id: WorkspaceTab; label: string }[] = [
  { id: 'home', label: 'Início' },
  { id: 'schedule', label: 'Escala do mês' },
  { id: 'people', label: 'Equipe' },
  { id: 'hours', label: 'Horários' },
  { id: 'timeoff', label: 'Férias, folgas e feriados' },
];

const MORE_TABS: { id: WorkspaceTab; label: string }[] = [
  { id: 'analytics', label: 'Custos e cobertura' },
  { id: 'team', label: 'Salários e ficha dos funcionários' },
  { id: 'hr', label: 'Férias vencidas, cargos e trocas' },
  { id: 'overview', label: 'Empresas e configurações' },
  { id: 'generated', label: 'Histórico de escalas' },
  { id: 'database', label: 'Backup, cópias e exclusão' },
  { id: 'docs', label: 'Regras trabalhistas' },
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

const tabClass = (active: boolean) =>
  `inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
    active
      ? 'border-emerald-600 bg-emerald-600 text-white'
      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
  }`;

/** Telas de uso eventual, no mesmo menu das principais. */
const MoreMenu: React.FC<{
  activeTab: WorkspaceTab;
  onSelect: (tab: WorkspaceTab) => void;
}> = ({ activeTab, onSelect }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = MORE_TABS.find((t) => t.id === activeTab);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-current={current ? 'page' : undefined}
        onClick={() => setOpen((v) => !v)}
        className={tabClass(Boolean(current))}
      >
        {current ? `Mais: ${current.label}` : 'Mais'}
        <ChevronDown className="w-4 h-4" />
      </button>
      {open && (
        <ul className="absolute left-0 z-30 mt-1 w-72 max-w-[80vw] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1 shadow-xl">
          {MORE_TABS.map(({ id, label }) => (
            <li key={id}>
              <button
                type="button"
                aria-current={activeTab === id ? 'page' : undefined}
                onClick={() => {
                  setOpen(false);
                  onSelect(id);
                }}
                className="w-full px-4 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer aria-[current]:font-semibold"
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export const SimpleWorkspace: React.FC<SimpleWorkspaceProps> = ({
  accountMenu,
  scale,
  scales,
  calc,
  saveState,
  activeTab,
  onSelectTab,
  onUpdateScale,
  onSwitchScale,
  onOpenMonth,
  onCreateScale,
  onAddAbsence,
  onRemoveAbsence,
  onUpdateSeries,
  onGenerate,
  onToggleDarkMode,
  children,
}) => {
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const previous = useMemo(
    () => findPreviousMonth(scale, scales),
    [scale, scales]
  );
  const { year, month } = getScaleCalendarPeriod(scale);

  const goTo = (next: WorkspaceTab) => {
    onSelectTab(next);
    window.scrollTo(0, 0);
  };
  const isMainTab = MAIN_TABS.some((t) => t.id === activeTab);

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
            {accountMenu}
          </div>
        </div>
      </header>

      <main className="max-w-[1500px] mx-auto px-4 sm:px-6 py-6 space-y-6 print:p-0 print:max-w-none">
        {activeTab !== 'home' && (
          <nav
            aria-label="Menu principal"
            className="no-print flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3"
          >
            {MAIN_TABS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => goTo(id)}
                aria-current={activeTab === id ? 'page' : undefined}
                className={tabClass(activeTab === id)}
              >
                {label}
              </button>
            ))}
            <MoreMenu activeTab={activeTab} onSelect={goTo} />
          </nav>
        )}

        {saveState === 'failed' && (
          <Notice tone="error">
            As últimas alterações ainda não foram gravadas. Não feche esta
            página: o sistema tenta de novo a cada 5 segundos. Se continuar,
            confira a internet.
          </Notice>
        )}

        <div key={scale.id}>
          {activeTab === 'home' && <HomePage scale={scale} onSelect={goTo} />}
          {activeTab === 'people' && (
            <TeamStep scale={scale} onUpdateScale={onUpdateScale} />
          )}
          {activeTab === 'hours' && (
            <HoursStep scale={scale} onUpdateScale={onUpdateScale} />
          )}
          {activeTab === 'timeoff' && (
            <TimeOffStep
              scale={scale}
              onUpdateScale={onUpdateScale}
              onAddAbsence={onAddAbsence}
              onRemoveAbsence={onRemoveAbsence}
            />
          )}
          {activeTab === 'schedule' && (
            <ScheduleStep
              scale={scale}
              calc={calc}
              previous={previous}
              onUpdateScale={onUpdateScale}
              onGenerate={onGenerate}
              onSelectTab={goTo}
            />
          )}
          {!isMainTab && <div className="space-y-6">{children}</div>}
        </div>

        {isMainTab && activeTab !== 'home' && activeTab !== 'schedule' && (
          <div className="no-print flex flex-wrap items-center justify-end gap-3">
            <span className="text-sm text-slate-500 dark:text-slate-400">
              As mudanças são salvas sozinhas.
            </span>
            <button
              type="button"
              onClick={() => goTo('schedule')}
              className={primaryButtonClass}
            >
              Ver a escala
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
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
            goTo('people');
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
