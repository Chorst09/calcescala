import React from 'react';
import { createPortal } from 'react-dom';

export const inputClass =
  'max-w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-50';

export const primaryButtonClass =
  'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900';

export const secondaryButtonClass =
  'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500';

export const linkButtonClass =
  'text-sm font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer';

export const cardClass =
  'relative rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5';

export const headCellClass =
  'px-2 py-2 text-left text-xs font-semibold text-slate-500 dark:text-slate-400';

export const Field: React.FC<{
  label: string;
  className?: string;
  children: React.ReactNode;
}> = ({ label, className = '', children }) => (
  <label className={`flex min-w-0 flex-col gap-1 ${className}`}>
    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
      {label}
    </span>
    {children}
  </label>
);

export const StepHeading: React.FC<{ title: string; hint: string }> = ({
  title,
  hint,
}) => (
  <div>
    <h2 className="text-xl font-bold text-slate-900 dark:text-white">{title}</h2>
    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{hint}</p>
  </div>
);

export const Notice: React.FC<{
  tone: 'warning' | 'error' | 'success';
  children: React.ReactNode;
}> = ({ tone, children }) => {
  const tones = {
    warning:
      'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200',
    error:
      'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200',
    success:
      'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',
  };
  return (
    <div className={`rounded-lg border px-4 py-3 text-sm ${tones[tone]}`}>
      {children}
    </div>
  );
};

export const Dialog: React.FC<{
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: React.ReactNode;
}> = ({ title, onClose, wide = false, children }) =>
  // No <body>, para o cabeçalho fixo não limitar a área da janela.
  createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${wide ? 'max-w-3xl' : 'max-w-md'} max-h-full overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-5 shadow-2xl space-y-4`}
      >
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          {title}
        </h3>
        {children}
      </div>
    </div>,
    document.body
  );
