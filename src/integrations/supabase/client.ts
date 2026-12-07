import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(url && anonKey);

/**
 * Cliente público: utiliza somente a chave anon/publishable.
 * A chave service_role nunca deve ser usada no frontend.
 */
export const supabase = createClient(url ?? 'http://localhost:54321', anonKey ?? 'public-anon-key-not-configured', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
  },
});
