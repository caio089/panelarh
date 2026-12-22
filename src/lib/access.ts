/** Rotas que o RH pode abrir. Qualquer outro /admin fica só para o admin. */
const RH_AREAS = [
  '/admin/visao-geral',
  '/admin/unidades',
  '/admin/unidade',
  '/admin/relatorios-rh',
  '/admin/financeiro',
  '/admin/rh',
  '/admin/pessoas',
  '/admin/colaboradores',
  '/admin/ponto',
  '/admin/folgas',
  '/admin/vagas',
  '/admin/quadro',
  '/admin/candidatos',
  '/admin/selecao',
  '/admin/acesso',
  '/admin/gerentes',
]

const GERENTE_AREAS = ['/admin/minha-unidade', '/admin/manutencoes']
const COLABORADOR_AREAS = ['/admin/eu']

function matches(pathname: string, areas: string[]) {
  return areas.some((path) => pathname === path || pathname.startsWith(`${path}/`))
}

export function isRhArea(pathname: string) {
  return matches(pathname, RH_AREAS)
}

export function isGerenteArea(pathname: string) {
  return matches(pathname, GERENTE_AREAS)
}

export function isColaboradorArea(pathname: string) {
  return matches(pathname, COLABORADOR_AREAS)
}

export function staffHome(role: string) {
  if (role === 'rh') return '/admin/rh'
  if (role === 'gerente') return '/admin/minha-unidade'
  if (role === 'colaborador') return '/admin/eu'
  return '/admin'
}
