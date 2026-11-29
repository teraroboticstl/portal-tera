import React, { createContext, useState, useContext, useEffect, useCallback } from 'react';
import { supabase } from '@/api/supabaseClient';
import { withMemberIdentities } from '@/api/memberIdentity';

const AuthContext = createContext();

// E-mails dos administradores seed
export const SEED_ADMIN_EMAILS = ['teraroboticstl@gmail.com', 'nathannovaes16@gmail.com'];

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const userRef = React.useRef(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [isLoadingPublicSettings, setIsLoadingPublicSettings] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [appPublicSettings, setAppPublicSettings] = useState({ id: 'supabase-portal', public_settings: {} });

  const fetchAndSetProfile = useCallback(async (authUser, options = {}) => {
    const { isInitial = false } = options;
    try {
      if (isInitial) {
        setIsLoadingAuth(true);
      }
      // Buscar dados do perfil na tabela public.profiles
      const { data: profile, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', authUser.id)
        .maybeSingle();

      if (error) {
        console.warn('[AuthContext] Aviso ao buscar perfil na tabela profiles:', error.message);
      }

      const {data: access, error: accessError} = await supabase.rpc('ava_identity');
      const isSeedAdmin = authUser.email && SEED_ADMIN_EMAILS.includes(authUser.email.toLowerCase());
      const role = profile?.role || (isSeedAdmin ? 'admin' : 'aluno');
      const memberRole = profile?.member_role || (role === 'admin' || isSeedAdmin ? 'admin' : role === 'mentor' ? 'member' : 'user');
      const status = profile?.status || (role === 'admin' || isSeedAdmin ? 'approved' : 'pending');

      const googleAvatarUrl = authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture || null;
      const profileAvatarUrl = profile?.avatar_url || null;
      const effectiveAvatarUrl = googleAvatarUrl || profileAvatarUrl || '';

      // Se existir o perfil e houver foto do Google, sincroniza assincronamente com profiles.avatar_url
      if (!accessError && access?.access_level !== 'management_readonly' && profile && googleAvatarUrl && profile.avatar_url !== googleAvatarUrl) {
        supabase
          .from('profiles')
          .update({ avatar_url: googleAvatarUrl })
          .eq('id', authUser.id)
          .then(() => {
            console.log('[AuthContext] Foto Google sincronizada com profiles.avatar_url');
          })
          .catch((syncErr) => {
            console.warn('[AuthContext] Aviso ao sincronizar avatar_url:', syncErr?.message);
          });
      }

      const [userProfile] = await withMemberIdentities(supabase,[{
        ...(profile || {}),
        id: authUser.id,
        email: authUser.email,
        full_name: profile?.full_name || authUser.user_metadata?.full_name || authUser.user_metadata?.name || authUser.email?.split('@')[0] || 'Membro do Portal',
        google_avatar_url: googleAvatarUrl,
        avatar_url: effectiveAvatarUrl,
        category: profile?.category || 'Geral',
        program: profile?.program || 'Geral',
        created_at: authUser.created_at,
        role,
        member_role: memberRole,
        status,
        portal_internal: !accessError && access?.portal_internal === true,
        portal_can_edit: !accessError && access?.portal_can_edit === true,
        access_level: access?.access_level || 'public',
        ava_status: access?.ava_status || 'pending',
        ava_admin: !accessError && access?.ava_admin === true,
        user_metadata: authUser.user_metadata
      }]);

      userRef.current = userProfile;
      setUser(userProfile);
      setIsAuthenticated(true);
      setAuthError(null);
      return userProfile;
    } catch (err) {
      console.error('[AuthContext] Falha ao processar perfil do usuário:', err);
      userRef.current = null;
      setUser(null);
      setIsAuthenticated(false);
      return null;
    } finally {
      if (isInitial) {
        setIsLoadingAuth(false);
      }
    }
  }, []);

  const checkUserSession = useCallback(async () => {
    try {
      setIsLoadingAuth(true);
      const { data: { session }, error } = await supabase.auth.getSession();
      
      if (error) {
        console.warn('[AuthContext] Sessão não encontrada ou expirada:', error.message);
        userRef.current = null;
        setUser(null);
        setIsAuthenticated(false);
        setIsLoadingAuth(false);
        return;
      }

      if (session?.user) {
        await fetchAndSetProfile(session.user, { isInitial: true });
      } else {
        userRef.current = null;
        setUser(null);
        setIsAuthenticated(false);
        setIsLoadingAuth(false);
      }
    } catch (error) {
      console.error('[AuthContext] Falha ao checar estado inicial de autenticação:', error);
      userRef.current = null;
      setUser(null);
      setIsAuthenticated(false);
      setIsLoadingAuth(false);
    }
  }, [fetchAndSetProfile]);

  useEffect(() => {
    // 1. Verificar a sessão atual na inicialização
    checkUserSession();

    // 2. Escutar mudanças no estado de autenticação (sign in, sign out, token refresh)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      console.log(`[Supabase Auth] Evento recebido: ${event}`);
      if (event === 'SIGNED_OUT' || !session) {
        userRef.current = null;
        setUser(null);
        setIsAuthenticated(false);
        setIsLoadingAuth(false);
        return;
      }

      if (session?.user) {
        // Se já tivermos um usuário autenticado carregado na memória, não reativamos isLoadingAuth: true
        // Isso impede a desmontagem do app inteiro e perda de formulários ao alternar de aba no navegador
        const isInitial = !userRef.current;
        await fetchAndSetProfile(session.user, { isInitial });
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [checkUserSession, fetchAndSetProfile]);

  useEffect(()=>{
    const update=async()=>{
      const {data:{session}}=await supabase.auth.getSession();
      if(session?.user)await fetchAndSetProfile(session.user);
    };
    window.addEventListener('tera:member-identity-updated',update);
    return ()=>window.removeEventListener('tera:member-identity-updated',update);
  },[fetchAndSetProfile]);

  const logout = async (shouldRedirect = true) => {
    try {
      console.log('[AuthContext] Executando logout no Supabase Auth...');
      await supabase.auth.signOut();
      setUser(null);
      setIsAuthenticated(false);
      
      if (shouldRedirect) {
        window.location.href = '/';
      }
    } catch (err) {
      console.error('[AuthContext] Erro ao realizar logout:', err);
    }
  };

  const navigateToLogin = async (redirectTo = window.location.href) => {
    try {
      console.log('[AuthContext] Redirecionando para login com Google...');
      const targetUrl = redirectTo && redirectTo.startsWith('http')
        ? redirectTo
        : `${window.location.origin}${!redirectTo || redirectTo === '/' ? '' : (redirectTo.startsWith('/') ? redirectTo : '/' + redirectTo)}`;

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: targetUrl
        }
      });

      if (error) {
        throw error;
      }
    } catch (err) {
      console.error('[AuthContext] Falha ao redirecionar para login:', err.message);
      setAuthError({
        type: 'auth_failed',
        message: 'Falha ao iniciar autenticação com o Google'
      });
    }
  };

  const refreshProfile = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) {
      return await fetchAndSetProfile(session.user);
    }
    return null;
  };

  const checkAppState = async () => {
    await checkUserSession();
  };

  return (
    <AuthContext.Provider value={{ 
      user, 
      isAuthenticated, 
      isLoadingAuth,
      isLoadingPublicSettings,
      authError,
      appPublicSettings,
      logout,
      navigateToLogin,
      refreshProfile,
      checkAppState
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
