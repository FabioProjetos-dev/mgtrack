// Menu lateral do usuário comum (empresas clientes) — rotas conforme mg-track-sistema.md §3.
// e = entidade (CRUD), f = filtro fixo, p = página especial, rep = relatório
const MENU = [
  { t: 'Dashboard de Gestão', i: '📊', r: '/dashboard-gestao/', p: 'dashGestao' },
  { t: 'Dashboard Financeiro', i: '💰', r: '/dashboard-financeiro/', p: 'dashFinanceiro' },
  { t: 'Dashboard Consultor', i: '🤝', r: '/seller/', p: 'dashConsultor' },
  { t: 'Pessoas', i: '🏢', c: [
    { t: 'Pessoas', r: '/pessoa/', e: 'pessoas' },
    { t: 'Usuários', r: '/usuario/list/', e: 'usuarios' },
    { t: 'Usuários de clientes (portal)', r: '/usuario/clientes/', e: 'acessos_cliente' },
    { t: 'Motoristas', r: '/pessoa/motorista/', e: 'motoristas' },
    { t: 'Categoria', r: '/pessoa/grupo/', e: 'categorias_pessoa' },
    { t: 'Indicações', r: '/pessoa/indicacao/', e: 'indicacoes' },
    { t: 'ListSystem', r: '/pessoa/listsystem/', e: 'listsystem' },
    { t: 'Cadastros Pendentes', r: '/pessoa/cadastro-pendente/', e: 'pessoas', f: { status: 'Pendente' } },
    { t: 'Grupos de Permissões', r: '/usuario/permissions-groups-list/', e: 'grupos_permissao' },
    { t: 'Grupos de Horários', r: '/pessoa/grupos-horarios-list/', e: 'grupos_horario' },
    { t: 'Grupo de Pessoas', r: '/pessoa/pessoa_grupo/', e: 'grupos_pessoa' },
    { t: 'Consulta Serasa', r: '/pessoa/consulta-serasa/', e: 'consultas_serasa' },
  ] },
  { t: 'Veículos', i: '🚚', c: [
    { t: 'Veículos', r: '/veiculo/list/', e: 'veiculos' },
    { t: 'Painel de Monitoramento', r: '/veiculo/painel-monitoramento/', p: 'monitor' },
    { t: 'Painel de Monitoramento 2', r: '/veiculo/painel-monitoramento-h/', p: 'monitor2' },
    { t: 'Monitoramento de Eventos', r: '/veiculo/monitoramento-eventos/', e: 'eventos', f: { tratado: 0 }, refresh: 15000 },
    { t: 'Histórico', r: '/relatorio/historico-destinatarios/', rep: 'historico-destinatarios' },
    { t: 'Rotas', r: '/veiculo/rotas-list/', e: 'rotas' },
    { t: 'Destinatários', r: '/tarefa/destinatarios/', e: 'destinatarios' },
    { t: 'Grupos', r: '/veiculo/grupos/', e: 'grupos_veiculo' },
    { t: 'Cercas', r: '/veiculo/cercas/list/', e: 'cercas' },
    { t: 'Alertas', r: '/new/vehicles/alerts', e: 'alertas' },
    { t: 'Comandos de Eventos', r: '/equipamento/comando_eventos/', e: 'comandos_evento' },
    { t: 'Envio de Comandos em Massa', r: '/equipamento/envio_comando/', p: 'comandosMassa' },
    { t: 'Comandos Pendentes', r: '/equipamento/comandos_pendentes/', e: 'comandos', f: { status: 'Pendente' }, refresh: 15000 },
    { t: 'Notificações de Eventos', r: '/equipamento/notificacao_eventos/', e: 'notificacoes_evento' },
    { t: 'Gerenciar Entradas e Saídas', r: '/veiculo/ios-list/', e: 'ios' },
  ] },
  { t: 'Equipamentos', i: '📡', c: [
    { t: 'Equipamentos', r: '/equipamento/', e: 'equipamentos' },
    { t: 'Vendas', r: '/equipamento/venda-equipamento/', e: 'vendas_equipamento' },
    { t: 'Estoque', r: '/equipamento/estoque/', p: 'estoque' },
    { t: 'Comandos para equipamento offline', r: '/equipamento/comando-equipamento-offline/', p: 'comandosOffline' },
    { t: 'Comandos Personalizados', r: '/new/equipamentos/comandos-personalizados', e: 'comandos_personalizados' },
    { t: 'Transferência de Equipamentos', r: '/equipamento/relatorio-transferencia-list/', e: 'transferencias' },
  ] },
  { t: 'Estoques', i: '🗃️', isNew: true, c: [
    { t: 'Estoques', r: '/new/estoques', e: 'estoques' },
    { t: 'Itens', r: '/new/estoques/itens', e: 'itens_estoque' },
    { t: 'Categorias', r: '/new/estoques/categorias', e: 'categorias_item' },
    { t: 'Unidades de medida', r: '/new/estoques/unidades', e: 'unidades_medida' },
    { t: 'Saldo', r: '/new/estoques/saldo', rep: 'estoque-saldo' },
    { t: 'Movimentações', r: '/new/estoques/movimentos', e: 'movimentos_estoque' },
    { t: 'Transferências', r: '/new/estoques/transferencias', e: 'transferencias_item' },
    { t: 'Responsáveis', r: '/new/estoques/responsaveis', rep: 'estoque-responsaveis' },
    { t: 'Consumo em OS', r: '/new/estoques/relatorios', rep: 'estoque-consumo' },
  ] },
  { t: 'Chips', i: '📶', c: [
    { t: 'Chip', r: '/chip/', e: 'chips' },
    { t: 'Operadora', r: '/chip/operadora/', e: 'operadoras' },
  ] },
  { t: 'Financeiro', i: '💳', c: [
    { t: 'Contas a receber', r: '/financeiro/contas-receber/', e: 'contas_receber' },
    { t: 'Contas a pagar', r: '/financeiro/contas-pagar/', e: 'contas_pagar' },
    { t: 'Contas recorrentes', r: '/financeiro/contas-recorrente/', e: 'contas_recorrentes' },
    { t: 'Grupo de contas', r: '/financeiro/grupo-contas/', e: 'grupos_contas' },
    { t: 'Relatório de vendas', r: '/financeiro/grupo-contas/list-vendas/', rep: 'vendas' },
    { t: 'Banco', r: '/financeiro/banco/', e: 'bancos' },
    { t: 'Transferir saldo', r: '/financeiro/banco/transferencias/', e: 'transferencias_banco' },
    { t: 'Saldo dos bancos', r: '/financeiro/banco/saldos/', rep: 'saldo-bancos' },
    { t: 'Centro de custos', r: '/financeiro/centro-custos/', e: 'centros_custo' },
    { t: 'Categoria', r: '/financeiro/categoria/', e: 'categorias_financeiras' },
    { t: 'Subcategorias', r: '/financeiro/subcategoria/', e: 'subcategorias' },
    { t: 'Resumo', r: '/financeiro/resumo/', rep: 'resumo' },
    { t: 'Extrato', r: '/relatorio/banco-extrato/', rep: 'extrato' },
    { t: 'Fluxo de Caixa', r: '/financeiro/fluxo-caixa/', rep: 'fluxo-caixa' },
    { t: 'Clientes sem financeiro', r: '/relatorio/rel-clientes-sem-financeiro/', rep: 'clientes-sem-financeiro' },
    { t: 'Veículos Sem Financeiro', r: '/financeiro/veiculos-sem-financeiro/', rep: 'veiculos-sem-financeiro' },
    { t: 'Relatório Inadimplentes', r: '/financeiro/rel-inadimplentes', rep: 'inadimplentes' },
    { t: 'Veículos a bloquear', r: '/financeiro/veiculos-a-bloquear/', rep: 'bloquear-inadimplentes' },
    { t: 'Relatório faturamento', r: '/financeiro/rel-faturamento', rep: 'faturamento' },
  ] },
  { t: 'Cobranças', i: '💵', c: [
    { t: 'Cobrança', r: '/financeiro/cobranca/', p: 'cobranca' },
    { t: 'Boletos e Pix', r: '/financeiro/cobranca/documentos/', e: 'cobrancas' },
    { t: 'Comissionamento', r: '/new/collections/commission', e: 'comissoes' },
  ] },
  { t: 'Contratos', i: '📝', c: [
    { t: 'Serviços', r: '/contrato/servico/', e: 'servicos' },
    { t: 'Contrato', r: '/contrato/', e: 'contratos' },
    { t: 'Modelos de contrato', r: '/contrato/modelos/', p: 'contratoModelos' },
    { t: 'Assinatura da empresa', r: '/contrato/assinatura/', p: 'contratoAssinaturaEmpresa' },
    { t: 'Termo de rescisão', r: '/contrato/termo_rescisao/', e: 'termos', f: { tipo: 'Rescisão' } },
    { t: 'Termo de comodato', r: '/contrato/termo_comodato/', e: 'termos', f: { tipo: 'Comodato' } },
    { t: 'Termo de Uso', r: '/contrato/termo_de_uso/', e: 'termos', f: { tipo: 'Uso' } },
    { t: 'Pedido', r: '/contrato/pedido/', e: 'pedidos' },
    { t: 'Próximos a vencer', r: '/contrato/proximos_vencer/', rep: 'proximos-vencer' },
    { t: 'Planilha de contas a Receber', r: '/contrato/proximas-a-vencer/', rep: 'planilha-receber' },
    { t: 'Contas dos próximos 30 dias', r: '/contrato/proximos-30-dias/', rep: 'proximas-a-vencer' },
    { t: 'Consultores', r: '/contrato/consultor/list/', e: 'consultores', pessoa: ['Consultor', 'Vendedor'] },
  ] },
  { t: 'Nota Fiscal', i: '🧾', c: [
    { t: 'Nota Fiscal', r: '/new/nota-fiscal/overview/', e: 'notas_fiscais' },
    { t: 'Serviços de Nota Fiscal', r: '/nota-fiscal/servico-nfs/', e: 'servicos_nfs' },
    { t: 'Relatório de Nota Faturada', r: '/nota-fiscal/relatorio-nota-faturada/', rep: 'nota-faturada' },
    { t: 'Empresas', r: '/new/nota-fiscal/business/', e: 'empresas' },
  ] },
  { t: 'Atendimentos', i: '🎧', c: [
    { t: 'Dashboard', r: '/atendimentos/dashboard/', p: 'dashAtendimentos' },
    { t: 'Atendimentos', r: '/atendimentos/', e: 'atendimentos' },
    { t: 'Atendimentos Plataforma', r: '/atendimentos/atendimentos-list-plataforma/', e: 'atendimentos', f: { origem: 'Plataforma' } },
    { t: 'Tags', r: '/atendimentos/tags-list/', e: 'tags' },
    { t: 'Chats', r: '/new/atendimentos/chats', e: 'chats', isNew: true },
    { t: 'Projetos', r: '/atendimentos/projetos-list/', e: 'projetos' },
    { t: 'Relatório de produtividade', r: '/atendimentos/rel-usuario/', rep: 'produtividade' },
    { t: 'Atendimentos (NPS)', r: '/atendimentos/rel-services-nps/', rep: 'nps' },
  ] },
  { t: 'Ordens de serviço', i: '📦', c: [
    { t: 'Ordens de serviço', r: '/ordem_servico/', e: 'ordens_servico' },
    { t: 'Agenda', r: '/ordem_servico/calendar-os/', p: 'agenda' },
    { t: 'Categorias', r: '/ordem_servico/categoria/', e: 'categorias_os' },
    { t: 'Técnicos', r: '/ordem_servico/tecnico/list/', e: 'tecnicos', pessoa: ['Técnico', 'Instalador'] },
  ] },
  { t: 'Assistência Veicular', i: '🚗', c: [
    { t: 'Planos', r: '/veiculo/list-assistances/', e: 'planos_assistencia' },
    { t: 'Solicitações', r: '/assistencia-veicular/solicitations/', e: 'solicitacoes_assistencia' },
    { t: 'Histórico de inclusões', r: '/relatorio/rel-historico-assistencias/', rep: 'historico-assistencias' },
    { t: 'Veículos com assistência', r: '/veiculo/vehicles-with-assistance/', rep: 'veiculos-assistencia' },
    { t: 'Prestadores', r: '/assistencia-veicular/prestador/list/', e: 'prestadores', pessoa: ['Prestador'] },
    { t: 'Serviços', r: '/assistencia-veicular/servico/list/', e: 'servicos_assistencia' },
    { t: 'Motivos', r: '/assistencia-veicular/motive/list/', e: 'motivos_assistencia' },
  ] },
  { t: 'Manutenções', i: '🔧', c: [
    { t: 'Plano de Manutenção', r: '/plano-manutencao/create/', e: 'planos_manutencao' },
    { t: 'Manutenções', r: '/manutencao/list/', e: 'manutencoes' },
    { t: 'Relatório de plano de manutenção', r: '/relatorio/rel-plano-manutencao/', rep: 'plano-manutencao' },
    { t: 'Despesas', r: '/manutencao/despesas-list/', e: 'despesas' },
  ] },
  { t: 'Videomonitoramento', i: '🎥', isNew: true, c: [
    { t: 'Ao vivo', r: '/cameras/streaming/', p: 'cameras' },
    { t: 'Histórico', r: '/cameras/historico/', e: 'gravacoes' },
  ] },
  { t: 'Sinistros', i: '⚠️', c: [
    { t: 'Sinistros', r: '/sinistros/list/', e: 'sinistros' },
    { t: 'Tipos de Sinistro', r: '/sinistros/tipos-list/', e: 'tipos_sinistro' },
    { t: 'Categorias de ocorrências', r: '/sinistros/categorias-list/', e: 'categorias_ocorrencia' },
    { t: 'Relatório de sinistros', r: '/sinistros/rel-sinistros-criados', rep: 'sinistros-criados' },
  ] },
  { t: 'Vistorias', i: '🔍', c: [
    { t: 'Questionários', r: '/vistoria/questionario/', e: 'questionarios', f: { modulo: 'Vistoria' } },
    { t: 'Vistorias', r: '/vistoria/questionario/resposta/', e: 'vistorias' },
  ] },
  { t: 'CheckSystem', i: '✅', isNew: true, c: [
    { t: 'Formulários', r: '/checksystem/form/', e: 'formularios_check' },
    { t: 'Questionários', r: '/checksystem/questionnaire/', e: 'questionarios', f: { modulo: 'CheckSystem' } },
  ] },
  { t: 'Relatórios', i: '📈', c: [
    { t: 'Rotas por ignição', r: '/relatorio/rel-rotas/', rep: 'rotas' },
    { t: 'Percurso e motorista', r: '/relatorio/rel-km-veiculos/', rep: 'km-veiculos' },
    { t: 'Estatísticas por veículo', r: '/relatorio/rel-km-dia/', rep: 'km-dia' },
    { t: 'Estatísticas por cliente', r: '/relatorio/rel-estatistica-cliente/', rep: 'estatistica-cliente' },
    { t: 'Relatório de cercas', r: '/relatorio/rel-cercas/', rep: 'cercas' },
    { t: 'Relatório de pontos de interesse', r: '/relatorio/rel-pontos-ref/', rep: 'pontos-ref' },
    { t: 'Relatório de excesso de velocidade', r: '/relatorio/rel-velocidade/', rep: 'velocidade' },
    { t: 'Relatório de paradas', r: '/relatorio/rel-paradas/', rep: 'paradas' },
    { t: 'Relatório de rotas (POI)', r: '/relatorio/rel-rotas-poi/0', rep: 'rotas-poi' },
    { t: 'Relatório de cadastro e exclusão de veículos', r: '/relatorio/rel-vehicle-registration/', rep: 'vehicle-registration' },
    { t: 'Consumo de combustível', r: '/relatorio/rel-combustivel/', rep: 'combustivel' },
    { t: 'Chips não utilizados', r: '/relatorio/rel-chips-nao-utilizados/', rep: 'chips-nao-utilizados' },
    { t: 'Usuários sem veículos', r: '/relatorio/rel-usuario-sem-veiculos/', rep: 'usuario-sem-veiculos' },
    { t: 'Relatório de eventos', r: '/relatorio/rel-eventos/', rep: 'eventos' },
    { t: 'Relatório de comandos', r: '/relatorio/rel-comandos/', rep: 'comandos' },
    { t: 'Relatório de âncoras', r: '/relatorio/rel-ancora/', rep: 'ancora' },
    { t: 'Offline até 24h', r: '/relatorio/rel-offline/1/', rep: 'offline-1' },
    { t: 'Offline até 36h', r: '/relatorio/rel-offline/2/', rep: 'offline-2' },
    { t: 'Offline há mais de 36h', r: '/relatorio/rel-offline/3/', rep: 'offline-3' },
    { t: 'Relatório de log', r: '/relatorio/relatorio-log/', rep: 'log' },
    { t: 'Relatório de sensores', r: '/relatorio/rel-entrada-saida/', rep: 'entrada-saida' },
    { t: 'Relatório de comissão consultor', r: '/relatorio/rel-comissao-vendedor/', rep: 'comissao-vendedor' },
    { t: 'Relatório jornada de motorista', r: '/relatorio/rel-jornada-motorista/', rep: 'jornada-motorista' },
    { t: 'Relatório Tratativas', r: '/relatorio/rel-tratativas/', rep: 'tratativas' },
  ] },
  { t: 'Anúncios', i: '📢', r: '/new/announcements', e: 'anuncios', isNew: true },
  { t: 'Configurações', i: '⚙️', c: [
    { t: 'Painel de SMS', r: '/new/settings/notifications/sms', e: 'config_notificacao', f: { canal: 'SMS' } },
    { t: 'Painel de Whatsapp', r: '/new/settings/notifications/whatsapp', e: 'config_notificacao', f: { canal: 'WhatsApp' } },
    { t: 'Painel de Email', r: '/new/settings/notifications/email', e: 'config_notificacao', f: { canal: 'E-mail' } },
    { t: 'Painel de Push Notification', r: '/new/settings/notifications/push', e: 'config_notificacao', f: { canal: 'Push' } },
    { t: 'Histórico de Envio de Mensagens', r: '/new/settings/notifications/history', e: 'mensagens' },
  ] },
  { t: 'Novidades', i: '🎁', r: '/home/novidades/', p: 'novidades' },
];

// Menu do Painel do Gestor (dono do MG-TRACK). Quem entra com login de gestor vê SOMENTE este menu;
// o usuário comum nunca vê nem acessa estas rotas (g = rota restrita ao gestor).
const MENU_GESTOR = [
  { t: 'Empresas clientes', i: '🏢', r: '/gestor/empresas/', p: 'gEmpresas', g: true },
  { t: 'Planos', i: '🗂️', r: '/gestor/planos/', p: 'gPlanos', g: true },
  // Financeiro próprio da gestão (custos e receitas da plataforma), como no painel do gestor do Gestão Locadora
  { t: 'Financeiro', i: '💳', c: [
    { t: 'Contas a receber', r: '/gestor/financeiro/receber/', p: 'gfReceber', g: true },
    { t: 'Contas a pagar', r: '/gestor/financeiro/pagar/', p: 'gfPagar', g: true },
    { t: 'Caixa e bancos', r: '/gestor/financeiro/caixa/', p: 'gfCaixa', g: true },
    { t: 'Pagamentos (assinaturas)', r: '/gestor/pagamentos/', p: 'gPagamentos', g: true },
    { t: 'Categorias', r: '/gestor/financeiro/categorias/', p: 'gfCategorias', g: true },
    { t: 'Fornecedores', r: '/gestor/financeiro/fornecedores/', p: 'gfFornecedores', g: true },
  ] },
  { t: 'Equipamentos', i: '📡', c: [
    ...MENU.find(m => m.t === 'Equipamentos').c,
    { t: 'Transferir para empresa', r: '/gestor/equipamentos/transferir/', p: 'gTransferirEquip', g: true },
  ] },
  { t: 'Termo de uso', i: '📜', c: [
    { t: 'Texto do termo', r: '/gestor/termo/', p: 'gTermo', g: true },
    { t: 'Aceites do termo', r: '/gestor/aceites/', p: 'gAceites', g: true },
  ] },
  { t: 'Site', i: '🌐', c: [
    { t: 'Textos do site', r: '/gestor/site-textos/', p: 'gSiteTextos', g: true },
    { t: 'Cores e imagens do site', r: '/gestor/site-visual/', p: 'gSiteVisual', g: true },
  ] },
  { t: 'Administradores', i: '🛡️', r: '/gestor/administradores/', p: 'gAdministradores', g: true },
  { t: 'Configurações', i: '⚙️', r: '/gestor/config/', p: 'gConfig', g: true },
];

// Rotas extras (fora do menu)
const EXTRA_ROUTES = {
  '/minha-conta/': { t: 'Minha Conta', p: 'minhaConta' },
  '/relatorio/rel-online/': { t: 'Veículos online', rep: 'online', parent: 'Relatórios' },
  '/home/novidades/admin/': { t: 'Gerenciar novidades', e: 'novidades', parent: 'Novidades' },
};

// Rotas com parâmetro (fora do menu): m = item do menu que fica marcado
const ROTAS_PARAM = [
  [/^\/pessoa\/create\/?$/, { t: 'Cadastro de pessoa', p: 'pessoaForm', parent: 'Pessoas', m: '/pessoa/' }],
  [/^\/pessoa\/create\/categoria\/([^/]+)$/, { t: 'Cadastro de pessoa', p: 'pessoaNova', parent: 'Pessoas', m: '/pessoa/' }],
  [/^\/pessoa\/update\/(\d+)\/?$/, { t: 'Editar pessoa', p: 'pessoaEditar', parent: 'Pessoas', m: '/pessoa/' }],
  [/^\/pessoa\/detalhes\/(\d+)(?:\/([\w-]+))?\/?$/, { t: 'Ficha da pessoa', p: 'pessoaFicha', parent: 'Pessoas', m: '/pessoa/' }],
  [/^\/contrato\/detalhes\/(\d+)(?:\/([\w-]+))?\/?$/, { t: 'Contrato', p: 'contratoFicha', parent: 'Contratos', m: '/contrato/' }],
  [/^\/contrato\/modelos\/editar\/(novo|\d+)\/?$/, { t: 'Modelo de contrato', p: 'contratoModeloEditor', parent: 'Contratos', m: '/contrato/modelos/' }],
];
function acharRota(path) {
  if (ROUTES[path]) return { r: ROUTES[path], args: [] };
  for (const [re, r] of ROTAS_PARAM) { const m = re.exec(path); if (m) return { r, args: m.slice(1) }; }
  return null;
}

const ROUTES = {};
// Rotas que o gestor pode abrir: as do seu menu + Minha Conta
const ROTAS_GESTOR = new Set(['/minha-conta/']);
for (const [lista, doGestor] of [[MENU, false], [MENU_GESTOR, true]]) {
  for (const m of lista) {
    for (const x of m.c ? m.c.map(c => ({ ...c, parent: m.t })) : [{ ...m, parent: null }]) {
      ROUTES[x.r] = x;
      if (doGestor) ROTAS_GESTOR.add(x.r);
    }
  }
}
Object.assign(ROUTES, EXTRA_ROUTES);
