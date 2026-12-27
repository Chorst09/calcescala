import React, { useState } from 'react';
import { MONTH_NAMES_PT } from '../../constants/brazilHolidays';
import {
  type LocalData,
  isExampleScale,
  markLocalDataImported,
} from '../../db/localScales';
import { wfmDb } from '../../db/wfmDatabase';
import {
  Notice,
  primaryButtonClass,
  secondaryButtonClass,
} from '../simple/ui';
import { AuthLayout } from './AuthLayout';
import { useSubmit } from './forms';

/** Oferece copiar para o banco central as escalas salvas neste navegador. */
export const LocalImport: React.FC<{ data: LocalData; onDone: () => void }> = ({
  data,
  onDone,
}) => {
  const [selected, setSelected] = useState(
    () => new Set(data.scales.filter((s) => !isExampleScale(s)).map((s) => s.id))
  );
  const [done, setDone] = useState(0);
  const { busy, error, submit } = useSubmit(async () => {
    await wfmDb.sync();
    await wfmDb.importLocalData(
      { ...data, scales: data.scales.filter((s) => selected.has(s.id)) },
      setDone
    );
    markLocalDataImported();
    onDone();
  });

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <AuthLayout
      title="Trazer as escalas deste navegador?"
      hint="Estas escalas estavam salvas só neste computador. Ao trazer, toda a equipe passa a ver e editar, inclusive os salários."
    >
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <Notice tone="error">
            {error} O que já foi copiado está salvo; tente de novo para copiar o
            restante.
          </Notice>
        )}
        <ul className="max-h-80 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
          {data.scales.map((scale) => (
            <li key={scale.id}>
              <label className="flex items-start gap-3 px-3 py-2.5 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-1 accent-emerald-600"
                  disabled={busy}
                  checked={selected.has(scale.id)}
                  onChange={() => toggle(scale.id)}
                />
                <span>
                  <span className="font-semibold">
                    {[scale.scaleName, scale.companyName]
                      .filter(Boolean)
                      .join(' — ')}
                  </span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {MONTH_NAMES_PT[(scale.calendarMonth ?? 12) - 1]} de{' '}
                    {scale.calendarYear}, {scale.employees.length}{' '}
                    {scale.employees.length === 1 ? 'pessoa' : 'pessoas'}
                    {isExampleScale(scale) && ' (exemplo do sistema)'}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onDone}
            className={secondaryButtonClass}
          >
            Agora não
          </button>
          <button
            type="submit"
            disabled={busy || selected.size === 0}
            className={primaryButtonClass}
          >
            {busy
              ? `Copiando ${done} de ${selected.size}…`
              : `Trazer ${selected.size} ${selected.size === 1 ? 'escala' : 'escalas'}`}
          </button>
        </div>
      </form>
    </AuthLayout>
  );
};
