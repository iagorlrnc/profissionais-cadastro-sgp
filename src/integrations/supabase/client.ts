import { createClient } from '@supabase/supabase-js';

// Referências literais: o Next.js substitui as variáveis NEXT_PUBLIC_* no build
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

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
