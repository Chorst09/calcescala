import React, { useCallback, useEffect, useState } from 'react';
import App from '../../App';
import { api, errorMessage, onSessionExpired } from '../../api/client';
import {
  type LocalData,
  isExampleScale,
  isWorthImporting,
  readLocalData,
  wasLocalDataImported,
} from '../../db/localScales';
import { readDarkMode, wfmDb } from '../../db/wfmDatabase';
import type { SessionInfo, SessionUser } from '../../types/api';
import { Dialog, primaryButtonClass } from '../simple/ui';
import { AccountMenu } from './AccountMenu';
import { AuthLayout } from './AuthLayout';
import { LoginForm, PasswordForm, SetupForm } from './forms';
import { LocalImport } from './LocalImport';

/** Dados deste navegador que vale a pena oferecer; nulo quando não há nada. */
async function findLocalData(): Promise<LocalData | null> {
  if (wasLocalDataImported()) return null;
  try {
    const data = await readLocalData();
    const scales = data.scales.filter(isWorthImporting);
    return scales.some((s) => !isExampleScale(s)) ? { ...data, scales } : null;
  } catch {
    return null;
  }
}

export const AuthGate: React.FC = () => {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  /** undefined enquanto procura. */
  const [localData, setLocalData] = useState<LocalData | null | undefined>();

  const loadSession = useCallback(async () => {
    setError('');
    try {
      setSession(await api<SessionInfo>('GET', '/session'));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', readDarkMode());
    onSessionExpired(() => setExpired(true));
    void loadSession();
    void findLocalData().then(setLocalData);
  }, [loadSession]);

  const user = session?.user ?? null;
  const signIn = (next: SessionUser) =>
    setSession({ user: next, needsSetup: false });

  const logout = async () => {
    try {
      await api('POST', '/logout');
      window.location.reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (error) {
    return (
      <AuthLayout title="Não foi possível abrir o sistema" hint={error}>
        <button
          type="button"
          onClick={() => void loadSession()}
          className={primaryButtonClass}
        >
          Tentar de novo
        </button>
      </AuthLayout>
    );
  }
  if (!session || localData === undefined) return null;
  if (!user) {
    return session.needsSetup ? (
      <AuthLayout
        title="Criar a primeira conta"
        hint="Ela é a conta do RH, que depois cria as contas dos assistentes."
      >
        <SetupForm onDone={signIn} />
      </AuthLayout>
    ) : (
      <AuthLayout title="Entrar">
        <LoginForm onDone={signIn} />
      </AuthLayout>
    );
  }
  if (user.mustChangePassword) {
    return (
      <AuthLayout
        title="Crie a sua senha"
        hint="Você entrou com uma senha provisória. Escolha uma que só você saiba."
      >
        <PasswordForm currentLabel="Senha provisória" onDone={signIn} />
      </AuthLayout>
    );
  }
  if (localData) {
    return <LocalImport data={localData} onDone={() => setLocalData(null)} />;
  }

  wfmDb.setUser(user.id);
  return (
    <>
      <App accountMenu={<AccountMenu user={user} onLogout={logout} />} />
      {expired && (
        // A tela continua montada atrás, com o que ainda não foi gravado.
        <Dialog title="Entre de novo para continuar" onClose={() => {}}>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Seu acesso venceu ou a senha foi trocada. O que está na tela
            continua aqui.
          </p>
          <LoginForm
            email={user.email}
            onDone={(next) => {
              // Outra pessoa entrou: nada da anterior pode ficar na tela.
              if (next.id !== user.id) {
                window.location.reload();
                return;
              }
              setExpired(false);
              signIn(next);
            }}
          />
        </Dialog>
      )}
    </>
  );
};
