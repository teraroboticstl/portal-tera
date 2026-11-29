// UI hints only. The database independently authorizes every operation.
export const REGISTRY_ADMIN_EMAIL = 'teraroboticstl@gmail.com';
export const MEMBERSHIP_STATUSES = [['active','Ativo'],['former','Ex Membro'],['mentor','Mentor'],['visitor','Membro Visitante']];
export const membershipStatusLabel = value => MEMBERSHIP_STATUSES.find(([key])=>key===value)?.[1] || 'Ativo';
export function canShowTeamRegistry(user) {
  return user?.status === 'approved' && (['technician', 'management_readonly'].includes(user.access_level)
    || user.email?.trim().toLowerCase() === REGISTRY_ADMIN_EMAIL);
}
export const isMissingRegistryValue = value => value == null || (typeof value === 'string' && !value.trim());
export function registryEmails(value) {
  return [...new Set(String(value ?? '').split(/[;,\s]+/).map(s => s.trim().toLowerCase())
    .filter(s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)))];
}
export function validateRegistryImport(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.fields) || !value.fields.length || value.fields.length > 100
    || !Array.isArray(value.rows) || !value.rows.length || value.rows.length > 500) throw Error('Importação inválida: use o arquivo de dados preparado a partir da planilha.');
  const keys = new Set(), sources = new Set();
  for (const field of value.fields) {
    if (!/^[a-z][a-z0-9_]{0,59}$/.test(field.key) || keys.has(field.key) || !field.label?.trim()
      || field.label.length > 180 || !['text', 'textarea', 'email', 'date'].includes(field.kind)
      || typeof field.self_fill !== 'boolean' || typeof field.required !== 'boolean'
      || field.required && !field.self_fill) throw Error('Mapeamento de colunas inválido.');
    keys.add(field.key);
  }
  for (const row of value.rows) {
    if (typeof row.source_key !== 'string' || !row.source_key.trim() || row.source_key.length > 180 || sources.has(row.source_key)
      || !Array.isArray(row.emails) || row.emails.length > 10 || row.emails.some(e => registryEmails(e).length !== 1 || registryEmails(e)[0] !== e)
      || !row.data || typeof row.data !== 'object' || Array.isArray(row.data)
      || Object.entries(row.data).some(([k,v]) => !keys.has(k) || typeof v !== 'string' || v.length > 4000)) throw Error('Registro de importação inválido ou repetido.');
    sources.add(row.source_key);
  }
  return value;
}
