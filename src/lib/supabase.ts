// Optional cloud mode. With VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY set, the app asks people
// to sign in, syncs the pipeline through Supabase and (in production) loads lead data from a
// private Storage bucket. Without them it runs fully local, as before.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '');
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null = SUPABASE_URL && SUPABASE_KEY ? createClient(SUPABASE_URL, SUPABASE_KEY) : null;
export const CLOUD = !!supabase;

/** Where lead data comes from: the private bucket (default for production builds) or /data/ (default in dev). */
const source = (import.meta.env.VITE_DATA_SOURCE as string | undefined) ?? (import.meta.env.DEV ? 'local' : 'supabase');
export const DATA_FROM_CLOUD = CLOUD && source === 'supabase';
export const BUCKET = 'lead-data';

export type Member = { email: string; name: string; role: 'admin' | 'member' };
