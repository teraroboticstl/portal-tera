import { uploadToGoogleDrive } from './googleDriveClient.js';
import { supabase } from './supabaseClient.js';
import { withMemberIdentities } from './memberIdentity.js';
import { adaptedEntities } from './adapters/base44ToSupabaseAdapter.js';

/**
 * SHIM DE COMPATIBILIDADE - PORTAL TERA
 * 
 * Este arquivo foi reescrito para eliminar COMPLETAMENTE a dependência do SDK `@base44/sdk`.
 * Todas as chamadas herdadas feitas por componentes React e hooks de consulta ao objeto `base44`
 * são interceptadas e mapeadas diretamente para as APIs nativas do Supabase (Auth, Database e Storage).
 * 
 * Isso possibilita que o Portal Tera continue compilando sem erros e com todas as páginas 100%
 * operacionais durante o processo de migração definitiva.
 */

// Mock de logs silencioso para o NavigationTracker
const appLogsShim = {
  async logUserInApp(pageName) {
    // Apenas loga no console para desenvolvimento, sem dependências
    console.log(`[Navigation Tracker] Membro visualizou a página: ${pageName}`);
    return { success: true };
  }
};

// Integrações de arquivos pelo backend do Drive institucional
const integrationsShim = {
  Core: {
    /**
     * Faz upload autenticado pelo backend, preservando a classificação de acesso.
     * Mapeia para a assinatura do SDK antigo para não quebrar as chamadas existentes.
     */
    async UploadFile({ file, context = 'seasons', program, subfolder = 'Registros' }) {
      const result=await uploadToGoogleDrive({file,context,program,subfolder});
      if(!result?.fileId || !/^[a-zA-Z0-9_-]+$/.test(result.fileId))throw new Error('O servidor não confirmou o arquivo. Tente novamente.');
      return {file_url:'/api/media/'+result.fileId};
    }
  }
};

// E-mails dos administradores seed
const SEED_ADMIN_EMAILS = ['teraroboticstl@gmail.com', 'nathannovaes16@gmail.com'];

// Autenticação integrada diretamente com Supabase Auth e Profiles
const authShim = {
  /**
   * Retorna o usuário logado atualmente no Supabase com seu perfil completo.
   */
  async me() {
    try {
      // 1. Tentar obter o usuário da sessão em cache local primeiro
      const { data: { session } } = await supabase.auth.getSession();
      let user = session?.user;

      if (!user) {
        const { data: { user: authUser }, error } = await supabase.auth.getUser();
        if (error || !authUser) return null;
        user = authUser;
      }

      // 2. Buscar dados complementares da tabela de perfis (profiles)
      const { data: profile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle();

      const {data: access, error: accessError} = await supabase.rpc('ava_identity');
      const isSeedAdmin = user.email && SEED_ADMIN_EMAILS.includes(user.email.toLowerCase());
      const role = profile?.role || (isSeedAdmin ? 'admin' : 'aluno');
      const memberRole = profile?.member_role || (role === 'admin' || isSeedAdmin ? 'admin' : role === 'mentor' ? 'member' : 'user');
      const status = profile?.status || (role === 'admin' || isSeedAdmin ? 'approved' : 'pending');

      const googleAvatarUrl = user.user_metadata?.avatar_url || user.user_metadata?.picture || null;
      const profileAvatarUrl = profile?.avatar_url || null;
      const effectiveAvatarUrl = googleAvatarUrl || profileAvatarUrl || '';

      const [identity] = await withMemberIdentities(supabase,[{
        ...(profile || {}),
        id: user.id,
        email: user.email,
        full_name: profile?.full_name || user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0] || 'Membro do Portal',
        google_avatar_url: googleAvatarUrl,
        avatar_url: effectiveAvatarUrl,
        category: profile?.category || 'Geral',
        program: profile?.program || 'Geral',
        created_at: user.created_at,
        role,
        member_role: memberRole,
        status,
        portal_internal: !accessError && access?.portal_internal === true,
        portal_can_edit: !accessError && access?.portal_can_edit === true,
        access_level: access?.access_level || 'public',
        ava_status: access?.ava_status || 'pending',
        ava_admin: !accessError && access?.ava_admin === true,
        user_metadata: user.user_metadata
      }]);
      return identity;
    } catch (err) {
      console.warn('[Supabase Auth Shim] Falha ao recuperar perfil do usuário:', err);
      return null;
    }
  },

  /**
   * Verifica se existe um usuário autenticado.
   */
  async isAuthenticated() {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      return !!session;
    } catch {
      return false;
    }
  },

  /**
   * Atualiza os dados cadastrais do perfil do próprio usuário no Supabase.
   */
  async updateMe(payload) {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user || (await supabase.auth.getUser()).data?.user;
    if (!user) throw new Error('Usuário não autenticado no Supabase');

    const { data, error } = await supabase
      .from('profiles')
      .update(payload)
      .eq('id', user.id)
      .select()
      .maybeSingle();

    if (error) {
      console.error('[Supabase Auth Shim] Erro ao atualizar perfil:', error);
      throw error;
    }
    return data;
  },

  /**
   * Executa o logout no Supabase Auth.
   */
  async logout(redirectTo = '/') {
    console.log('[Supabase Auth Shim] Executando logout...');
    await supabase.auth.signOut();
    const destination = !redirectTo || redirectTo === '/Home' ? '/' : redirectTo;
    window.location.href = destination;
  },

  /**
   * Redireciona para o login do Google OAuth via Supabase.
   */
  async redirectToLogin(redirectTo = window.location.href) {
    console.log('[Supabase Auth Shim] Redirecionando para login com Google...');
    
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
      console.error('[Supabase Auth Shim] Erro ao iniciar login com Google:', error.message);
      throw error;
    }
  }
};

// Exportar o cliente fake de compatibilidade apontado para o Supabase
export const base44 = {
  entities: adaptedEntities,
  auth: authShim,
  appLogs: appLogsShim,
  integrations: integrationsShim
};
