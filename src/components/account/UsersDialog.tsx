import React, { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type { UserAccount, UserRole } from '../../types/api';
import {
  Dialog,
  Field,
  Notice,
  inputClass,
  linkButtonClass,
  primaryButtonClass,
  secondaryButtonClass,
} from '../simple/ui';
import { useSubmit } from './forms';

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'RH',
  assistant: 'Assistente',
};

interface Credentials {
  name: string;
  email: string;
  password: string;
}

export const UsersDialog: React.FC<{
  currentUserId: string;
  onClose: () => void;
}> = ({ currentUserId, onClose }) => {
  const [users, setUsers] = useState<UserAccount[] | null>(null);
  const [error, setError] = useState('');
  const [credentials, setCredentials] = useState<Credentials | null>(null);

  const run = useCallback(async (action: () => Promise<unknown>) => {
    setError('');
    try {
      await action();
      setUsers(await api<UserAccount[]>('GET', '/users'));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void run(async () => {});
  }, [run]);

  const update = (user: UserAccount, fields: Partial<UserAccount>) =>
    run(() => api('PATCH', `/users/${user.id}`, fields));

  const resetPassword = (user: UserAccount) =>
    run(async () => {
      const { password } = await api<{ password: string }>(
        'POST',
        `/users/${user.id}/password`
      );
      setCredentials({ name: user.name, email: user.email, password });
    });

  return (
    <Dialog title="Contas de acesso" onClose={onClose} wide>
      {credentials && (
        <Notice tone="success">
          <p>
            Passe estes dados para {credentials.name}. A senha provisória não
            aparece de novo, e o sistema pede uma nova no primeiro acesso.
          </p>
          <p className="mt-2 select-all font-mono">
            {credentials.email}
            <br />
            {credentials.password}
          </p>
        </Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}

      <ul className="max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
        {users?.map((user) => (
          <li
            key={user.id}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 text-sm"
          >
            <div className={`min-w-0 flex-1 ${user.active ? '' : 'opacity-60'}`}>
              <div className="font-semibold truncate">
                {user.name}
                {!user.active && ' (sem acesso)'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {user.email}
              </div>
            </div>
            {user.id === currentUserId ? (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {ROLE_LABELS[user.role]} (você)
              </span>
            ) : (
              <>
                <select
                  aria-label={`Perfil de ${user.name}`}
                  value={user.role}
                  onChange={(e) =>
                    update(user, { role: e.target.value as UserRole })
                  }
                  className={`${inputClass} !py-1.5`}
                >
                  <option value="assistant">{ROLE_LABELS.assistant}</option>
                  <option value="admin">{ROLE_LABELS.admin}</option>
                </select>
                <button
                  type="button"
                  onClick={() => resetPassword(user)}
                  className={linkButtonClass}
                >
                  Nova senha
                </button>
                <button
                  type="button"
                  onClick={() => update(user, { active: !user.active })}
                  className={linkButtonClass}
                >
                  {user.active ? 'Tirar acesso' : 'Devolver acesso'}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>

      <NewUserForm
        onCreated={(created) => {
          setCredentials(created);
          void run(async () => {});
        }}
      />
      <div className="flex justify-end">
        <button type="button" onClick={onClose} className={secondaryButtonClass}>
          Fechar
        </button>
      </div>
    </Dialog>
  );
};

const NewUserForm: React.FC<{
  onCreated: (credentials: Credentials) => void;
}> = ({ onCreated }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('assistant');
  const { busy, error, submit } = useSubmit(async () => {
    const res = await api<{ user: UserAccount; password: string }>(
      'POST',
      '/users',
      { name, email, role }
    );
    onCreated({ ...res.user, password: res.password });
    setName('');
    setEmail('');
    setRole('assistant');
  });
  return (
    <form
      onSubmit={submit}
      className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4"
    >
      <h4 className="text-sm font-bold">Nova conta</h4>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <Field label="Nome">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="E-mail">
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Perfil">
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className={inputClass}
          >
            <option value="assistant">{ROLE_LABELS.assistant}</option>
            <option value="admin">{ROLE_LABELS.admin}</option>
          </select>
        </Field>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Os dois perfis veem escalas, salários e custos. Só o RH cria contas.
      </p>
      <button type="submit" disabled={busy} className={primaryButtonClass}>
        {busy ? 'Criando…' : 'Criar conta'}
      </button>
    </form>
  );
};
