import React from 'react';
import { Menu, Sparkles } from 'lucide-react';
import type { WorkspaceTab } from '../types/wfm';

interface TopBarProps {
  activeTab: WorkspaceTab;
  isDark: boolean;
  onSelectTab: (tab: WorkspaceTab) => void;
  onGenerateCycle: () => void;
  onOpenMobileMenu: () => void;
}

const NAV_ITEMS: { id: WorkspaceTab; label: string }[] = [
  { id: 'overview', label: 'Visão Geral' },
  { id: 'team', label: 'Funcionários' },
  { id: 'matrix', label: 'Grade 4 Semanas' },
  { id: 'generated', label: 'Escalas geradas' },
  { id: 'analytics', label: 'Curva & Custos' },
  { id: 'database', label: 'Banco de Dados' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  isDark,
  onSelectTab,
  onGenerateCycle,
  onOpenMobileMenu,
}) => {
  return (
    <header className={`sticky top-0 z-40 no-print transition-colors duration-200 ${
      isDark
        ? 'bg-slate-900 text-white border-b border-slate-800'
        : 'bg-white text-slate-900 border-b border-slate-200'
    }`}>
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-6">
        <button
          type="button"
          onClick={() => onSelectTab('overview')}
          className={`text-lg font-extrabold tracking-tight whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-md ${
            isDark ? 'text-white' : 'text-emerald-700'
          }`}
        >
          WFM Pro
        </button>

        <nav
          aria-label="Navegação principal"
          className="hidden md:flex items-center gap-4 lg:gap-5 h-full"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`h-full inline-flex items-center text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                  isActive
                    ? isDark
                      ? 'border-emerald-400 text-white font-semibold'
                      : 'border-emerald-500 text-emerald-700 font-semibold'
                    : isDark
                      ? 'border-transparent text-slate-300 hover:text-white hover:border-slate-600'
                      : 'border-transparent text-slate-500 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onGenerateCycle}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Gerar Escala</span>
          </button>
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Abrir menu"
            className={`lg:hidden p-2 rounded-lg cursor-pointer transition-colors ${
              isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Mobile Nav Row */}
      <div className={`md:hidden border-t px-4 py-2 flex items-center gap-2 overflow-x-auto ${
        isDark ? 'border-slate-800' : 'border-slate-200'
      }`}>
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isActive
                  ? isDark
                    ? 'bg-slate-800 text-white font-semibold'
                    : 'bg-emerald-50 text-emerald-700 font-semibold'
                  : isDark
                    ? 'text-slate-300 hover:text-white'
                    : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </header>
  );
};
