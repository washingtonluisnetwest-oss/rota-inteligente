import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const CONFIG_KEY = 'supabase-connection';
type SupabaseConfig = { url: string; anonKey: string };

export let supabase: SupabaseClient | null = null;

function createSupabaseClient(config: SupabaseConfig): SupabaseClient {
  return createClient(config.url, config.anonKey, {
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
}

export async function initializeSupabase(): Promise<void> {
  if (supabase) return;
  const savedConfig = await AsyncStorage.getItem(CONFIG_KEY);
  if (!savedConfig) return;

  const config = JSON.parse(savedConfig) as SupabaseConfig;
  supabase = createSupabaseClient(config);
}

export async function configureSupabase(url: string, anonKey: string): Promise<void> {
  const normalizedUrl = url.trim().replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(normalizedUrl)) {
    throw new Error('Informe a URL HTTPS do seu projeto Supabase.');
  }
  if (!anonKey.trim()) {
    throw new Error('Informe a chave pública (anon ou publishable) do Supabase.');
  }

  const config = { url: normalizedUrl, anonKey: anonKey.trim() };
  await AsyncStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  supabase = createSupabaseClient(config);
}
