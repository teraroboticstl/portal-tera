import { validateRegistryImport } from '../lib/teamRegistry.js';

export function createTeamRegistryClient(client) {
  async function request(actor, action, data = {}) {
    try {
      const before = await client.auth.getUser();
      if (!actor || before.error || before.data?.user?.id !== actor) throw Error();
      const response = await client.rpc('team_registry', { p_action: action, p_data: data });
      const after = await client.auth.getUser();
      const packet = response.data;
      if (response.error || after.error || after.data?.user?.id !== actor || packet?.actor !== actor
        || packet?.action !== action || typeof packet.can_read !== 'boolean' || typeof packet.can_edit !== 'boolean') {
        if (response.error?.code === 'PGRST202' || response.error?.code === '42883') throw Object.assign(Error(), { code:'NOT_INSTALLED' });
        throw Error();
      }
      return packet;
    } catch (error) {
      const failure = Error(error.code === 'NOT_INSTALLED' ? 'O cadastro ainda não foi instalado no banco.'
        : 'Não foi possível confirmar o cadastro. Atualize a consulta; outro Técnico pode ter alterado o registro.');
      if (error.code === 'NOT_INSTALLED') failure.code = error.code;
      throw failure;
    }
  }
  return {
    status: actor => request(actor, 'own_status'),
    fill: (actor, data) => request(actor, 'own_fill', data),
    list: (actor, data) => request(actor, 'list', data),
    read: (actor, id) => request(actor, 'read', { id }),
    update: (actor, data) => request(actor, 'update', data),
    users: (actor, search) => request(actor, 'users', { search }),
    link: (actor, data) => request(actor, 'link', data),
    preview: (actor, payload) => request(actor, 'preview_import', validateRegistryImport(payload)),
    import: (actor, payload) => request(actor, 'import', validateRegistryImport(payload)),
    activate: (actor, enabled) => request(actor, 'activate', { enabled }),
  };
}
