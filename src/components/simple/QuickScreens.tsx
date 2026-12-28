import React, { useMemo } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { MONTH_NAMES_PT } from '../../constants/brazilHolidays';
import type {
  EmployeeAbsence,
  ScaleCalculationResult,
  ScaleRecord,
  WorkspaceTab,
} from '../../types/wfm';
import { findPreviousMonth } from '../../utils/scaleWorkflow';
import { getScaleCalendarPeriod } from '../../utils/wfmEngine';
import { HoursStep } from './HoursStep';
import { ScheduleStep } from './ScheduleStep';
import { TeamStep } from './TeamStep';
import { TimeOffStep } from './TimeOffStep';
import { primaryButtonClass, secondaryButtonClass } from './ui';

const QUICK_TABS: WorkspaceTab[] = ['schedule', 'people', 'hours', 'timeoff'];

export const isQuickTab = (tab: WorkspaceTab) => QUICK_TABS.includes(tab);

interface QuickScreensProps {
  scale: ScaleRecord;
  scales: ScaleRecord[];
  calc: ScaleCalculationResult;
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  onUpdateScale: (updater: (prev: ScaleRecord) => ScaleRecord) => void;
  onOpenMonth: (year: number, month: number) => Promise<void>;
  onAddAbsence: (absence: EmployeeAbsence) => void;
  onRemoveAbsence: (absenceId: string) => void;
  onGenerate: (options: { keepEdits: boolean }) => Promise<void>;
}

/** Telas do grupo "Montagem rápida" do menu lateral. */
export const QuickScreens: React.FC<QuickScreensProps> = ({
  scale,
  scales,
  calc,
  activeTab,
  onSelectTab,
  onUpdateScale,
  onOpenMonth,
  onAddAbsence,
  onRemoveAbsence,
  onGenerate,
}) => {
  const previous = useMemo(
    () => findPreviousMonth(scale, scales),
    [scale, scales]
  );
  const { year, month } = getScaleCalendarPeriod(scale);

  const shiftMonth = (delta: number) => {
    const target = new Date(year, month - 1 + delta, 1);
    void onOpenMonth(target.getFullYear(), target.getMonth() + 1);
  };

  return (
    <div className="space-y-6">
      <div
        className="no-print flex items-center gap-1"
        role="group"
        aria-label="Mês"
      >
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
          onSelectTab={onSelectTab}
        />
      )}

      {activeTab !== 'schedule' && (
        <div className="no-print flex flex-wrap items-center justify-end gap-3">
          <span className="text-sm text-slate-500 dark:text-slate-400">
            As mudanças são salvas sozinhas.
          </span>
          <button
            type="button"
            onClick={() => onSelectTab('schedule')}
            className={primaryButtonClass}
          >
            Ver a escala
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
