const getEnvVar = (key: string): string => {
  try {
    const metaEnv = typeof import.meta !== 'undefined' && (import.meta as any)?.env ? (import.meta as any).env : undefined;
    if (metaEnv && metaEnv[key]) {
      return metaEnv[key];
    }
  } catch (_) {}
  if (typeof process !== 'undefined' && process?.env && process.env[key]) {
    return process.env[key];
  }
  return '';
};

export let supabaseUrl = getEnvVar('VITE_SUPABASE_URL') || getEnvVar('SUPABASE_URL') || '';
export let supabaseAnonKey = getEnvVar('VITE_SUPABASE_PUBLISHABLE_KEY') || getEnvVar('VITE_SUPABASE_ANON_KEY') || getEnvVar('SUPABASE_ANON_KEY') || '';
export const supabaseServiceKey = getEnvVar('SUPABASE_SERVICE_ROLE_KEY') || '';

export let isSupabaseConfigured = Boolean(
  supabaseUrl && 
  supabaseAnonKey && 
  !supabaseUrl.includes('example.supabase.co')
);

let _configPromise: Promise<boolean> | null = null;

/**
 * Dynamically resolves Supabase configuration from client env or /api/auth/supabase-config.
 * This guarantees that even if Vite didn't embed SUPABASE_URL / SUPABASE_ANON_KEY at build time,
 * the frontend automatically retrieves the public credentials from the server environment.
 */
export async function ensureSupabaseConfig(): Promise<boolean> {
  if (isSupabaseConfigured) return true;
  if (typeof window === 'undefined') return false;

  if (!_configPromise) {
    _configPromise = fetch('/api/auth/supabase-config')
      .then(async (res) => {
        if (!res.ok) return false;
        const data = await res.json();
        if (data && data.configured && data.supabaseUrl && data.supabaseAnonKey) {
          supabaseUrl = data.supabaseUrl;
          supabaseAnonKey = data.supabaseAnonKey;
          isSupabaseConfigured = true;
          return true;
        }
        return false;
      })
      .catch((err) => {
        console.warn('Could not fetch Supabase configuration from server:', err);
        return false;
      });
  }
  return _configPromise;
}

// Auto-trigger config fetch in browser if not already configured at build time
if (typeof window !== 'undefined' && !isSupabaseConfigured) {
  ensureSupabaseConfig().catch(() => {});
}
