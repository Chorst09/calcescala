import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import type { ConflictChoice, ScaleConflict } from '../db/wfmDatabase';
import {
  Dialog,
  Notice,
  primaryButtonClass,
  secondaryButtonClass,
} from './simple/ui';

const ERROR_VISIBLE_MS = 10_000;

export const RequestErrorAlert: React.FC<{
  message: string;
  onClose: () => void;
}> = ({ message, onClose }) => {
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(onClose, ERROR_VISIBLE_MS);
    return () => window.clearTimeout(timer);
    // O tempo conta a partir da mensagem, não de cada renderização.
  }, [message]);

  if (!message) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-lg shadow-xl no-print"
    >
      <Notice tone="error">
        <div className="flex items-start justify-between gap-3">
          <span>{message}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar aviso"
            className="cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </Notice>
    </div>
  );
};

/** Duas pessoas mexeram na mesma escala: quem gravou por último decide. */
export const ConflictDialog: React.FC<{
  conflict: ScaleConflict;
  onAnswer: (choice: ConflictChoice) => void;
}> = ({ conflict, onAnswer }) => {
  const { mine, updatedBy, deleted } = conflict;
  const person = updatedBy || 'Outra pessoa';
  return (
    // Sem botão de fechar: a gravação só continua depois da escolha.
    <Dialog
      title={
        deleted
          ? `${person} excluiu esta escala`
          : `${person} alterou esta escala`
      }
      onClose={() => {}}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {deleted
          ? `A escala "${mine.scaleName}" foi excluída enquanto você editava. Sua última alteração ainda não foi gravada.`
          : `A escala "${mine.scaleName}" mudou enquanto você editava. Sua última alteração ainda não foi gravada. Ficar com a sua versão apaga o que ${updatedBy || 'a outra pessoa'} mudou.`}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={() => onAnswer('mine')}
          className={secondaryButtonClass}
        >
          {deleted ? 'Manter a escala' : 'Ficar com a minha'}
        </button>
        <button
          type="button"
          autoFocus
          onClick={() => onAnswer('theirs')}
          className={primaryButtonClass}
        >
          {deleted ? 'Aceitar a exclusão' : 'Usar a versão nova'}
        </button>
      </div>
    </Dialog>
  );
};
