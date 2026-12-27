import React from 'react';
import { CalendarDays } from 'lucide-react';

export const AuthLayout: React.FC<{
  title: string;
  hint?: string;
  children: React.ReactNode;
}> = ({ title, hint, children }) => (
  <div className="min-h-screen flex flex-col items-center justify-center gap-6 bg-slate-50 dark:bg-slate-950 p-4 text-slate-900 dark:text-slate-100">
    <div className="flex items-center gap-2 text-lg font-bold">
      <CalendarDays className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
      CalcEscala
    </div>
    <main className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          {title}
        </h1>
        {hint && (
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {hint}
          </p>
        )}
      </div>
      {children}
    </main>
  </div>
);
