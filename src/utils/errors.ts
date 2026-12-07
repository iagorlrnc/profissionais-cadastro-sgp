export interface AppErrorShape {
  message: string;
  /** Erros por campo, chaveados pelo identificador técnico (ex.: PROFISSIONAL_CPF) */
  fields: Record<string, string>;
  code?: string;
}

interface PostgrestLikeError {
  message?: string;
  details?: string | null;
  hint?: string | null;
  code?: string;
}

const KNOWN: Record<string, string> = {
  '42501': 'Você não tem permissão para realizar esta operação.',
  PGRST301: 'Sua sessão expirou. Entre novamente.',
  '23503': 'O registro está relacionado a outros dados e não pode ser removido.',
};

export function parseError(err: unknown): AppErrorShape {
  if (!err) return { message: 'Erro desconhecido.', fields: {} };
  const e = err as PostgrestLikeError & Error;
  let fields: Record<string, string> = {};
  if (e.details && e.details.trim().startsWith('{')) {
    try {
      fields = JSON.parse(e.details);
    } catch {
      fields = {};
    }
  }
  let message = e.message || 'Não foi possível concluir a operação.';
  if (e.hint === 'VALIDATION') {
    message = Object.keys(fields).length > 1 ? 'Alguns campos precisam de correção.' : (Object.values(fields)[0] ?? message.split('\n')[0]);
  } else if (e.code && KNOWN[e.code] && !/[À-ú]/.test(message)) {
    message = KNOWN[e.code];
  } else if (e.code === '23505') {
    message = message.includes('professional_links') ? 'Já existe um vínculo com esta instituição, função e data de ingresso.' : 'Registro duplicado.';
  } else if (/Failed to fetch|NetworkError|Load failed/i.test(message)) {
    message = 'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.';
  } else if (e.code === '42501' || /permission denied|row-level security/i.test(message)) {
    message = KNOWN['42501'];
  }
  return { message, fields, code: e.code };
}

export const errorMessage = (err: unknown) => parseError(err).message;
