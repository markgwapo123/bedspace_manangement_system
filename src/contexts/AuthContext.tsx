import type { Session } from '@supabase/supabase-js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  fetchMyAuthContext,
  provisionLandlordProfile,
  registerLandlordAccount,
  signInWithEmailPassword,
  signOutAccount,
} from '../lib/auth';
import { getSupabaseClient } from '../lib/supabase';
import type {
  AuthContextData,
  LandlordRegistrationInput,
} from '../types/auth';

export type AuthStatus =
  | 'loading'
  | 'unconfigured'
  | 'unauthenticated'
  | 'needs_onboarding'
  | 'error'
  | 'authenticated';

export interface AuthContextValue {
  readonly status: AuthStatus;
  readonly authContext: AuthContextData | null;
  readonly authError?: string | null;
  readonly pendingSignupIntent?: 'LANDLORD' | 'TENANT' | null;
  readonly signIn: (
    email: string,
    password: string,
  ) => Promise<{ error: string | null }>;
  readonly registerLandlord: (input: LandlordRegistrationInput) => Promise<{
    needsEmailConfirmation: boolean;
    error: string | null;
  }>;
  readonly completeLandlordOnboarding: (params: {
    fullName: string;
    businessName: string;
    phone?: string;
  }) => Promise<{ error: string | null }>;
  readonly signOut: () => Promise<void>;
  readonly refreshAuthContext: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { readonly children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [authContext, setAuthContext] = useState<AuthContextData | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [pendingSignupIntent, setPendingSignupIntent] = useState<
    'LANDLORD' | 'TENANT' | null
  >(null);
  const requestIdRef = useRef(0);
  const authContextRef = useRef<AuthContextData | null>(null);

  const commitAuthenticated = useCallback((ctx: AuthContextData) => {
    authContextRef.current = ctx;
    setAuthContext(ctx);
    setAuthError(null);
    setPendingSignupIntent(null);
    setStatus('authenticated');
  }, []);

  const syncSession = useCallback(
    async (session: Session | null) => {
      const reqId = ++requestIdRef.current;

      if (!session) {
        if (requestIdRef.current === reqId) {
          authContextRef.current = null;
          setAuthContext(null);
          setAuthError(null);
          setPendingSignupIntent(null);
          setStatus('unauthenticated');
        }
        return;
      }

      const { data, error } = await fetchMyAuthContext();
      if (requestIdRef.current !== reqId) return;

      if (error) {
        // Keep existing authenticated session intact on background refresh failures
        if (authContextRef.current) {
          return;
        }
        setAuthError(error);
        setStatus('error');
        return;
      }

      if (data) {
        commitAuthenticated(data);
        return;
      }

      // Profile is genuinely absent (!error && data === null): finish pending landlord signup
      const meta = session.user.user_metadata as
        | Record<string, unknown>
        | undefined;
      if (
        meta?.signup_intent === 'LANDLORD' &&
        typeof meta.full_name === 'string' &&
        typeof meta.business_name === 'string'
      ) {
        const provisioned = await provisionLandlordProfile({
          fullName: meta.full_name,
          businessName: meta.business_name,
          phone: typeof meta.phone === 'string' ? meta.phone : undefined,
          timezone:
            typeof meta.timezone === 'string' ? meta.timezone : undefined,
        });
        if (requestIdRef.current !== reqId) return;
        if (provisioned.data) {
          commitAuthenticated(provisioned.data);
          return;
        }
        if (provisioned.error) {
          setAuthError(provisioned.error);
          setStatus('error');
          return;
        }
      }

      authContextRef.current = null;
      setAuthContext(null);
      setAuthError(null);
      setPendingSignupIntent(
        meta?.signup_intent === 'TENANT'
          ? 'TENANT'
          : meta?.signup_intent === 'LANDLORD'
            ? 'LANDLORD'
            : null,
      );
      setStatus('needs_onboarding');
    },
    [commitAuthenticated],
  );

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) {
      authContextRef.current = null;
      setAuthContext(null);
      setAuthError(null);
      setStatus('unconfigured');
      return;
    }

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, session) => {
      void syncSession(session);
    });

    return () => {
      requestIdRef.current += 1;
      subscription.unsubscribe();
    };
  }, [syncSession]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const result = await signInWithEmailPassword(email, password);
      if (result.error) {
        return { error: result.error };
      }
      await syncSession(result.session);
      return { error: null };
    },
    [syncSession],
  );

  const registerLandlord = useCallback(
    async (input: LandlordRegistrationInput) => {
      const result = await registerLandlordAccount(input);
      if (result.authContext) {
        requestIdRef.current += 1;
        commitAuthenticated(result.authContext);
      }
      return {
        needsEmailConfirmation: result.needsEmailConfirmation,
        error: result.error,
      };
    },
    [commitAuthenticated],
  );

  const completeLandlordOnboarding = useCallback(
    async (params: {
      fullName: string;
      businessName: string;
      phone?: string;
    }) => {
      const result = await provisionLandlordProfile(params);
      if (result.data) {
        requestIdRef.current += 1;
        commitAuthenticated(result.data);
      }
      return { error: result.error };
    },
    [commitAuthenticated],
  );

  const signOut = useCallback(async () => {
    requestIdRef.current += 1;
    await signOutAccount();
    authContextRef.current = null;
    setAuthContext(null);
    setAuthError(null);
    setPendingSignupIntent(null);
    setStatus('unauthenticated');
  }, []);

  const refreshAuthContext = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) return;
    const { data } = await client.auth.getSession();
    await syncSession(data.session);
  }, [syncSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      authContext,
      authError,
      pendingSignupIntent,
      signIn,
      registerLandlord,
      completeLandlordOnboarding,
      signOut,
      refreshAuthContext,
    }),
    [
      status,
      authContext,
      authError,
      pendingSignupIntent,
      signIn,
      registerLandlord,
      completeLandlordOnboarding,
      signOut,
      refreshAuthContext,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
