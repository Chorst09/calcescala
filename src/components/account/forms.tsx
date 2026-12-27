import React, { useState } from 'react';
import { api, errorMessage } from '../../api/client';
import type { SessionInfo, SessionUser } from '../../types/api';
import { Field, Notice, inputClass, primaryButtonClass } from '../simple/ui';

const PASSWORD_HINT = 'Use pelo menos 10 caracteres.';

/** Envia o formulário, impede envio duplo e mostra o erro do servidor. */
export function useSubmit(action: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, submit };
}

const TextField: React.FC<
  { label: string } & React.InputHTMLAttributes<HTMLInputElement>
> = ({ label, ...input }) => (
  <Field label={label}>
    <input required className={inputClass} {...input} />
  </Field>
);

interface FormProps {
  onDone: (user: SessionUser) => void;
}

export const LoginForm: React.FC<FormProps & { email?: string }> = ({
  onDone,
  email: initialEmail = '',
}) => {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const { busy, error, submit } = useSubmit(async () => {
    const res = await api<SessionInfo>('POST', '/login', { email, password });
    onDone(res.user!);
  });
  return (
    <form onSubmit={submit} className="space-y-3">
      {error && <Notice tone="error">{error}</Notice>}
      <TextField
        label="E-mail"
        type="email"
        autoComplete="username"
        autoFocus={!initialEmail}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <TextField
        label="Senha"
        type="password"
        autoComplete="current-password"
        autoFocus={Boolean(initialEmail)}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <button
        type="submit"
        disabled={busy}
        className={`${primaryButtonClass} w-full`}
      >
        {busy ? 'Entrando…' : 'Entrar'}
      </button>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Esqueceu a senha ou não tem conta? Peça ao RH.
      </p>
    </form>
  );
};

export const SetupForm: React.FC<FormProps> = ({ onDone }) => {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, submit } = useSubmit(async () => {
    const res = await api<SessionInfo>('POST', '/setup', {
      code,
      name,
      email,
      password,
    });
    onDone(res.user!);
  });
  return (
    <form onSubmit={submit} className="space-y-3">
      {error && <Notice tone="error">{error}</Notice>}
      <TextField
        label="Código de instalação (está no servidor)"
        autoFocus
        autoComplete="off"
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      <TextField
        label="Seu nome"
        autoComplete="name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <TextField
        label="E-mail"
        type="email"
        autoComplete="username"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <TextField
        label="Crie uma senha"
        type="password"
        autoComplete="new-password"
        minLength={10}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {PASSWORD_HINT}
      </p>
      <button
        type="submit"
        disabled={busy}
        className={`${primaryButtonClass} w-full`}
      >
        {busy ? 'Criando…' : 'Criar conta e entrar'}
      </button>
    </form>
  );
};

export const PasswordForm: React.FC<FormProps & { currentLabel?: string }> = ({
  onDone,
  currentLabel = 'Senha atual',
}) => {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const { busy, error, submit } = useSubmit(async () => {
    const res = await api<SessionInfo>('POST', '/password', { current, next });
    onDone(res.user!);
  });
  return (
    <form onSubmit={submit} className="space-y-3">
      {error && <Notice tone="error">{error}</Notice>}
      <TextField
        label={currentLabel}
        type="password"
        autoComplete="current-password"
        autoFocus
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
      />
      <TextField
        label="Senha nova"
        type="password"
        autoComplete="new-password"
        minLength={10}
        value={next}
        onChange={(e) => setNext(e.target.value)}
      />
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {PASSWORD_HINT}
      </p>
      <button
        type="submit"
        disabled={busy}
        className={`${primaryButtonClass} w-full`}
      >
        {busy ? 'Salvando…' : 'Salvar senha nova'}
      </button>
    </form>
  );
};
