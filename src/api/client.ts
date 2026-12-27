export class ApiError extends Error {
  constructor(
    /** 0: não houve resposta do servidor. */
    readonly status: number,
    message: string,
    readonly body?: unknown
  ) {
    super(message);
  }
}

let sessionExpiredListener: () => void = () => {};

/** Avisa quando o servidor pede login no meio do uso. */
export function onSessionExpired(listener: () => void): void {
  sessionExpiredListener = listener;
}

export async function api<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        'X-CalcEscala': '1',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      0,
      'Sem conexão com o servidor. Confira a internet e tente de novo.'
    );
  }
  const data: unknown = await res.json().catch(() => undefined);
  if (res.ok && data !== undefined) return data as T;
  if (res.status === 401 && path !== '/login' && path !== '/setup') {
    sessionExpiredListener();
  }
  const message = (data as { error?: string } | undefined)?.error;
  throw new ApiError(
    res.status,
    message ?? 'O servidor não respondeu como esperado. Tente de novo.',
    data
  );
}

export function errorMessage(err: unknown): string {
  return err instanceof ApiError
    ? err.message
    : 'Algo deu errado. Tente de novo.';
}
