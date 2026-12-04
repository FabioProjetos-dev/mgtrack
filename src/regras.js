// Regras dos módulos da documentação funcional: pessoas por categoria, arquivos, pedidos e parcelas, estoque de itens,
// transferências com aceite, importação por planilha, cobrança e painel do consultor.
// Roda no contexto da conta (ver db.js): as leituras já vêm filtradas; toda gravação cita conta_id.
const express = require('express');
const crypto = require('crypto');
const { query, one, oneSistema, querySistema, now, today, contaAtual, semearCategorias, TODAY } = require('./db');
const modelo = require('./contrato-modelo');
const { HttpError, entity, raw, coerce, checarRefs, checarCadastro, criar, actions, antesSalvar, antesExcluir, hooks, insert, update, log } = require('./crud');
const { CATEGORIAS_PADRAO, ENTRADAS, SAIDAS } = require('./schema');

const r2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const lista = v => { try { const l = JSON.parse(v || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } };
const avisar = (req, dados) => { req.extra = { ...(req.extra || {}), ...dados }; };
// Soma meses mantendo o dia (31/01 + 1 mês = 28 ou 29/02)
function somarMeses(data, n) {
  const [a, m, d] = data.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + n, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

/* ---------- Pessoas ---------- */
const comportamento = c => c ? c.comportamento || CATEGORIAS_PADRAO.find(([n]) => n === String(c.nome || '').trim().toUpperCase())?.[1] || 'Cliente' : 'Cliente';
// Pessoas de equipe/vendas também aparecem em Técnicos, Consultores e Prestadores (telas que as OS e os contratos já usam)
const ESPELHO = { Consultor: 'consultores', Vendedor: 'consultores', 'Técnico': 'tecnicos', Instalador: 'tecnicos', Prestador: 'prestadores' };
const ARQUIVOS_PESSOA = ['cnh_arquivo', 'documento_arquivo', 'comprovante_endereco'];

hooks.pessoas = async function (row, isNew) {
  const cat = row.categoria_id && await raw('categorias_pessoa', row.categoria_id);
  const comp = comportamento(cat);
  if (cat) {
    const modalidade = comp === 'Plataforma' ? 'Plataforma' : /COMODATO/i.test(cat.nome) ? 'Comodato' : null;
    if (modalidade !== row.modalidade) await update('pessoas', row.id, { modalidade });
  }
  const destino = cat ? ESPELHO[comp] : null, ativo = row.status === 'Inativo' ? 0 : 1;
  for (const t of ['consultores', 'tecnicos', 'prestadores']) {
    const atual = isNew ? null : await one(`SELECT id FROM ${t} WHERE pessoa_id = ? ORDER BY id LIMIT 1`, [row.id]);
    if (t !== destino) { if (atual) await update(t, atual.id, { ativo: 0 }); continue; }
    const d = { nome: row.nome, telefone: row.telefone, ativo, pessoa_id: row.id };
    if (t === 'prestadores') Object.assign(d, { cnpj: row.cpf_cnpj, cidade: row.cidade, uf: row.uf, servicos: lista(row.servicos_prestados).map(s => s.servico).filter(Boolean).join('\n') || null });
    else Object.assign(d, { cpf_cnpj: row.cpf_cnpj, email: row.email });
    if (t === 'consultores') Object.assign(d, { comissao_pct: row.comissao_pct, comissao_recorrencia: row.comissao_recorrencia });
    if (atual) await update(t, atual.id, d); else await insert(t, d);
  }
  const anexos = ARQUIVOS_PESSOA.map(c => row[c]).filter(Boolean);
  if (anexos.length) await query(`UPDATE arquivos SET pessoa_id = ? WHERE conta_id = ? AND pessoa_id IS NULL AND id IN (${anexos.map(() => '?').join(',')})`, [row.id, row.conta_id, ...anexos]);
  // Acesso ao portal com login = CPF/CNPJ. A senha é provisória e aleatória (os dígitos do CPF seriam fáceis de adivinhar).
  if (isNew && this.body?.criar_acesso) {
    const login = String(row.cpf_cnpj || '').replace(/\D/g, '');
    if (!login) return;
    if (await one('SELECT 1 x FROM acessos_cliente WHERE lower(login) = ?', [login])) return avisar(this, { aviso: `Já existe um acesso ao portal com o login ${login}.` });
    const senha = crypto.randomInt(10 ** 7, 10 ** 8).toString();
    const ent = entity('acessos_cliente');
    await insert('acessos_cliente', coerce(ent, { pessoa_id: row.id, nome: row.nome, login, senha, email: row.email, telefone: row.telefone, exibir_faturas: 1, ativo: 1, trocar_senha: 1 }, true));
    avisar(this, { acesso: { login, senha } });
  }
};
antesExcluir.pessoas = async row => {
  for (const [t, nome] of [['veiculos', 'veículos'], ['contas_receber', 'contas a receber'], ['pedidos', 'pedidos'], ['contratos', 'contratos'], ['ordens_servico', 'ordens de serviço']])
    if (await one(`SELECT 1 x FROM ${t} WHERE pessoa_id = ? LIMIT 1`, [row.id])) throw new HttpError(409, `${row.nome} tem ${nome} no cadastro. Mude o status para Inativo em vez de excluir.`);
  for (const a of await query('SELECT id FROM acessos_cliente WHERE pessoa_id = ?', [row.id])) await derrubar(a.id);
  await query('DELETE FROM arquivos_dados WHERE conta_id = ? AND arquivo_id IN (SELECT id FROM arquivos WHERE conta_id = ? AND pessoa_id = ?)', [row.conta_id, row.conta_id, row.id]);
  for (const t of ['acessos_cliente', 'cartoes_credito', 'linha_tempo', 'arquivos']) await query(`DELETE FROM ${t} WHERE conta_id = ? AND pessoa_id = ?`, [row.conta_id, row.id]);
  for (const t of ['consultores', 'tecnicos', 'prestadores']) await query(`UPDATE ${t} SET ativo = 0, pessoa_id = NULL WHERE conta_id = ? AND pessoa_id = ?`, [row.conta_id, row.id]);
};
antesExcluir.categorias_pessoa = async row => {
  if (await one('SELECT 1 x FROM pessoas WHERE categoria_id = ? LIMIT 1', [row.id])) throw new HttpError(409, 'Há pessoas nesta categoria. Mude a categoria delas antes de excluir.');
};

/* ---------- Acesso do cliente ao portal ---------- */
const derrubar = id => querySistema('DELETE FROM sessoes_cliente WHERE acesso_id = ?', [id]);
antesSalvar.acessos_cliente = async (data, id) => {
  if (!id && !data.senha) throw new HttpError(400, 'Informe a senha do primeiro acesso.');
  if (data.login !== undefined && await one('SELECT 1 x FROM acessos_cliente WHERE lower(login) = lower(?) AND id <> ?', [data.login, id || 0])) throw new HttpError(400, 'Já existe um usuário de cliente com este login.');
  // Senha nova ou acesso desativado: encerra as sessões abertas
  if (id && (data.senha || data.ativo === 0)) await derrubar(id);
};
antesExcluir.acessos_cliente = row => derrubar(row.id);
actions.acessos_cliente = { async derrubar(row) { await derrubar(row.id); return 'Sessões encerradas.'; } };

/* ---------- Quem registrou ---------- */
antesSalvar.motoristas = async function (data, id) { if (!id) data.registrado_por = this.user?.nome || null; };
antesSalvar.linha_tempo = async function (data, id) { if (!id) { data.criado_por = this.user?.nome || null; data.data ||= now(); } };
antesSalvar.listsystem = async (data, id) => {
  if (!id) data.data_inclusao ||= today();
  if (data.pessoa_id && !data.cpf_cnpj) data.cpf_cnpj = (await raw('pessoas', data.pessoa_id))?.cpf_cnpj ?? null;
};
antesSalvar.contas_pagar = async data => { if (data.fornecedor_id && !data.fornecedor) data.fornecedor = (await raw('pessoas', data.fornecedor_id))?.nome ?? null; };
// Banco vinculado ao Asaas (src/conta-asaas.js): o saldo inicial é calculado a partir do saldo real e não é editado à mão
antesSalvar.bancos = async (data, id) => {
  if (id && (await raw('bancos', id))?.integracao) delete data.saldo_inicial;
};
antesExcluir.bancos = async row => { await query('DELETE FROM movimentos_banco WHERE banco_id = ? AND conta_id = ?', [row.id, row.conta_id]); };
// Vídeo aula: só links http(s), para o botão Assistir não abrir outro tipo de endereço
antesSalvar.video_aulas = async data => {
  if (data.url !== undefined && data.url !== null) {
    const u = String(data.url).trim();
    if (!/^https?:\/\/[^\s]+$/i.test(u)) throw new HttpError(400, 'Link do vídeo inválido: use o endereço completo, começando com https://');
    data.url = u.slice(0, 500);
  }
};
antesSalvar.transferencias_banco = async data => {
  if (data.origem_id && data.origem_id === data.destino_id) throw new HttpError(400, 'Os bancos de origem e destino devem ser diferentes.');
  if (data.valor !== undefined && !(data.valor > 0)) throw new HttpError(400, 'Informe um valor maior que zero.');
};

/* ---------- Ordem de serviço: checklist obrigatório ---------- */
antesSalvar.ordens_servico = async function (data, id) {
  if (!id) data.criado_por = this.user?.nome || null;
  if (data.status !== 'Finalizado') return;
  const atual = id ? await raw('ordens_servico', id) : {};
  if (atual?.status === 'Finalizado') return;
  if (!(data.checklist_obrigatorio ?? atual.checklist_obrigatorio)) return;
  if (!id || !await one("SELECT 1 x FROM vistorias WHERE ordem_id = ? AND resultado IN ('Aprovado','Reprovado') LIMIT 1", [id]))
    throw new HttpError(400, 'Esta OS exige checklist: registre a vistoria respondida (Vistorias → Vistorias) ligada a ela antes de finalizar.');
};

/* ---------- NFS-e na fila quando a conta é recebida ---------- */
const receberAntes = hooks.contas_receber;
hooks.contas_receber = async function (row, isNew) {
  await receberAntes.call(this, row, isNew);
  if (row.status !== 'Pago' || !row.pessoa_id) return;
  if (!(await raw('pessoas', row.pessoa_id))?.enfileirar_nfse) return;
  if (await one("SELECT 1 x FROM notas_fiscais WHERE conta_receber_id = ? AND status <> 'Cancelada' LIMIT 1", [row.id])) return;
  await actions.contas_receber.nota.call(this, row);
};

/* ---------- Transferência de equipamentos com aceite ---------- */
antesSalvar.transferencias = async function (data) {
  data.solicitado_por = this.user?.nome || null;
  if (data.equipamento_id && await one("SELECT 1 x FROM transferencias WHERE equipamento_id = ? AND status = 'Pendente' LIMIT 1", [data.equipamento_id])) throw new HttpError(409, 'Este equipamento já tem uma transferência pendente.');
};
// Muda o status só se ainda estiver pendente (dois cliques ou dois usuários não processam duas vezes)
async function decidir(tabela, row, status) {
  const [x] = await query(`UPDATE ${tabela} SET status = ? WHERE id = ? AND conta_id = ? AND status = 'Pendente' RETURNING id`, [status, row.id, row.conta_id]);
  if (!x) throw new HttpError(409, 'Esta transferência não está pendente.');
}
actions.transferencias = {
  async aceitar(row) { await decidir('transferencias', row, 'Aceita'); await update('equipamentos', row.equipamento_id, { estoque_id: row.destino_id, status: 'Em estoque' }); return 'Transferência aceita.'; },
  async recusar(row) { await decidir('transferencias', row, 'Recusada'); return 'Transferência recusada.'; },
};

/* ---------- Estoque de itens ---------- */
const saldo = async (item, estoque) => (await one(`SELECT COALESCE(SUM(qtd_saldo),0) s FROM movimentos_estoque WHERE item_id = ?${estoque ? ' AND estoque_id = ?' : ''}`, estoque ? [item, estoque] : [item])).s;
const emMaos = async (item, pessoa) => (await one(`SELECT COALESCE(SUM(CASE WHEN tipo = 'Entrega a responsável' THEN quantidade ELSE -quantidade END),0) s FROM movimentos_estoque
  WHERE item_id = ? AND responsavel_id = ? AND tipo IN ('Entrega a responsável','Devolução de responsável','Baixa por extravio')`, [item, pessoa])).s;

antesSalvar.movimentos_estoque = async function (data) {
  const { tipo, item_id: item, estoque_id: estoque, quantidade: q } = data;
  if (tipo.startsWith('Transferência')) throw new HttpError(400, 'Use Estoques → Transferências para mover itens entre estoques.');
  if (!(tipo === 'Ajuste de inventário' ? q >= 0 : q > 0)) throw new HttpError(400, 'Informe uma quantidade válida.');
  const it = await raw('itens_estoque', item);
  if (it.controle === 'Serial' && tipo !== 'Ajuste de inventário') {
    if (q !== 1) throw new HttpError(400, 'Item com controle serial: lance uma unidade por vez.');
    if (!data.serie) throw new HttpError(400, 'Informe o nº de série.');
  }
  if (['Entrega a responsável', 'Devolução de responsável', 'Baixa por extravio'].includes(tipo)) {
    if (!data.responsavel_id) throw new HttpError(400, 'Informe o responsável.');
    if (tipo !== 'Entrega a responsável' && await emMaos(item, data.responsavel_id) < q) throw new HttpError(400, 'O responsável não tem essa quantidade em mãos.');
  }
  if (['Consumo OS', 'Estorno OS'].includes(tipo) && !data.ordem_id) throw new HttpError(400, 'Informe a ordem de serviço.');
  const s = await saldo(item, estoque);
  if (SAIDAS.includes(tipo) && s < q) throw new HttpError(400, `Saldo insuficiente neste estoque (disponível: ${s}).`);
  // A baixa por extravio não mexe no saldo: o item já tinha saído na entrega ao responsável
  data.qtd_saldo = ENTRADAS.includes(tipo) ? q : SAIDAS.includes(tipo) ? -q : tipo === 'Ajuste de inventário' ? q - s : 0;
  data.data = now(); data.usuario = this.user?.nome || null;
  if (tipo === 'Entrada compra' && data.custo_unitario != null) {
    const total = Math.max(await saldo(item), 0);
    await update('itens_estoque', item, { custo_medio: r2((total * (it.custo_medio || 0) + q * data.custo_unitario) / (total + q)) });
  } else data.custo_unitario = it.custo_medio;
};
antesExcluir.itens_estoque = async row => { if (await one('SELECT 1 x FROM movimentos_estoque WHERE item_id = ? LIMIT 1', [row.id])) throw new HttpError(409, 'O item já tem movimentações. Desmarque "Ativo" em vez de excluir.'); };
antesExcluir.estoques = async row => {
  if (await one('SELECT 1 x FROM movimentos_estoque WHERE estoque_id = ? LIMIT 1', [row.id]) || await one('SELECT 1 x FROM equipamentos WHERE estoque_id = ? LIMIT 1', [row.id]))
    throw new HttpError(409, 'O estoque tem equipamentos ou movimentações. Desmarque "Ativo" em vez de excluir.');
};
antesSalvar.transferencias_item = async function (data) {
  if (data.origem_id === data.destino_id) throw new HttpError(400, 'Os estoques de origem e destino devem ser diferentes.');
  if (!(data.quantidade > 0)) throw new HttpError(400, 'Informe uma quantidade válida.');
  const s = await saldo(data.item_id, data.origem_id);
  if (s < data.quantidade) throw new HttpError(400, `Saldo insuficiente na origem (disponível: ${s}).`);
  data.data = now(); data.usuario = this.user?.nome || null;
};
const moverItem = async (req, t, tipo, estoque) => insert('movimentos_estoque', { tipo, item_id: t.item_id, estoque_id: estoque, quantidade: t.quantidade, qtd_saldo: tipo === 'Transferência saída' ? -t.quantidade : t.quantidade,
  custo_unitario: (await raw('itens_estoque', t.item_id))?.custo_medio ?? null, transferencia_id: t.id, data: now(), usuario: req.user?.nome || null });
// Ao pedir a transferência o item sai da origem (em trânsito); entra no destino no aceite ou volta se for recusada/cancelada
hooks.transferencias_item = async function (row, isNew) { if (isNew) await moverItem(this, row, 'Transferência saída', row.origem_id); };
actions.transferencias_item = {
  async aceitar(row) { await decidir('transferencias_item', row, 'Aceita'); await moverItem(this, row, 'Transferência entrada', row.destino_id); return 'Transferência aceita.'; },
  async recusar(row) { await decidir('transferencias_item', row, 'Recusada'); await moverItem(this, row, 'Transferência estorno', row.origem_id); return 'Transferência recusada. Os itens voltaram para a origem.'; },
  async cancelar(row) { await decidir('transferencias_item', row, 'Cancelada'); await moverItem(this, row, 'Transferência estorno', row.origem_id); return 'Transferência cancelada. Os itens voltaram para a origem.'; },
};

/* ---------- Pedidos: itens, parcelas e documentos ---------- */
const totalItem = i => (i.quantidade ?? 1) * (i.valor || 0) * (1 - (i.desconto || 0) / 100);
antesSalvar.pedidos = async (data, id) => {
  const atual = id ? await raw('pedidos', id) : {};
  const itens = lista('itens' in data ? data.itens : atual.itens);
  if (itens.some(i => (i.quantidade ?? 1) <= 0 || (i.valor || 0) < 0 || (i.desconto || 0) < 0 || (i.desconto || 0) > 100)) throw new HttpError(400, 'Itens: confira quantidade, valor e desconto.');
  const parcelas = data.parcelas ?? atual.parcelas ?? 1;
  if (!Number.isInteger(parcelas) || parcelas < 1 || parcelas > 120) throw new HttpError(400, 'O número de parcelas deve ser de 1 a 120.');
  if (itens.length) {
    const valor = r2(itens.reduce((s, i) => s + totalItem(i), 0));
    if (atual.financeiro_gerado && (valor !== atual.valor_parcela || parcelas !== atual.parcelas))
      throw new HttpError(409, 'As parcelas deste pedido já foram geradas. Cancele o pedido e crie outro para mudar itens ou parcelas.');
    Object.assign(data, { valor_parcela: valor, valor_total: r2(valor * parcelas), quantidade: itens.length, servico_id: itens.find(i => i.servico_id)?.servico_id ?? null });
  } else if (atual.financeiro_gerado) throw new HttpError(409, 'As parcelas deste pedido já foram geradas: os itens não podem ser removidos.');
  if (!id) data.data ||= today();
  const inicio = data.data_inicio ?? atual.data_inicio;
  if (inicio && !(data.data_fim ?? atual.data_fim)) data.data_fim = somarMeses(inicio, parcelas);
};
async function gerarFinanceiro(req, p) {
  if (p.status === 'Cancelado') throw new HttpError(400, 'Pedido cancelado.');
  if (p.sem_financeiro) throw new HttpError(400, 'O pedido está marcado como "Sem financeiro".');
  if (!p.primeira_parcela) throw new HttpError(400, 'Informe a data da primeira parcela no pedido.');
  if (!(p.valor_parcela > 0)) throw new HttpError(400, 'Inclua os itens do pedido com valor.');
  if ((await raw('pessoas', p.pessoa_id))?.assinatura_obrigatoria && p.assinatura !== 'Assinado') throw new HttpError(400, 'Este cliente exige contrato assinado: mude a situação da assinatura para "Assinado" e gere o financeiro.');
  // Marca antes de gravar: dois cliques não geram parcelas em dobro
  const [ok] = await query('UPDATE pedidos SET financeiro_gerado = 1 WHERE id = ? AND conta_id = ? AND COALESCE(financeiro_gerado,0) = 0 RETURNING id', [p.id, p.conta_id]);
  if (!ok) throw new HttpError(409, 'O financeiro deste pedido já foi gerado.');
  try {
    const grupo = await insert('grupos_contas', { nome: `Pedido ${p.numero}`, pessoa_id: p.pessoa_id, categoria_id: p.categoria_id, centro_custo_id: p.centro_custo_id, consultor_id: p.consultor_id,
      valor_original: p.valor_total, data: today(), pedido_id: p.id });
    const cols = ['conta_id', 'descricao', 'pessoa_id', 'pedido_id', 'grupo_conta_id', 'consultor_id', 'banco_id', 'categoria_id', 'centro_custo_id', 'forma_pagamento', 'valor', 'vencimento', 'parcela', 'numero_parcela', 'status'];
    const params = [];
    for (let i = 1; i <= p.parcelas; i++) params.push(p.conta_id, `Pedido ${p.numero} (${i}/${p.parcelas})`, p.pessoa_id, p.id, grupo, p.consultor_id, p.banco_id, p.categoria_id, p.centro_custo_id, p.forma_pagamento,
      p.valor_parcela, somarMeses(p.primeira_parcela, i - 1), `${i}/${p.parcelas}`, i, 'Aberto');
    await query(`INSERT INTO contas_receber (${cols.join(', ')}) VALUES ${Array(p.parcelas).fill(`(${cols.map(() => '?').join(',')})`).join(',')}`, params);
  } catch (e) {
    await query('DELETE FROM grupos_contas WHERE pedido_id = ? AND conta_id = ?', [p.id, p.conta_id]).catch(() => {});
    await query('UPDATE pedidos SET financeiro_gerado = 0 WHERE id = ? AND conta_id = ?', [p.id, p.conta_id]).catch(() => {});
    throw e;
  }
  return `${p.parcelas} parcela(s) gerada(s) em Contas a receber.`;
}
hooks.pedidos = async function (row, isNew) {
  if (!isNew) return;
  if (!row.numero) await update('pedidos', row.id, { numero: `P${String(row.id).padStart(5, '0')}` });
  if (row.sem_financeiro || !row.primeira_parcela || row.status === 'Cancelado') return;
  // O pedido já foi salvo: se as parcelas não puderem ser geradas agora, avisa o motivo
  try { avisar(this, { aviso: await gerarFinanceiro(this, await raw('pedidos', row.id)) }); }
  catch (e) { if (!e.status) throw e; avisar(this, { aviso: `Pedido salvo sem parcelas. ${e.message}` }); }
};
antesExcluir.pedidos = async row => { if (await one('SELECT 1 x FROM contas_receber WHERE pedido_id = ? LIMIT 1', [row.id])) throw new HttpError(409, 'O pedido tem parcelas em Contas a receber. Use "Cancelar pedido".'); };
actions.pedidos = {
  financeiro(row) { return gerarFinanceiro(this, row); },
  async cancelar(row) {
    await update('pedidos', row.id, { status: 'Cancelado' });
    const c = await query("UPDATE contas_receber SET status = 'Cancelado' WHERE pedido_id = ? AND conta_id = ? AND status = 'Aberto' RETURNING id", [row.id, row.conta_id]);
    return `Pedido cancelado. ${c.length} parcela(s) em aberto cancelada(s).`;
  },
};

const VARIAVEIS = ['QUEBRA_DE_PAGINA', 'DATA_HOJE', 'PEDIDO_NUMERO', 'DESCRICAO_SERVICO', 'DURACAO_CONTRATO', 'OBS_CONTRATO', 'SERVICO', 'VALOR_SERVICO', 'VALOR_TOTAL', 'EQUIPAMENTO', 'VALOR_FIPE',
  'RAZAO_SOCIAL_CLIENTE', 'NOME_FANTASIA_CLIENTE', 'CPF_CNPJ_CLIENTE', 'RG_CLIENTE', 'DATA_NASCIMENTO_CLIENTE', 'ENDERECO_CLIENTE', 'CIDADE_CLIENTE', 'ESTADO_CLIENTE', 'EMAIL_CLIENTE', 'CONTATO_CLIENTE', 'ASSINATURA_CLIENTE',
  'VEICULO', 'VEICULO_DESCRICAO', 'VEICULO_PLACA', 'VEICULO_CHASSI', 'VEICULO_RENAVAM', 'RAZAO_SOCIAL_EMPRESA', 'NOME_FANTASIA_EMPRESA', 'ENDERECO_EMPRESA', 'CNPJ_EMPRESA', 'SITE_EMPRESA', 'EMAIL_EMPRESA', 'ASSINATURA_EMPRESA'];
async function preencher(texto, p) {
  const c = await raw('pessoas', p.pessoa_id) || {}, e = await one('SELECT * FROM empresas ORDER BY id LIMIT 1') || {};
  const vs = await query('SELECT v.*, q.imei FROM veiculos v LEFT JOIN equipamentos q ON q.id = v.equipamento_id WHERE v.pessoa_id = ? ORDER BY v.placa', [p.pessoa_id]);
  const nomes = Object.fromEntries((await query('SELECT id, nome FROM servicos')).map(s => [s.id, s.nome]));
  const itens = lista(p.itens), br = d => d ? String(d).slice(0, 10).split('-').reverse().join('/') : '';
  const rs = v => v == null ? '' : 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const j = f => vs.map(f).filter(Boolean).join(', '), linha = n => `\n\n_________________________________________\n${n || ''}`;
  const V = {
    QUEBRA_DE_PAGINA: '\f', DATA_HOJE: br(today()), PEDIDO_NUMERO: p.numero, DURACAO_CONTRATO: p.parcelas ? `${p.parcelas} meses` : '', OBS_CONTRATO: p.observacao,
    SERVICO: itens.map(i => nomes[i.servico_id] || i.descricao).filter(Boolean).join(', '), DESCRICAO_SERVICO: itens.map(i => i.descricao || nomes[i.servico_id]).filter(Boolean).join('; '),
    VALOR_SERVICO: rs(p.valor_parcela), VALOR_TOTAL: rs(p.valor_total), EQUIPAMENTO: j(v => v.imei), VALOR_FIPE: j(v => rs(v.valor_fipe)),
    RAZAO_SOCIAL_CLIENTE: c.nome, NOME_FANTASIA_CLIENTE: c.nome_fantasia, CPF_CNPJ_CLIENTE: c.cpf_cnpj, RG_CLIENTE: c.rg, DATA_NASCIMENTO_CLIENTE: br(c.data_nascimento),
    ENDERECO_CLIENTE: [c.endereco, c.numero, c.complemento, c.bairro].filter(Boolean).join(', '), CIDADE_CLIENTE: c.cidade, ESTADO_CLIENTE: c.uf, EMAIL_CLIENTE: c.email, CONTATO_CLIENTE: c.telefone, ASSINATURA_CLIENTE: linha(c.nome),
    VEICULO: j(v => [v.marca, v.modelo, v.placa].filter(Boolean).join(' ')), VEICULO_DESCRICAO: j(v => [v.marca, v.modelo, v.ano, v.cor].filter(Boolean).join(' ')), VEICULO_PLACA: j(v => v.placa), VEICULO_CHASSI: j(v => v.chassi), VEICULO_RENAVAM: j(v => v.renavam),
    RAZAO_SOCIAL_EMPRESA: e.razao_social, NOME_FANTASIA_EMPRESA: e.nome_fantasia, ENDERECO_EMPRESA: e.endereco, CNPJ_EMPRESA: e.cnpj, SITE_EMPRESA: e.site, EMAIL_EMPRESA: e.email, ASSINATURA_EMPRESA: linha(e.razao_social),
  };
  // Campos do editor de modelos de contrato (contratante.nome, contrato.valor...): o pedido faz o papel do contrato
  const cfg = await one('SELECT * FROM contrato_config LIMIT 1') || {};
  const empresa = e.razao_social || e.nome_fantasia ? { ...e, razao_social: e.razao_social || e.nome_fantasia } : await oneSistema('SELECT nome, documento, email, telefone, cidade FROM contas WHERE id = ?', [contaAtual()]) || {};
  const dados = modelo.montarDados({ contrato: { numero: p.numero, data_inicio: p.data_inicio || p.data, data_fim: p.data_fim, periodicidade: 'Mensal', valor_mensal: p.valor_parcela,
    qtd_parcelas: p.parcelas, observacoes: p.observacao, primeiro_vencimento: p.primeira_parcela }, cliente: c, veiculos: vs, empresa, config: cfg, servico: { nome: V.SERVICO }, hoje: today() });
  const N = { clausulas_adicionais: dados.clausulas_adicionais, assinaturas: V.ASSINATURA_EMPRESA + V.ASSINATURA_CLIENTE,
    tabela_veiculos: vs.map(v => '- ' + [v.placa, v.marca, v.modelo, v.ano, v.cor].filter(Boolean).join(' ')).join('\n') };
  for (const g of ['contrato', 'contratada', 'contratante', 'veiculo']) for (const [k, v] of Object.entries(dados[g])) N[`${g}.${k}`] = v;
  N.tabela_veiculo = N.tabela_veiculos;
  const valor = k => Object.hasOwn(V, k) ? V[k] : Object.hasOwn(N, k) ? (N[k] ?? '') : undefined;
  let s = String(texto || '');
  // Trechos condicionais: {{#campo}}...{{/campo}} (só com valor) e {{^campo}}...{{/campo}} (só vazio)
  for (let i = 0; i < 5; i++) s = s.replace(/\{\{\s*([#^])\s*([\w.]+)\s*\}\}([\s\S]*?)\{\{\s*\/\s*\2\s*\}\}/g, (m, tipo, k, dentro) => { const v = valor(k); return (tipo === '#') === !!(v != null && v !== '' && v !== 0) ? dentro : ''; });
  let n = 0;
  s = s.replace(/\{\{\s*clausula\s*\}\}/gi, () => `${++n}ª`);
  s = s.replace(/^#{1,3}\s+/gm, '').replace(/\*\*(.+?)\*\*/g, '$1');
  return s.replace(/\{\{\s*([A-Za-z_][\w.]*)\s*\}\}/g, (m, k) => { const v = valor(k); return v === undefined ? m : String(v ?? ''); });
}

/* ---------- Arquivos ---------- */
const LIMITE_ARQUIVO = 3 * 1024 * 1024; // a Vercel recusa corpo acima de 4,5 MB
const NA_TELA = { 'image/png': 1, 'image/jpeg': 1, 'image/webp': 1, 'image/gif': 1, 'application/pdf': 1 };
antesExcluir.arquivos = row => query('DELETE FROM arquivos_dados WHERE arquivo_id = ? AND conta_id = ?', [row.id, row.conta_id]);

/* ---------- Importação por planilha ---------- */
const semAcento = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
async function traduzirLinha(ent, linha, cache) {
  const body = {};
  for (const f of ent.fields) {
    if (f.hidden || f.fixo || ['file', 'lista', 'password', 'secret'].includes(f.type)) continue;
    const chave = Object.keys(linha).find(k => semAcento(k) === semAcento(f.label) || semAcento(k) === f.name);
    let v = chave === undefined ? '' : String(linha[chave] ?? '').trim();
    if (!v) continue;
    if (f.type === 'ref') {
      const r = entity(f.ref);
      cache[f.ref] ||= new Map((await query(`SELECT id, "${r.title}"::text t FROM ${f.ref}`)).map(x => [semAcento(x.t), x.id]));
      const id = cache[f.ref].get(semAcento(v));
      if (!id) throw new HttpError(400, `${f.label}: "${v}" não está cadastrado(a)`);
      v = id;
    } else if (f.type === 'bool') v = ['sim', 's', '1', 'true', 'x'].includes(semAcento(v)) ? 1 : 0;
    else if (f.type === 'date') v = v.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1');
    else if (f.type === 'datetime') v = v.replace(/^(\d{2})\/(\d{2})\/(\d{4})/, '$3-$2-$1');
    else if (['number', 'money'].includes(f.type)) { v = v.replace(/R\$|\s/g, ''); if (v.includes(',')) v = v.replace(/\./g, ''); }
    else if (f.type === 'select') v = f.options.find(o => semAcento(o) === semAcento(v)) ?? v;
    body[f.name] = v;
  }
  return body;
}

function makeRegras() {
  const r = express.Router();

  r.post('/arquivos', express.raw({ type: () => true, limit: LIMITE_ARQUIVO }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Arquivo vazio.');
    const nome = String(req.query.nome || 'arquivo').replace(/[\u0000-\u001f"\\/]/g, '_').slice(0, 160);
    const tipo = /^[\w.+-]+\/[\w.+-]+$/.test(req.query.tipo || '') ? String(req.query.tipo).slice(0, 100) : 'application/octet-stream';
    const data = { nome, tipo, tamanho: req.body.length };
    for (const k of ['pessoa_id', 'veiculo_id', 'ordem_id']) if (Number(req.query[k])) data[k] = Number(req.query[k]);
    await checarRefs(entity('arquivos'), data);
    const id = await insert('arquivos', data);
    try { await query('INSERT INTO arquivos_dados (arquivo_id, conta_id, dados) VALUES (?,?,?)', [id, contaAtual(), req.body]); }
    catch (e) { await query('DELETE FROM arquivos WHERE id = ? AND conta_id = ?', [id, contaAtual()]).catch(() => {}); throw e; }
    await log(req.user, 'Inclusão', 'Arquivos', id, nome);
    res.status(201).json({ id, nome });
  });
  r.get('/arquivos/:id/conteudo', async (req, res) => {
    const a = await one('SELECT a.nome, a.tipo, d.dados FROM arquivos a JOIN arquivos_dados d ON d.arquivo_id = a.id WHERE a.id = ?', [parseInt(req.params.id, 10) || 0]);
    if (!a) throw new HttpError(404, 'Arquivo não encontrado');
    // Só imagem e PDF abrem no navegador; o resto é baixado (um HTML enviado nunca roda no endereço do sistema)
    const abrir = Object.hasOwn(NA_TELA, a.tipo);
    res.set({ 'Content-Type': abrir ? a.tipo : 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store',
      'Content-Disposition': `${abrir ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nome).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))}` });
    res.send(Buffer.from(a.dados));
  });

  // Categorias com o comportamento de cada uma (o formulário de pessoa muda conforme ele).
  // Conta antiga: na primeira vez, cria as categorias padrão e define o comportamento das existentes.
  r.get('/pessoas/categorias', async (req, res) => {
    const ler = () => query('SELECT id, nome, comportamento FROM categorias_pessoa ORDER BY nome');
    let l = await ler();
    if (!l.some(c => c.comportamento)) { await semearCategorias(req.user.conta_id); l = await ler(); }
    res.json(l.map(c => ({ id: c.id, nome: c.nome, comportamento: comportamento(c) })));
  });
  r.get('/pessoas/:id/resumo', async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0;
    if (!await raw('pessoas', id)) throw new HttpError(404, 'Pessoa não encontrada');
    const abas = ['veiculos', 'acessos_cliente', 'pedidos', 'linha_tempo', 'motoristas', 'cartoes_credito', 'arquivos', 'contas_receber', 'ordens_servico'];
    res.json(await one(`SELECT ${abas.map(t => `(SELECT COUNT(*) FROM ${t} WHERE pessoa_id = ?) AS q_${t}`).join(', ')},
      (SELECT COALESCE(SUM(valor),0) FROM contas_receber WHERE pessoa_id = ? AND status = 'Aberto' AND vencimento < ${TODAY}) vencido`, [...abas.map(() => id), id]));
  });

  r.post('/importar/:ent', async (req, res) => {
    const ent = entity(req.params.ent), linhas = req.body?.linhas;
    if (!ent.lote) throw new HttpError(404, 'Este módulo não aceita importação');
    if (!Array.isArray(linhas) || !linhas.length || linhas.length > 50) throw new HttpError(400, 'Envie de 1 a 50 linhas por vez');
    const cache = {}, erros = []; let ok = 0;
    for (const [i, linha] of linhas.entries()) {
      try {
        const body = await traduzirLinha(ent, linha || {}, cache);
        if (req.body.simular) { const d = coerce(ent, body, true); await checarRefs(ent, d); await checarCadastro(req, ent, d); }
        else await criar({ user: req.user, body }, ent, body);
        ok++;
      } catch (e) {
        if (!e.status && e.code !== '23505') console.error('[importar]', e);
        erros.push({ linha: i, erro: e.status ? e.message : e.code === '23505' ? 'já existe um cadastro com este valor' : 'erro interno' });
      }
    }
    res.json({ ok, erros });
  });

  r.get('/contratos/variaveis', (req, res) => res.json(VARIAVEIS));
  r.get('/pedidos/:id/documentos', async (req, res) => {
    const p = await raw('pedidos', parseInt(req.params.id, 10) || 0);
    if (!p) throw new HttpError(404, 'Pedido não encontrado');
    const docs = [];
    const m = p.modelo_contrato_id && await raw('modelos_contrato', p.modelo_contrato_id);
    if (m?.conteudo) docs.push({ titulo: m.nome, texto: await preencher(m.conteudo, p) });
    for (const t of await query('SELECT titulo, conteudo FROM termos WHERE ativo = 1 ORDER BY tipo, titulo')) docs.push({ titulo: t.titulo, texto: await preencher(t.conteudo, p) });
    res.json({ numero: p.numero, docs });
  });

  // Contas vencidas dos clientes marcados com "Enviar conta vencida para cobrança" e o último contato do cobrador
  r.get('/cobranca/vencidas', async (req, res) => res.json(await query(`SELECT r.id, r.descricao, r.valor, r.vencimento, r.parcela, r.forma_pagamento, p.id pessoa_id, p.nome cliente, p.telefone,
      ${TODAY} - r.vencimento dias, (SELECT COUNT(*) FROM linha_tempo l WHERE l.conta_receber_id = r.id) qtd,
      (SELECT l.data FROM linha_tempo l WHERE l.conta_receber_id = r.id ORDER BY l.id DESC LIMIT 1) ultima, (SELECT COALESCE(l.descricao, l.titulo) FROM linha_tempo l WHERE l.conta_receber_id = r.id ORDER BY l.id DESC LIMIT 1) obs
    FROM contas_receber r JOIN pessoas p ON p.id = r.pessoa_id WHERE r.status = 'Aberto' AND r.vencimento < ${TODAY} AND p.enviar_cobranca = 1 ORDER BY r.vencimento LIMIT 1000`)));

  // Painel do consultor: recorrência vale para todas as parcelas; porcentagem, só para a primeira de cada pedido (ou conta avulsa)
  r.get('/consultor/painel', async (req, res) => {
    const mes = /^\d{4}-\d{2}$/.test(req.query.mes || '') ? req.query.mes : today().slice(0, 7);
    const campo = req.query.por === 'pagamento' ? 'r.data_pagamento' : 'r.vencimento', id = parseInt(req.query.consultor, 10) || 0;
    const linhas = await query(`SELECT r.id, r.descricao, p.nome cliente, r.valor, r.valor_pago, r.parcela, r.status, r.vencimento, r.data_pagamento,
        ROUND((COALESCE(r.valor_pago, r.valor) * CASE WHEN COALESCE(c.comissao_recorrencia,0) > 0 THEN c.comissao_recorrencia WHEN COALESCE(r.numero_parcela,1) = 1 THEN COALESCE(c.comissao_pct,0) ELSE 0 END / 100)::numeric, 2) comissao
      FROM contas_receber r JOIN consultores c ON c.id = r.consultor_id LEFT JOIN pessoas p ON p.id = r.pessoa_id
      WHERE r.consultor_id = ? AND r.status <> 'Cancelado' AND to_char(${campo}, 'YYYY-MM') = ? ORDER BY ${campo}`, [id, mes]);
    const vendas = await one("SELECT COUNT(*) n, COALESCE(SUM(valor_total),0) s FROM pedidos WHERE consultor_id = ? AND status <> 'Cancelado' AND to_char(data, 'YYYY-MM') = ?", [id, mes]);
    const soma = f => r2(linhas.filter(f).reduce((s, l) => s + (l.comissao || 0), 0)), hoje = today();
    res.json({ mes, vendas, linhas, total: soma(() => true), paga: soma(l => l.status === 'Pago'), aberto: soma(l => l.status === 'Aberto' && l.vencimento >= hoje), vencida: soma(l => l.status === 'Aberto' && l.vencimento < hoje) });
  });
  return r;
}

module.exports = { makeRegras, comportamento, somarMeses };
