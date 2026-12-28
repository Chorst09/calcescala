import React from 'react';
import {
  BookOpen,
  Building2,
  CalendarDays,
  CalendarX2,
  ChartColumn,
  Clock,
  Database,
  History,
  Users,
  WalletCards,
  ArrowLeftRight,
} from 'lucide-react';
import type { ScaleRecord, WorkspaceTab } from '../../types/wfm';
import { getGenerationStatus } from '../../utils/scaleWorkflow';
import { getScaleCalendarPeriod } from '../../utils/wfmEngine';

interface HomeItem {
  id: WorkspaceTab;
  title: string;
  text: string;
  icon: React.ComponentType<{ className?: string }>;
}

const MAIN_ITEMS: HomeItem[] = [
  {
    id: 'schedule',
    title: 'Escala do mês',
    text: 'Gerar, ajustar, imprimir e baixar o resumo para a folha.',
    icon: CalendarDays,
  },
  {
    id: 'people',
    title: 'Equipe',
    text: 'Incluir pessoas, cargos, admissão e desligamento.',
    icon: Users,
  },
  {
    id: 'hours',
    title: 'Horários',
    text: 'Tipo de escala, abertura, fechamento e mínimo por dia.',
    icon: Clock,
  },
  {
    id: 'timeoff',
    title: 'Férias, folgas e feriados',
    text: 'Lançar ausências, folga preferida e feriados sem expediente.',
    icon: CalendarX2,
  },
];

const OTHER_ITEMS: HomeItem[] = [
  {
    id: 'analytics',
    title: 'Custos e cobertura',
    text: 'Folha estimada, extras e cobertura por hora.',
    icon: ChartColumn,
  },
  {
    id: 'team',
    title: 'Salários e fichas',
    text: 'Salário, contrato e horário de cada funcionário.',
    icon: WalletCards,
  },
  {
    id: 'hr',
    title: 'Férias vencidas, cargos e trocas',
    text: 'Prazos de férias, mínimo por cargo e troca de turno.',
    icon: ArrowLeftRight,
  },
  {
    id: 'overview',
    title: 'Empresas e configurações',
    text: 'Cadastrar empresas e ver todas as escalas.',
    icon: Building2,
  },
  {
    id: 'generated',
    title: 'Histórico de escalas',
    text: 'Abrir ou baixar escalas já geradas.',
    icon: History,
  },
  {
    id: 'database',
    title: 'Backup, cópias e exclusão',
    text: 'Guardar cópia, duplicar ou excluir escalas.',
    icon: Database,
  },
  {
    id: 'docs',
    title: 'Regras trabalhistas',
    text: 'Consulta sobre jornada, folgas e adicionais.',
    icon: BookOpen,
  },
];

const STATUS_TEXT = {
  empty: 'ainda não foi gerada',
  outdated: 'precisa ser gerada de novo',
  current: 'está gerada',
};

const cardButtonClass =
  'flex w-full h-full items-start gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-left cursor-pointer hover:border-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500';

/** Página inicial: nenhuma função aberta, só a escolha do que fazer. */
export const HomePage: React.FC<{
  scale: ScaleRecord;
  onSelect: (tab: WorkspaceTab) => void;
}> = ({ scale, onSelect }) => (
  <div className="space-y-8">
    <div>
      <h1 className="text-2xl font-bold">O que você quer fazer?</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        {scale.scaleName}: {scale.employees.length}{' '}
        {scale.employees.length === 1 ? 'pessoa' : 'pessoas'} na equipe. A escala
        de {getScaleCalendarPeriod(scale).monthLabel}{' '}
        {STATUS_TEXT[getGenerationStatus(scale)]}.
      </p>
    </div>

    <ul className="grid gap-4 sm:grid-cols-2">
      {MAIN_ITEMS.map(({ id, title, text, icon: Icon }) => (
        <li key={id}>
          <button
            type="button"
            onClick={() => onSelect(id)}
            className={`${cardButtonClass} p-6`}
          >
            <Icon className="w-8 h-8 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              <span className="block text-lg font-bold">{title}</span>
              <span className="mt-1 block text-sm text-slate-600 dark:text-slate-400">
                {text}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>

    <section className="space-y-3">
      <h2 className="text-base font-bold">Outras funções</h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {OTHER_ITEMS.map(({ id, title, text, icon: Icon }) => (
          <li key={id}>
            <button
              type="button"
              onClick={() => onSelect(id)}
              className={`${cardButtonClass} p-4`}
            >
              <Icon className="w-5 h-5 mt-0.5 shrink-0 text-slate-500 dark:text-slate-400" />
              <span>
                <span className="block text-sm font-semibold">{title}</span>
                <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-400">
                  {text}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  </div>
);
