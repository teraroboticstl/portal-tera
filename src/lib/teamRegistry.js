// UI hints only. The database independently authorizes every operation.
export const REGISTRY_ADMIN_EMAIL = 'teraroboticstl@gmail.com';
export const MEMBERSHIP_STATUSES = [['active','Ativo'],['visitor','Convidado'],['former','Ex Membro'],['mentor','Mentor']];
export const membershipStatusLabel = value => MEMBERSHIP_STATUSES.find(([key])=>key===value)?.[1] || 'Ativo';
const STATUS_COLORS = {active:'text-green-400',visitor:'text-orange-400',former:'text-red-400',mentor:'text-blue-400'};
export const membershipStatusClass = value => STATUS_COLORS[value] || STATUS_COLORS.active;
const FIELD_SECTIONS = [
  ['contact','Dados e contato do integrante',['full_name','name','phone','institutional_email','personal_email','home_address','school_class','enrollment_type']],
  ['guardians','Responsáveis e contatos',['guardian_names','guardian_phone','guardian_email','guardian_cpf','guardian_rg']],
  ['documents','Documentos e identificação',['cpf','rg','rg_issuer','birth_date','gender','nationality','birth_place','race_color']],
  ['health','Saúde e informações para viagens',['allergies','dietary_restrictions','continuous_medication','medical_report','travel_availability']],
  ['team','Trajetória e atuação no time',['team_joined_year','team_exit_year','exit_reason','current_roles','past_roles','competition_history','skills','observed_skills','improvement_points','staff_records','staff_observations']],
];
export function registryFieldSections(fields) {
  const known=new Set(FIELD_SECTIONS.flatMap(([, , keys])=>keys));
  const sections=FIELD_SECTIONS.map(([key,title,keys])=>({key,title,fields:keys.flatMap(k=>fields.filter(f=>f.key===k))}));
  sections.push({key:'other',title:'Outras informações',fields:fields.filter(f=>!known.has(f.key))});
  return sections.filter(section=>section.fields.length);
}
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
