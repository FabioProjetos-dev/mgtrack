// Menu lateral do usuário comum (empresas clientes). Grupos e submenus na ordem do layout de referência
// ("Dashboard de Rastreamento Veicular.html"): primeiro os submenus de lá, depois as demais telas do sistema no grupo mais próximo.
// e = entidade (CRUD), f = filtro fixo (valor ou lista de valores), p = página especial, rep = relatório.
// Cada rota (r) é única: a mesma lista com outro filtro ganha outra rota.
const MENU = [
  { t: 'Dashboard de Gestão', i: '📊', r: '/dashboard-gestao/', p: 'dashGestao' },
  { t: 'Veículos no Mapa', i: '🗺️', c: [
    { t: 'Mapa ao vivo', r: '/veiculo/painel-monitoramento/', p: 'monitor' },
    { t: 'Rotas percorridas', r: '/relatorio/rel-rotas/', rep: 'rotas' },
    { t: 'Cercas virtuais', r: '/veiculo/cercas/list/', e: 'cercas' },
    { t: 'Painel de monitoramento 2', r: '/veiculo/painel-monitoramento-h/', p: 'monitor2' },
    { t: 'Monitoramento de eventos', r: '/veiculo/monitoramento-eventos/', e: 'eventos', f: { tratado: 0 }, refresh: 15000 },
    { t: 'Rotas cadastradas', r: '/veiculo/rotas-list/', e: 'rotas' },
    { t: 'Câmeras ao vivo', r: '/cameras/streaming/', p: 'cameras' },
    { t: 'Gravações das câmeras', r: '/cameras/historico/', e: 'gravacoes' },
  ] },
  { t: 'Atendimentos', i: '🎧', c: [
    { t: 'Chamados abertos', r: '/atendimentos/abertos/', e: 'atendimentos', f: { status: ['Aberto', 'Aguardando cliente'] } },
    { t: 'Em atendimento', r: '/atendimentos/em-atendimento/', e: 'atendimentos', f: { status: 'Em andamento' } },
    { t: 'Histórico', r: '/atendimentos/historico/', e: 'atendimentos', f: { status: ['Resolvido', 'Fechado'] } },
    { t: 'Pesquisa de satisfação', r: '/atendimentos/rel-services-nps/', rep: 'nps' },
    { t: 'Dashboard', r: '/atendimentos/dashboard/', p: 'dashAtendimentos' },
    { t: 'Todos os atendimentos', r: '/atendimentos/', e: 'atendimentos' },
    { t: 'Atendimentos Plataforma', r: '/atendimentos/atendimentos-list-plataforma/', e: 'atendimentos', f: { origem: 'Plataforma' } },
    { t: 'Chats', r: '/new/atendimentos/chats', e: 'chats' },
    { t: 'Tags', r: '/atendimentos/tags-list/', e: 'tags' },
    { t: 'Projetos', r: '/atendimentos/projetos-list/', e: 'projetos' },
    { t: 'Relatório de produtividade', r: '/atendimentos/rel-usuario/', rep: 'produtividade' },
  ] },
  { t: 'Instalação', i: '📦', c: [
    { t: 'Agenda', r: '/ordem_servico/calendar-os/', p: 'agenda' },
    { t: 'Ordens de instalação', r: '/ordem_servico/', e: 'ordens_servico' },
    { t: 'Técnicos', r: '/ordem_servico/tecnico/list/', e: 'tecnicos', pessoa: ['Técnico', 'Instalador'] },
    { t: 'Checklist de instalação', r: '/checksystem/form/', e: 'formularios_check' },
    { t: 'Categorias de serviço', r: '/ordem_servico/categoria/', e: 'categorias_os' },
  ] },
  { t: 'Clientes', i: '🏢', c: [
    { t: 'Clientes', r: '/pessoa/', e: 'pessoas' },
    { t: 'Usuários', r: '/usuario/list/', e: 'usuarios' },
    { t: 'Motoristas', r: '/pessoa/motorista/', e: 'motoristas' },
    { t: 'Categorias', r: '/pessoa/grupo/', e: 'categorias_pessoa' },
    { t: 'Usuários de clientes (portal)', r: '/usuario/clientes/', e: 'acessos_cliente' },
    { t: 'Cadastros pendentes', r: '/pessoa/cadastro-pendente/', e: 'pessoas', f: { status: 'Pendente' } },
    { t: 'Grupo de pessoas', r: '/pessoa/pessoa_grupo/', e: 'grupos_pessoa' },
    { t: 'Indicações', r: '/pessoa/indicacao/', e: 'indicacoes' },
    { t: 'ListSystem', r: '/pessoa/listsystem/', e: 'listsystem' },
    { t: 'Consulta Serasa', r: '/pessoa/consulta-serasa/', e: 'consultas_serasa' },
  ] },
  { t: 'Veículos', i: '🚚', c: [
    { t: 'Veículos', r: '/veiculo/list/', e: 'veiculos' },
    { t: 'Categorias', r: '/veiculo/grupos/', e: 'grupos_veiculo' },
    { t: 'Motoristas', r: '/veiculo/motoristas/', e: 'motoristas' },
    { t: 'Modelos', r: '/veiculo/modelos/', e: 'modelos_veiculo' },
    { t: 'Alertas', r: '/new/vehicles/alerts', e: 'alertas' },
    { t: 'Destinatários', r: '/tarefa/destinatarios/', e: 'destinatarios' },
    { t: 'Histórico de destinatários', r: '/relatorio/historico-destinatarios/', rep: 'historico-destinatarios' },
    { t: 'Comandos de eventos', r: '/equipamento/comando_eventos/', e: 'comandos_evento' },
    { t: 'Envio de comandos em massa', r: '/equipamento/envio_comando/', p: 'comandosMassa' },
    { t: 'Comandos pendentes', r: '/equipamento/comandos_pendentes/', e: 'comandos', f: { status: 'Pendente' }, refresh: 15000 },
    { t: 'Notificações de eventos', r: '/equipamento/notificacao_eventos/', e: 'notificacoes_evento' },
    { t: 'Entradas e saídas', r: '/veiculo/ios-list/', e: 'ios' },
  ] },
  { t: 'Equipamentos', i: '📡', c: [
    { t: 'Rastreadores', r: '/equipamento/', e: 'equipamentos' },
    { t: 'Modelos', r: '/equipamento/modelos/', e: 'modelos_equipamento' },
    { t: 'Estoque', r: '/equipamento/estoque/', p: 'estoque' },
    { t: 'Movimentações', r: '/equipamento/relatorio-transferencia-list/', e: 'transferencias' },
    { t: 'Vendas', r: '/equipamento/venda-equipamento/', e: 'vendas_equipamento' },
    { t: 'Comandos para equipamento offline', r: '/equipamento/comando-equipamento-offline/', p: 'comandosOffline' },
    { t: 'Comandos personalizados', r: '/new/equipamentos/comandos-personalizados', e: 'comandos_personalizados' },
    { t: 'Locais de estoque', r: '/new/estoques', e: 'estoques' },
    { t: 'Itens de estoque', r: '/new/estoques/itens', e: 'itens_estoque' },
    { t: 'Categorias de itens', r: '/new/estoques/categorias', e: 'categorias_item' },
    { t: 'Unidades de medida', r: '/new/estoques/unidades', e: 'unidades_medida' },
    { t: 'Saldo de itens', r: '/new/estoques/saldo', rep: 'estoque-saldo' },
    { t: 'Movimentações de itens', r: '/new/estoques/movimentos', e: 'movimentos_estoque' },
    { t: 'Transferências de itens', r: '/new/estoques/transferencias', e: 'transferencias_item' },
    { t: 'Itens com responsáveis', r: '/new/estoques/responsaveis', rep: 'estoque-responsaveis' },
    { t: 'Consumo de itens em OS', r: '/new/estoques/relatorios', rep: 'estoque-consumo' },
  ] },
  { t: 'Chips', i: '📶', c: [
    { t: 'Chips ativos', r: '/chip/ativos/', e: 'chips', f: { status: 'Ativo' } },
    { t: 'Estoque de chips', r: '/relatorio/rel-chips-nao-utilizados/', rep: 'chips-nao-utilizados' },
    { t: 'Operadoras', r: '/chip/operadora/', e: 'operadoras' },
    { t: 'Planos de dados', r: '/chip/planos/', e: 'planos_dados' },
    { t: 'Todos os chips', r: '/chip/', e: 'chips' },
  ] },
  { t: 'Financeiro', i: '💳', c: [
    { t: 'Cobranças', r: '/financeiro/cobranca/', p: 'cobranca' },
    { t: 'Inadimplência', r: '/financeiro/rel-inadimplentes', rep: 'inadimplentes' },
    { t: 'Recebimentos', r: '/financeiro/contas-receber/', e: 'contas_receber' },
    { t: 'Boletos e PIX', r: '/financeiro/cobranca/documentos/', e: 'cobrancas' },
    { t: 'Dashboard', r: '/dashboard-financeiro/', p: 'dashFinanceiro' },
    { t: 'Contas a pagar', r: '/financeiro/contas-pagar/', e: 'contas_pagar' },
    { t: 'Contas recorrentes', r: '/financeiro/contas-recorrente/', e: 'contas_recorrentes' },
    { t: 'Grupo de contas', r: '/financeiro/grupo-contas/', e: 'grupos_contas' },
    { t: 'Banco', r: '/financeiro/banco/', e: 'bancos' },
    { t: 'Transferir saldo', r: '/financeiro/banco/transferencias/', e: 'transferencias_banco' },
    { t: 'Saldo dos bancos', r: '/financeiro/banco/saldos/', rep: 'saldo-bancos' },
    { t: 'Extrato', r: '/relatorio/banco-extrato/', rep: 'extrato' },
    { t: 'Fluxo de caixa', r: '/financeiro/fluxo-caixa/', rep: 'fluxo-caixa' },
    { t: 'Resumo', r: '/financeiro/resumo/', rep: 'resumo' },
    { t: 'Centro de custos', r: '/financeiro/centro-custos/', e: 'centros_custo' },
    { t: 'Categoria', r: '/financeiro/categoria/', e: 'categorias_financeiras' },
    { t: 'Subcategorias', r: '/financeiro/subcategoria/', e: 'subcategorias' },
    { t: 'Comissionamento', r: '/new/collections/commission', e: 'comissoes' },
    { t: 'Relatório de vendas', r: '/financeiro/grupo-contas/list-vendas/', rep: 'vendas' },
    { t: 'Relatório de faturamento', r: '/financeiro/rel-faturamento', rep: 'faturamento' },
    { t: 'Clientes sem financeiro', r: '/relatorio/rel-clientes-sem-financeiro/', rep: 'clientes-sem-financeiro' },
    { t: 'Veículos sem financeiro', r: '/financeiro/veiculos-sem-financeiro/', rep: 'veiculos-sem-financeiro' },
    { t: 'Veículos a bloquear', r: '/financeiro/veiculos-a-bloquear/', rep: 'bloquear-inadimplentes' },
  ] },
  { t: 'Contratos', i: '📝', c: [
    { t: 'Contratos ativos', r: '/contrato/ativos/', e: 'contratos', f: { status: 'Ativo' } },
    { t: 'Vencendo em 30 dias', r: '/contrato/vencendo-30-dias/', rep: 'contratos-30-dias' },
    { t: 'Cancelados', r: '/contrato/cancelados/', e: 'contratos', f: { status: ['Rescindido', 'Encerrado'] } },
    { t: 'Modelos de contrato', r: '/contrato/modelos/', p: 'contratoModelos' },
    { t: 'Todos os contratos', r: '/contrato/', e: 'contratos' },
    { t: 'Serviços', r: '/contrato/servico/', e: 'servicos' },
    { t: 'Pedido', r: '/contrato/pedido/', e: 'pedidos' },
    { t: 'Assinatura da empresa', r: '/contrato/assinatura/', p: 'contratoAssinaturaEmpresa' },
    { t: 'Termo de rescisão', r: '/contrato/termo_rescisao/', e: 'termos', f: { tipo: 'Rescisão' } },
    { t: 'Termo de comodato', r: '/contrato/termo_comodato/', e: 'termos', f: { tipo: 'Comodato' } },
    { t: 'Termo de uso', r: '/contrato/termo_de_uso/', e: 'termos', f: { tipo: 'Uso' } },
    { t: 'Próximos a vencer (60 dias)', r: '/contrato/proximos_vencer/', rep: 'proximos-vencer' },
    { t: 'Planilha de contas a receber', r: '/contrato/proximas-a-vencer/', rep: 'planilha-receber' },
    { t: 'Contas dos próximos 30 dias', r: '/contrato/proximos-30-dias/', rep: 'proximas-a-vencer' },
    { t: 'Consultores', r: '/contrato/consultor/list/', e: 'consultores', pessoa: ['Consultor', 'Vendedor'] },
    { t: 'Dashboard do consultor', r: '/seller/', p: 'dashConsultor' },
  ] },
  { t: 'Nota Fiscal', i: '🧾', c: [
    { t: 'Emitidas', r: '/nota-fiscal/emitidas/', e: 'notas_fiscais', f: { status: 'Emitida' } },
    { t: 'Pendentes', r: '/nota-fiscal/pendentes/', e: 'notas_fiscais', f: { status: 'Rascunho' } },
    { t: 'Canceladas', r: '/nota-fiscal/canceladas/', e: 'notas_fiscais', f: { status: 'Cancelada' } },
    { t: 'Configurações fiscais', r: '/new/nota-fiscal/business/', e: 'empresas' },
    { t: 'Todas as notas', r: '/new/nota-fiscal/overview/', e: 'notas_fiscais' },
    { t: 'Serviços de nota fiscal', r: '/nota-fiscal/servico-nfs/', e: 'servicos_nfs' },
    { t: 'Relatório de nota faturada', r: '/nota-fiscal/relatorio-nota-faturada/', rep: 'nota-faturada' },
  ] },
  { t: 'Assistência Veicular', i: '🚗', c: [
    { t: 'Solicitações', r: '/assistencia-veicular/solicitations/', e: 'solicitacoes_assistencia' },
    { t: 'Prestadores', r: '/assistencia-veicular/prestador/list/', e: 'prestadores', pessoa: ['Prestador'] },
    { t: 'Em atendimento', r: '/assistencia-veicular/em-atendimento/', e: 'solicitacoes_assistencia', f: { status: ['Prestador acionado', 'Em atendimento'] } },
    { t: 'Planos', r: '/veiculo/list-assistances/', e: 'planos_assistencia' },
    { t: 'Serviços', r: '/assistencia-veicular/servico/list/', e: 'servicos_assistencia' },
    { t: 'Motivos', r: '/assistencia-veicular/motive/list/', e: 'motivos_assistencia' },
    { t: 'Histórico de inclusões', r: '/relatorio/rel-historico-assistencias/', rep: 'historico-assistencias' },
    { t: 'Veículos com assistência', r: '/veiculo/vehicles-with-assistance/', rep: 'veiculos-assistencia' },
  ] },
  { t: 'Manutenções', i: '🔧', c: [
    { t: 'Agendadas', r: '/manutencao/agendadas/', e: 'manutencoes', f: { status: 'Agendada' } },
    { t: 'Em andamento', r: '/manutencao/em-andamento/', e: 'manutencoes', f: { status: 'Em andamento' } },
    { t: 'Histórico', r: '/manutencao/historico/', e: 'manutencoes', f: { status: ['Realizada', 'Cancelada'] } },
    { t: 'Preventivas', r: '/plano-manutencao/create/', e: 'planos_manutencao' },
    { t: 'Todas as manutenções', r: '/manutencao/list/', e: 'manutencoes' },
    { t: 'Despesas', r: '/manutencao/despesas-list/', e: 'despesas' },
    { t: 'Relatório de plano de manutenção', r: '/relatorio/rel-plano-manutencao/', rep: 'plano-manutencao' },
  ] },
  { t: 'Sinistros', i: '⚠️', c: [
    { t: 'Abertos', r: '/sinistros/abertos/', e: 'sinistros', f: { status: 'Aberto' } },
    { t: 'Em análise', r: '/sinistros/em-analise/', e: 'sinistros', f: { status: 'Em análise' } },
    { t: 'Encerrados', r: '/sinistros/encerrados/', e: 'sinistros', f: { status: ['Recuperado', 'Indenizado', 'Encerrado'] } },
    { t: 'Todos os sinistros', r: '/sinistros/list/', e: 'sinistros' },
    { t: 'Tipos de sinistro', r: '/sinistros/tipos-list/', e: 'tipos_sinistro' },
    { t: 'Categorias de ocorrências', r: '/sinistros/categorias-list/', e: 'categorias_ocorrencia' },
    { t: 'Relatório de sinistros', r: '/sinistros/rel-sinistros-criados', rep: 'sinistros-criados' },
  ] },
  { t: 'Vistorias', i: '🔍', c: [
    { t: 'Agendadas', r: '/vistoria/agendadas/', e: 'vistorias', f: { resultado: 'Pendente' } },
    { t: 'Realizadas', r: '/vistoria/realizadas/', e: 'vistorias', f: { resultado: ['Aprovado', 'Reprovado'] } },
    { t: 'Modelos de vistoria', r: '/vistoria/questionario/', e: 'questionarios', f: { modulo: 'Vistoria' } },
    { t: 'Todas as vistorias', r: '/vistoria/questionario/resposta/', e: 'vistorias' },
  ] },
  { t: 'Check List', i: '✅', c: [
    { t: 'Modelos', r: '/checksystem/questionnaire/', e: 'questionarios', f: { modulo: 'CheckSystem' } },
    { t: 'Respondidos', r: '/checksystem/respondidos/', e: 'vistorias', f: { resultado: ['Aprovado', 'Reprovado'] } },
    { t: 'Pendentes', r: '/checksystem/pendentes/', e: 'vistorias', f: { resultado: 'Pendente' } },
  ] },
  { t: 'Relatórios', i: '📈', c: [
    { t: 'Operacionais', r: '/relatorios/operacionais/', p: 'relOperacionais' },
    { t: 'Financeiros', r: '/relatorios/financeiros/', p: 'relFinanceiros' },
    { t: 'Instalações', r: '/relatorios/instalacoes/', p: 'relInstalacoes' },
    { t: 'Exportações', r: '/relatorios/exportacoes/', p: 'relExportacoes' },
  ] },
  { t: 'Anúncios', i: '📢', c: [
    { t: 'Ativos', r: '/new/announcements/ativos', e: 'anuncios', f: { ativo: 1 } },
    { t: 'Rascunhos', r: '/new/announcements/rascunhos', e: 'anuncios', f: { ativo: 0 } },
    { t: 'Histórico', r: '/new/announcements', e: 'anuncios' },
  ] },
  { t: 'Vídeo Aulas', i: '🎬', c: [
    { t: 'Todas as aulas', r: '/video-aulas/', e: 'video_aulas' },
    { t: 'Instalação', r: '/video-aulas/instalacao/', e: 'video_aulas', f: { categoria: 'Instalação' } },
    { t: 'Plataforma', r: '/video-aulas/plataforma/', e: 'video_aulas', f: { categoria: 'Plataforma' } },
  ] },
  { t: 'Novidades', i: '🎁', r: '/home/novidades/', p: 'novidades' },
  { t: 'Configurações', i: '⚙️', c: [
    { t: 'Usuários do sistema', r: '/configuracoes/usuarios/', e: 'usuarios' },
    { t: 'Perfis de acesso', r: '/usuario/permissions-groups-list/', e: 'grupos_permissao' },
    { t: 'Dados da empresa', r: '/configuracoes/empresa/', p: 'minhaConta' },
    { t: 'Integrações', r: '/configuracoes/integracoes/', e: 'config_notificacao' },
    { t: 'Grupos de horários', r: '/pessoa/grupos-horarios-list/', e: 'grupos_horario' },
    { t: 'Painel de SMS', r: '/new/settings/notifications/sms', e: 'config_notificacao', f: { canal: 'SMS' } },
    { t: 'Painel de WhatsApp', r: '/new/settings/notifications/whatsapp', e: 'config_notificacao', f: { canal: 'WhatsApp' } },
    { t: 'Painel de e-mail', r: '/new/settings/notifications/email', e: 'config_notificacao', f: { canal: 'E-mail' } },
    { t: 'Painel de push notification', r: '/new/settings/notifications/push', e: 'config_notificacao', f: { canal: 'Push' } },
    { t: 'Histórico de envio de mensagens', r: '/new/settings/notifications/history', e: 'mensagens' },
  ] },
];

// Relatórios: cada categoria do menu abre uma página com os relatórios dela (rotas em EXTRA_ROUTES ou no próprio menu)
const RELATORIOS_GRUPOS = {
  relOperacionais: { t: 'Relatórios operacionais', itens: [
    ['/relatorio/rel-rotas/', 'Rotas por ignição', 'rotas'],
    ['/relatorio/rel-km-veiculos/', 'Percurso e motorista', 'km-veiculos'],
    ['/relatorio/rel-km-dia/', 'Estatísticas por veículo', 'km-dia'],
    ['/relatorio/rel-estatistica-cliente/', 'Estatísticas por cliente', 'estatistica-cliente'],
    ['/relatorio/rel-cercas/', 'Relatório de cercas', 'cercas'],
    ['/relatorio/rel-pontos-ref/', 'Relatório de pontos de interesse', 'pontos-ref'],
    ['/relatorio/rel-velocidade/', 'Excesso de velocidade', 'velocidade'],
    ['/relatorio/rel-paradas/', 'Relatório de paradas', 'paradas'],
    ['/relatorio/rel-rotas-poi/0', 'Relatório de rotas (POI)', 'rotas-poi'],
    ['/relatorio/rel-combustivel/', 'Consumo de combustível', 'combustivel'],
    ['/relatorio/rel-eventos/', 'Relatório de eventos', 'eventos'],
    ['/relatorio/rel-comandos/', 'Relatório de comandos', 'comandos'],
    ['/relatorio/rel-ancora/', 'Relatório de âncoras', 'ancora'],
    ['/relatorio/rel-entrada-saida/', 'Relatório de sensores', 'entrada-saida'],
    ['/relatorio/rel-jornada-motorista/', 'Jornada de motorista', 'jornada-motorista'],
    ['/relatorio/rel-tratativas/', 'Relatório de tratativas', 'tratativas'],
    ['/relatorio/rel-online/', 'Veículos online', 'online'],
    ['/relatorio/rel-offline/1/', 'Offline até 24h', 'offline-1'],
    ['/relatorio/rel-offline/2/', 'Offline até 36h', 'offline-2'],
    ['/relatorio/rel-offline/3/', 'Offline há mais de 36h', 'offline-3'],
  ] },
  relFinanceiros: { t: 'Relatórios financeiros', itens: [
    ['/financeiro/resumo/'], ['/financeiro/fluxo-caixa/'], ['/relatorio/banco-extrato/'], ['/financeiro/banco/saldos/'],
    ['/financeiro/rel-faturamento'], ['/financeiro/rel-inadimplentes'], ['/financeiro/veiculos-a-bloquear/'], ['/financeiro/grupo-contas/list-vendas/'],
    ['/relatorio/rel-clientes-sem-financeiro/'], ['/financeiro/veiculos-sem-financeiro/'], ['/contrato/proximas-a-vencer/'], ['/contrato/proximos-30-dias/'],
    ['/nota-fiscal/relatorio-nota-faturada/'],
    ['/relatorio/rel-comissao-vendedor/', 'Comissão do consultor', 'comissao-vendedor'],
  ] },
  relInstalacoes: { t: 'Relatórios de instalações', itens: [
    ['/relatorio/rel-vehicle-registration/', 'Cadastro e exclusão de veículos', 'vehicle-registration'],
    ['/relatorio/rel-usuario-sem-veiculos/', 'Usuários sem veículos', 'usuario-sem-veiculos'],
    ['/relatorio/rel-chips-nao-utilizados/'], ['/new/estoques/relatorios'], ['/new/estoques/saldo'], ['/new/estoques/responsaveis'],
    ['/relatorio/rel-plano-manutencao/'], ['/relatorio/rel-historico-assistencias/'], ['/veiculo/vehicles-with-assistance/'], ['/sinistros/rel-sinistros-criados'],
  ] },
  relExportacoes: { t: 'Exportações', itens: [
    ['/relatorio/relatorio-log/', 'Relatório de log', 'log'],
    ['/relatorio/historico-destinatarios/'], ['/atendimentos/rel-services-nps/'], ['/atendimentos/rel-usuario/'],
  ] },
};

// Menu do Painel do Gestor (dono do MG-TRACK). Quem entra com login de gestor vê SOMENTE este menu;
// o usuário comum nunca vê nem acessa estas rotas (g = rota restrita ao gestor).
// Do grupo Equipamentos, o gestor vê só os equipamentos (sem o estoque de itens)
const EQUIP_GESTOR = new Set(['/equipamento/', '/equipamento/modelos/', '/equipamento/estoque/', '/equipamento/relatorio-transferencia-list/', '/equipamento/venda-equipamento/',
  '/equipamento/comando-equipamento-offline/', '/new/equipamentos/comandos-personalizados']);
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
    ...MENU.find(m => m.t === 'Equipamentos').c.filter(c => EQUIP_GESTOR.has(c.r)),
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
  '/home/novidades/admin/': { t: 'Gerenciar novidades', e: 'novidades', parent: 'Novidades' },
};

// Rotas com parâmetro (fora do menu): m = item do menu que fica marcado
const ROTAS_PARAM = [
  [/^\/pessoa\/create\/?$/, { t: 'Cadastro de pessoa', p: 'pessoaForm', parent: 'Clientes', m: '/pessoa/' }],
  [/^\/pessoa\/create\/categoria\/([^/]+)$/, { t: 'Cadastro de pessoa', p: 'pessoaNova', parent: 'Clientes', m: '/pessoa/' }],
  [/^\/pessoa\/update\/(\d+)\/?$/, { t: 'Editar pessoa', p: 'pessoaEditar', parent: 'Clientes', m: '/pessoa/' }],
  [/^\/pessoa\/detalhes\/(\d+)(?:\/([\w-]+))?\/?$/, { t: 'Ficha da pessoa', p: 'pessoaFicha', parent: 'Clientes', m: '/pessoa/' }],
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
// Relatórios listados só nas páginas de categoria (Relatórios → Operacionais, Financeiros...)
// (m = categoria marcada no menu enquanto o relatório está aberto)
for (const [pagina, g] of Object.entries(RELATORIOS_GRUPOS)) {
  const m = MENU.find(x => x.t === 'Relatórios').c.find(c => c.p === pagina).r;
  for (const [r, t, rep] of g.itens) if (!ROUTES[r] && rep) ROUTES[r] = { t, rep, r, m, parent: 'Relatórios' };
}
