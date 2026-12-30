import {
  createClient,
  type SupabaseClient,
  type SupabaseClientOptions,
} from '@supabase/supabase-js';
import type { Database } from '../types/database';
import { getSupabaseEnv, type EnvValidationResult } from './env';

type ClientFactory<TClient> = (
  url: string,
  key: string,
  options: SupabaseClientOptions<'public'>,
) => TClient;

const CLIENT_OPTIONS: SupabaseClientOptions<'public'> = {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
};

export function createTypedSupabaseClient<
  TClient = SupabaseClient<Database>,
>(
  env: EnvValidationResult,
  factory?: ClientFactory<TClient>,
): TClient | null {
  if (!env.ok) {
    return null;
  }

  if (factory) {
    return factory(
      env.config.supabaseUrl,
      env.config.supabaseAnonKey,
      CLIENT_OPTIONS,
    );
  }

  return createClient<Database>(
    env.config.supabaseUrl,
    env.config.supabaseAnonKey,
    CLIENT_OPTIONS,
  ) as TClient;
}

let hasInitializedClient = false;
let cachedClient: SupabaseClient<Database> | null = null;

export function getSupabaseClient(): SupabaseClient<Database> | null {
  if (!hasInitializedClient) {
    cachedClient = createTypedSupabaseClient(getSupabaseEnv());
    hasInitializedClient = true;
  }

  return cachedClient;
}
