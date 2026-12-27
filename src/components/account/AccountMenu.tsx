import React, { useEffect, useRef, useState } from 'react';
import { UserRound } from 'lucide-react';
import type { SessionUser } from '../../types/api';
import { Dialog, secondaryButtonClass } from '../simple/ui';
import { PasswordForm } from './forms';
import { UsersDialog } from './UsersDialog';

const itemClass =
  'w-full px-4 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer';

export const AccountMenu: React.FC<{
  user: SessionUser;
  onLogout: () => void;
}> = ({ user, onLogout }) => {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<'users' | 'password' | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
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

  const openDialog = (name: 'users' | 'password') => {
    setOpen(false);
    setDialog(name);
  };

  return (
    <>
      <div ref={menuRef} className="relative">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={`${secondaryButtonClass} !py-2`}
        >
          <UserRound className="w-4 h-4" />
          <span className="max-w-32 truncate">{user.name.split(' ')[0]}</span>
        </button>
        {open && (
          <div className="absolute right-0 top-full z-40 mt-1 w-56 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1 text-slate-800 dark:text-slate-100 shadow-xl">
            <div className="px-4 py-2 text-xs text-slate-500 dark:text-slate-400 truncate">
              {user.email}
            </div>
            {user.role === 'admin' && (
              <button
                type="button"
                className={itemClass}
                onClick={() => openDialog('users')}
              >
                Contas de acesso
              </button>
            )}
            <button
              type="button"
              className={itemClass}
              onClick={() => openDialog('password')}
            >
              Trocar senha
            </button>
            <button type="button" className={itemClass} onClick={onLogout}>
              Sair
            </button>
          </div>
        )}
      </div>
      {dialog === 'users' && (
        <UsersDialog currentUserId={user.id} onClose={() => setDialog(null)} />
      )}
      {dialog === 'password' && (
        <Dialog title="Trocar senha" onClose={() => setDialog(null)}>
          <PasswordForm onDone={() => setDialog(null)} />
        </Dialog>
      )}
    </>
  );
};
