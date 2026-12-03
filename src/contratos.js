// Gestão de contratos — mesma lógica do LeandroLoc (routes/contratos.js, routes/assinatura.js, lib/assinatura.js), adaptada ao rastreamento:
// - ao criar, gera as parcelas em Contas a receber (prazo indeterminado: sempre 30 dias à frente) e a taxa de instalação;
// - renovar (mais parcelas), encerrar/rescindir (cancela as parcelas futuras e lança multa), suspender/reativar e excluir sem pagamentos;
// - documento pelo modelo (vários modelos, um padrão, texto próprio por contrato, importação de .docx);
// - assinatura do cliente pelo celular (link de uso único com QR Code), assinatura padrão da empresa e contrato assinado importado (PDF ou foto).
// Roda no contexto da conta (ver db.js): as leituras já vêm filtradas; toda gravação cita conta_id.
const express = require('express');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { query, one, oneSistema, querySistema, comConta, contaAtual, today, now, NOW, TODAY } = require('./db');
const { HttpError, raw, antesSalvar, antesExcluir, hooks, actions, insert, update, log } = require('./crud');
const modelo = require('./contrato-modelo');
const { converter } = require('./importar-modelo');

const { somarPeriodo, somarDias } = modelo;
const r2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const lista = v => { try { const l = JSON.parse(v || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } };
const avisar = (req, dados) => { req.extra = { ...(req.extra || {}), ...dados }; };
const idDe = v => { const n = parseInt(v, 10); if (!n) throw new HttpError(400, 'ID inválido'); return n; };
const txt = (v, max = 2000) => { const s = String(v ?? '').trim(); return s ? s.slice(0, max) : null; };
const num = v => { if (v === '' || v == null) return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const data = v => (DATA.test(String(v || '').slice(0, 10)) ? String(v).slice(0, 10) : null);

// Prazo indeterminado: mantém as parcelas geradas até este número de dias à frente
const DIAS_A_FRENTE = 30;
const MAX_PARCELAS = 520;
const MAX_MODELO = 60000;
const MINUTOS_LINK = 30;
const MAX_IMAGEM = 1_500_000; // caracteres do data URL; uma assinatura desenhada fica bem abaixo disso
const MAX_ARQUIVO = 3 * 1024 * 1024;
const EM_VIGOR = ['Ativo', 'Suspenso'];
const nomePeriodo = per => { const n = modelo.PERIODOS[per]?.nome || 'mês'; return n.charAt(0).toUpperCase() + n.slice(1); };
const veiculosDe = row => [...new Set(lista(row.veiculos).map(l => Number(l.veiculo_id)).filter(Boolean))];

/* ---------- Parcelas ---------- */

// Quantas parcelas cobrem até DIAS_A_FRENTE dias a partir de hoje (com um mínimo)
function parcelasAteLimite(proximoVenc, per, minimo) {
  const limite = somarDias(today(), DIAS_A_FRENTE);
  let n = 0;
  while (n < MAX_PARCELAS && (n < minimo || somarPeriodo(proximoVenc, per, n) <= limite)) n++;
  return n;
}

async function gerarParcelas(ct, primeiroVenc, quantidade, numeroInicial) {
  if (!quantidade) return;
  const total = ct.prazo_indeterminado ? null : numeroInicial - 1 + quantidade;
  const cols = ['conta_id', 'descricao', 'pessoa_id', 'contrato_id', 'consultor_id', 'valor', 'vencimento', 'parcela', 'numero_parcela', 'status'];
  for (let ini = 0; ini < quantidade; ini += 100) {
    const params = [], fim = Math.min(quantidade, ini + 100);
    for (let i = ini; i < fim; i++) {
      const n = numeroInicial + i;
      params.push(ct.conta_id, `Contrato ${ct.numero || ct.id} — ${nomePeriodo(ct.periodicidade)} ${n}`, ct.pessoa_id, ct.id, ct.consultor_id,
        ct.valor_mensal, somarPeriodo(primeiroVenc, ct.periodicidade, i), total ? `${n}/${total}` : String(n), n, 'Aberto');
    }
    await query(`INSERT INTO contas_receber (${cols.join(', ')}) VALUES ${Array(fim - ini).fill(`(${cols.map(() => '?').join(',')})`).join(',')}`, params);
  }
  // Prazo determinado: todas as parcelas passam a mostrar o novo total ("3/24")
  if (total) await query("UPDATE contas_receber SET parcela = numero_parcela::text || '/' || ? WHERE contrato_id = ? AND conta_id = ? AND numero_parcela IS NOT NULL", [String(total), ct.id, ct.conta_id]);
}

const ultimaParcela = ct => one('SELECT MAX(vencimento) venc, MAX(numero_parcela) parcela FROM contas_receber WHERE contrato_id = ? AND numero_parcela IS NOT NULL', [ct.id]);

/*
  Prazo indeterminado: gera as próximas parcelas conforme o tempo passa.
  Roda antes das telas que mostram parcelas (no máximo a cada 10 minutos por conta).
  A troca de qtd_parcelas com o valor anterior na condição impede que dois acessos ao mesmo tempo gerem em dobro.
*/
const ultimaGeracao = new Map();
async function completarIndeterminados(conta, { forcar = false, contratoId = null } = {}) {
  const agora = Date.now();
  if (!forcar && agora - (ultimaGeracao.get(conta) || 0) < 10 * 60 * 1000) return;
  if (!contratoId) ultimaGeracao.set(conta, agora);
  if (ultimaGeracao.size > 5000) ultimaGeracao.clear();
  const cand = await query(`SELECT c.* FROM contratos c WHERE c.status = 'Ativo' AND COALESCE(c.prazo_indeterminado,0) = 1 ${contratoId ? 'AND c.id = ?' : ''}
      AND COALESCE((SELECT MAX(r.vencimento) FROM contas_receber r WHERE r.contrato_id = c.id AND r.numero_parcela IS NOT NULL), '1900-01-01') <= ?`,
  [...(contratoId ? [contratoId] : []), somarDias(today(), DIAS_A_FRENTE)]);
  for (const ct of cand) {
    const ult = await ultimaParcela(ct);
    const proximo = ult.venc ? somarPeriodo(String(ult.venc).slice(0, 10), ct.periodicidade, 1) : (ct.primeiro_vencimento || ct.data_inicio);
    if (!proximo) continue;
    const n = parcelasAteLimite(String(proximo).slice(0, 10), ct.periodicidade, ult.venc ? 0 : 1);
    if (!n) continue;
    const antes = ult.parcela || 0;
    const [ok] = await query('UPDATE contratos SET qtd_parcelas = ? WHERE id = ? AND conta_id = ? AND COALESCE(qtd_parcelas,0) = ? RETURNING id', [antes + n, ct.id, ct.conta_id, antes]);
    if (!ok) continue;
    try { await gerarParcelas(ct, String(proximo).slice(0, 10), n, antes + 1); }
    catch (e) { await query('UPDATE contratos SET qtd_parcelas = ? WHERE id = ? AND conta_id = ?', [antes, ct.id, ct.conta_id]).catch(() => {}); throw e; }
  }
}

/* ---------- Cadastro (formulário e importação usam o CRUD genérico) ---------- */

// Campos de cobrança: definidos na criação. Depois, só por Renovar (ou nas próprias parcelas em Contas a receber).
const TRAVADOS = { pessoa_id: 'Cliente', data_inicio: 'Início', periodicidade: 'Cobrança', valor_mensal: 'Valor por período', qtd_parcelas: 'Quantidade de parcelas', primeiro_vencimento: '1º vencimento', taxa_instalacao: 'Taxa de instalação' };
const igual = (a, b) => (a == null || a === '' ? null : String(a).slice(0, 10)) === (b == null || b === '' ? null : String(b).slice(0, 10)) || (a != null && b != null && Number(a) === Number(b));

async function conferirVeiculos(ids, pessoaId, contratoId) {
  if (ids.length > 200) throw new HttpError(400, 'No máximo 200 veículos por contrato.');
  for (const id of ids) {
    const v = await raw('veiculos', id);
    if (!v) throw new HttpError(400, 'Veículos do contrato: veículo não encontrado.');
    if (v.pessoa_id && pessoaId && v.pessoa_id !== pessoaId) throw new HttpError(400, `O veículo ${v.placa} não é deste cliente.`);
    const outro = await one(`SELECT numero, id FROM contratos WHERE status IN ('Ativo','Suspenso') AND id <> ? AND veiculos LIKE ?`, [contratoId || 0, `%"veiculo_id":${id}}%`]);
    if (outro) throw new HttpError(409, `O veículo ${v.placa} já está no contrato ${outro.numero || '#' + outro.id} em vigor.`);
  }
}

antesSalvar.contratos = async function (d, id) {
  const atual = id ? await raw('contratos', id) : null;
  if (id && !atual) throw new HttpError(404, 'Contrato não encontrado');
  if (atual) {
    for (const [k, rot] of Object.entries(TRAVADOS)) {
      if (!(k in d)) continue;
      if (!igual(d[k], atual[k])) throw new HttpError(409, `${rot} não muda depois de criado o contrato. Para mudar valor ou parcelas, use "Renovar" ou ajuste as parcelas em Contas a receber.`);
      delete d[k];
    }
  }
  if (!atual) {
    d.data_inicio ||= today();
    d.periodicidade ||= 'Mensal';
    if (!(d.valor_mensal > 0)) throw new HttpError(400, 'Informe o valor por período.');
    if (d.taxa_instalacao != null && d.taxa_instalacao < 0) throw new HttpError(400, 'Taxa de instalação inválida.');
    if (d.primeiro_vencimento && d.primeiro_vencimento < d.data_inicio) throw new HttpError(400, 'O 1º vencimento não pode ser antes do início.');
    if (!d.modelo_id) d.modelo_id = (await one('SELECT id FROM modelos_contrato WHERE padrao = 1 ORDER BY id LIMIT 1'))?.id ?? null;
  }
  const v = { ...(atual || {}), ...d };
  if ('modelo_id' in d && atual && !igual(d.modelo_id, atual.modelo_id)) {
    if (atual.assinado_em) throw new HttpError(409, 'Contrato já assinado: remova a assinatura antes de trocar o modelo.');
    d.texto_modelo = null;
  }
  // Prazo
  const indeterminado = !!v.prazo_indeterminado;
  const primeiro = v.primeiro_vencimento || v.data_inicio;
  if (indeterminado) {
    d.data_fim = null;
    if (!atual) d.qtd_parcelas = parcelasAteLimite(primeiro, v.periodicidade, 1);
  } else if (!atual) {
    const qtd = d.qtd_parcelas ?? 12;
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > MAX_PARCELAS) throw new HttpError(400, `Quantidade de parcelas: de 1 a ${MAX_PARCELAS}.`);
    d.qtd_parcelas = qtd;
    d.data_fim ||= somarDias(somarPeriodo(d.data_inicio, d.periodicidade, qtd), -1);
  } else if (!v.data_fim) {
    // Deixou de ser indeterminado sem informar o fim: termina no último período já gerado
    const ult = await ultimaParcela(atual);
    d.data_fim = somarDias(somarPeriodo(String(ult.venc || atual.data_inicio).slice(0, 10), v.periodicidade, 1), -1);
  }
  if (!indeterminado && (d.data_fim ?? v.data_fim) && v.data_inicio && (d.data_fim ?? v.data_fim) < v.data_inicio) throw new HttpError(400, 'O término não pode ser antes do início.');
  // Veículos
  if ('veiculos' in d || 'pessoa_id' in d) {
    const ids = veiculosDe(v);
    await conferirVeiculos(ids, v.pessoa_id, id);
    d.veiculos = JSON.stringify(ids.map(x => ({ veiculo_id: x })));
    if (ids.length) d.qtd_veiculos = ids.length;
  }
};

hooks.contratos = async function (row, isNew) {
  if (!isNew) {
    if (row.prazo_indeterminado && row.status === 'Ativo') await completarIndeterminados(row.conta_id, { forcar: true, contratoId: row.id });
    return;
  }
  if (!row.numero) { row.numero = `C${String(row.id).padStart(5, '0')}`; await update('contratos', row.id, { numero: row.numero }); }
  await gerarParcelas(row, row.primeiro_vencimento || row.data_inicio, row.qtd_parcelas || 0, 1);
  if (row.taxa_instalacao > 0)
    await insert('contas_receber', { descricao: `Taxa de instalação — Contrato ${row.numero}`, pessoa_id: row.pessoa_id, contrato_id: row.id, consultor_id: row.consultor_id,
      valor: row.taxa_instalacao, vencimento: row.data_inicio, status: 'Aberto' });
  avisar(this, { aviso: `Contrato ${row.numero} criado: ${row.qtd_parcelas} parcela(s) em Contas a receber${row.taxa_instalacao > 0 ? ' e a taxa de instalação' : ''}. Confira o documento e colete a assinatura.`, contrato: row.id });
};

antesExcluir.contratos = async function (ct) {
  const pagos = await one("SELECT COUNT(*)::int n FROM contas_receber WHERE contrato_id = ? AND status = 'Pago'", [ct.id]);
  if (pagos.n) throw new HttpError(409, 'O contrato tem pagamentos recebidos. Encerre ou rescinda em vez de excluir.');
  await query('DELETE FROM contas_receber WHERE contrato_id = ? AND conta_id = ?', [ct.id, ct.conta_id]);
  await query('UPDATE comissoes SET contrato_id = NULL WHERE contrato_id = ? AND conta_id = ?', [ct.id, ct.conta_id]);
  await query('DELETE FROM contrato_assinaturas WHERE contrato_id = ? AND conta_id = ?', [ct.id, ct.conta_id]);
  await query('DELETE FROM assinatura_links WHERE contrato_id = ? AND conta_id = ?', [ct.id, ct.conta_id]);
  if (ct.assinatura_arquivo_id) await apagarArquivo(ct.assinatura_arquivo_id, ct.conta_id);
};
antesExcluir.modelos_contrato = async function (m) {
  if (m.padrao) throw new HttpError(409, 'Este é o modelo padrão. Defina outro modelo como padrão antes de excluir este.');
  const n = (await one("SELECT COUNT(*)::int n FROM contratos WHERE modelo_id = ? AND assinado_em IS NULL AND status IN ('Ativo','Suspenso')", [m.id])).n;
  if (n) throw new HttpError(409, `${n} contrato(s) em vigor ainda sem assinatura usam este modelo. Troque o modelo deles antes de excluir.`);
  await query('UPDATE contratos SET modelo_id = NULL WHERE modelo_id = ? AND conta_id = ?', [m.id, m.conta_id]);
  await query('UPDATE pedidos SET modelo_contrato_id = NULL WHERE modelo_contrato_id = ? AND conta_id = ?', [m.id, m.conta_id]);
};

actions.contratos = {
  async suspender(row) {
    if (row.status !== 'Ativo') return 'Só contratos ativos podem ser suspensos.';
    await update('contratos', row.id, { status: 'Suspenso' });
    return 'Contrato suspenso. As parcelas já geradas continuam em Contas a receber.';
  },
  async reativar(row) {
    if (row.status !== 'Suspenso') return 'Só contratos suspensos podem ser reativados.';
    await update('contratos', row.id, { status: 'Ativo' });
    if (row.prazo_indeterminado) await completarIndeterminados(row.conta_id, { forcar: true, contratoId: row.id });
    return 'Contrato reativado.';
  },
};

async function apagarArquivo(id, conta) {
  await query('DELETE FROM arquivos_dados WHERE arquivo_id = ? AND conta_id = ?', [id, conta]);
  await query('DELETE FROM arquivos WHERE id = ? AND conta_id = ?', [id, conta]);
}

/* ---------- Documento ---------- */

async function lerConfig() {
  return await one('SELECT * FROM contrato_config') || {};
}
async function salvarConfig(campos) {
  const conta = contaAtual(), ks = Object.keys(campos);
  await query(`INSERT INTO contrato_config (conta_id, ${ks.join(', ')}) VALUES (?, ${ks.map(() => '?').join(', ')})
    ON CONFLICT (conta_id) DO UPDATE SET ${ks.map(k => `${k} = EXCLUDED.${k}`).join(', ')}`, [conta, ...ks.map(k => campos[k])]);
}
// Dados da sua empresa: o primeiro cadastro em Empresas; sem ele, os dados da conta
async function dadosEmpresa() {
  const e = await one('SELECT * FROM empresas ORDER BY id LIMIT 1');
  const c = await oneSistema('SELECT nome, documento, email, telefone, cidade FROM contas WHERE id = ?', [contaAtual()]) || {};
  return e ? { ...e, email: e.email || c.email, telefone: e.telefone || c.telefone, cidade: c.cidade } : c;
}
async function veiculosDoContrato(ct) {
  const ids = veiculosDe(ct);
  if (ids.length) return query(`SELECT * FROM veiculos WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY placa`, ids);
  return query("SELECT * FROM veiculos WHERE pessoa_id = ? AND COALESCE(status,'Ativo') = 'Ativo' ORDER BY placa LIMIT 200", [ct.pessoa_id]);
}
// Modelo escolhido no contrato (sem escolha = o modelo padrão da conta)
const modeloDoContrato = modeloId => one('SELECT id, nome, conteudo FROM modelos_contrato WHERE id = ? OR padrao = 1 ORDER BY (id = ?) DESC, padrao DESC NULLS LAST LIMIT 1', [modeloId || 0, modeloId || 0]);
async function textoDoModelo(modeloId) { return (await modeloDoContrato(modeloId))?.conteudo || modelo.MODELO_PADRAO; }

async function contratoDaConta(id) {
  const ct = await raw('contratos', id);
  if (!ct) throw new HttpError(404, 'Contrato não encontrado.');
  return ct;
}

// Corpo do contrato com os dados atuais (antes de assinado). textoModelo: prévia da edição do texto deste contrato.
async function corpoAtual(ct, textoModelo) {
  const [cliente, veiculos, empresa, config, servico, prim] = await Promise.all([
    raw('pessoas', ct.pessoa_id), veiculosDoContrato(ct), dadosEmpresa(), lerConfig(), ct.servico_id ? raw('servicos', ct.servico_id) : null,
    one('SELECT MIN(vencimento) v FROM contas_receber WHERE contrato_id = ? AND numero_parcela IS NOT NULL', [ct.id]),
  ]);
  const dados = modelo.montarDados({ contrato: ct, cliente: cliente || {}, veiculos, empresa, config, servico, primeiroVencimento: prim?.v && String(prim.v).slice(0, 10), hoje: today() });
  const texto = textoModelo ?? (ct.texto_modelo || await textoDoModelo(ct.modelo_id));
  return { corpo: modelo.renderizarCorpo(texto, dados), dados, config };
}
const assinaturaEmpresa = cfg => (cfg.assinatura_imagem ? { imagem: cfg.assinatura_imagem, nome: cfg.assinatura_nome || '', em: cfg.assinatura_em || null } : null);

/*
  Documento completo para tela, impressão e celular.
  Depois de assinado mostra sempre a cópia guardada no momento da assinatura.
*/
async function documento(ct, { manual = false, textoModelo } = {}) {
  const atual = await corpoAtual(ct, textoModelo);
  const a = await one('SELECT * FROM contrato_assinaturas WHERE contrato_id = ?', [ct.id]);
  const padrao = assinaturaEmpresa(atual.config);
  const importado = ct.assinatura_tipo === 'importada' && !!ct.assinado_em;
  const extra = { importado, arquivo_id: importado ? ct.assinatura_arquivo_id : null, personalizado: !!ct.texto_modelo };
  if (!a) {
    const html = modelo.montarDocumento(atual.corpo, modelo.blocoAssinaturas({ dados: atual.dados, empresa: padrao, cliente: null, manual: manual || importado }));
    return { html, assinado: importado, assinado_em: importado ? ct.assinado_em : null, assinatura_empresa: !!padrao, ...extra };
  }
  const empresa = a.imagem_empresa ? { imagem: a.imagem_empresa, nome: a.nome_empresa } : padrao;
  const rodape = `<p class="assin-hash">Documento assinado eletronicamente pelo contratante em ${modelo.esc(modelo.dataHora(a.assinado_em))}.
    Código de verificação (SHA-256): ${modelo.esc(a.documento_hash)}</p>`;
  const html = modelo.montarDocumento(a.documento_html,
    modelo.blocoAssinaturas({ dados: atual.dados, empresa, cliente: { imagem: a.imagem_cliente, em: a.assinado_em, ip: a.ip } }), rodape);
  return { html, assinado: true, assinado_em: a.assinado_em, assinatura_empresa: !!empresa, ...extra };
}

// Exemplo para a pré-visualização do modelo
async function documentoExemplo(texto, config) {
  const dados = modelo.montarDados({
    contrato: { id: 123, numero: 'C00123', data_inicio: today(), prazo_indeterminado: 0, data_fim: somarDias(somarPeriodo(today(), 'Mensal', 12), -1), periodicidade: 'Mensal',
      valor_mensal: 89.9, qtd_parcelas: 12, taxa_instalacao: 150, modalidade: 'Comodato', observacoes: '' },
    cliente: { nome: 'MARIA DA SILVA (EXEMPLO)', cpf_cnpj: '000.000.000-00', rg: '0000000', endereco: 'Rua Exemplo', numero: '100', bairro: 'Centro', cidade: 'Sua cidade', uf: 'UF', telefone: '(00) 00000-0000' },
    veiculos: [{ placa: 'ABC1D23', marca: 'Fiat', modelo: 'Strada (exemplo)', ano: 2024, cor: 'Branca', chassi: '9BDXXXXXXXXXXXXXX', renavam: '00000000000' }],
    empresa: await dadosEmpresa(), config, servico: { nome: 'Rastreamento 24h' }, hoje: today(),
  });
  const corpo = modelo.renderizarCorpo(texto, dados);
  return modelo.montarDocumento(corpo, modelo.blocoAssinaturas({ dados, empresa: assinaturaEmpresa(config), cliente: null }));
}

/* ---------- Assinatura ---------- */

const hashToken = t => crypto.createHash('sha256').update(String(t)).digest('hex');

// Aceita só PNG de verdade (confere a assinatura binária do arquivo, não só o prefixo)
function validarImagem(dataUrl) {
  const m = typeof dataUrl === 'string' && dataUrl.length <= MAX_IMAGEM && /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new HttpError(400, 'Assinatura inválida. Desenhe novamente e confirme.');
  const bin = Buffer.from(m[1], 'base64');
  if (bin.length < 100 || bin.readUInt32BE(0) !== 0x89504e47) throw new HttpError(400, 'Assinatura inválida. Desenhe novamente e confirme.');
  return dataUrl;
}

/*
  Endereço do link do celular. Com APP_URL (ou SITE_URL) definido, o link sai sempre pelo domínio oficial,
  mesmo quando o sistema foi aberto pelo endereço de pré-visualização da Vercel (que pode pedir login da Vercel).
*/
function urlBase(req) {
  for (const v of [process.env.APP_URL, process.env.SITE_URL]) {
    const fixa = String(v || '').trim().replace(/\/+$/, '');
    if (/^https?:\/\/[^\s/]+$/.test(fixa)) return fixa;
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return `${proto}://${host}`;
}

async function criarLink(req, { contratoId = null, tipo }) {
  const token = crypto.randomBytes(24).toString('base64url');
  const [l] = await query(`INSERT INTO assinatura_links (conta_id, contrato_id, tipo, token_hash, expira_em, usuario_id)
    VALUES (?, ?, ?, ?, ${NOW} + make_interval(mins => ${MINUTOS_LINK}), ?) RETURNING expira_em`, [contaAtual(), contratoId, tipo, hashToken(token), req.user.id]);
  const url = `${urlBase(req)}/assinar.html#${token}`;
  const qr = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 2, width: 300 });
  // expira_em no horário de Brasília → ISO com fuso, para o relógio da tela
  return { url, qr, expira_em: String(l.expira_em).replace(' ', 'T') + '-03:00', minutos: MINUTOS_LINK };
}

// Situação de um link recebido na página pública (fora do contexto da conta)
async function lerLink(token) {
  if (!token || String(token).length > 100) return { estado: 'invalido' };
  const l = await oneSistema(`SELECT l.*, l.expira_em <= ${NOW} expirado FROM assinatura_links l WHERE l.token_hash = ?`, [hashToken(token)]);
  if (!l) return { estado: 'invalido' };
  if (l.usado_em) return { estado: 'usado' };
  if (l.expirado) return { estado: 'expirado' };
  return { estado: 'valido', link: l };
}
const marcarLinksUsados = (contratoId, tipo) => query(`UPDATE assinatura_links SET usado_em = ${NOW} WHERE conta_id = ? AND tipo = ? AND contrato_id IS NOT DISTINCT FROM ? AND usado_em IS NULL`,
  [contaAtual(), tipo, contratoId]);

/* Grava a assinatura do cliente com a cópia exata do contrato que ele leu */
async function assinarContrato(contratoId, { imagem, ip, navegador }) {
  validarImagem(imagem);
  const ct = await contratoDaConta(contratoId);
  if (ct.assinado_em) throw new HttpError(409, 'Este contrato já foi assinado.');
  if (!EM_VIGOR.includes(ct.status)) throw new HttpError(409, 'Este contrato não está mais em vigor.');
  const { corpo, config } = await corpoAtual(ct);
  const padrao = assinaturaEmpresa(config);
  const hash = crypto.createHash('sha256').update(corpo).digest('hex');
  // A assinatura única por contrato (UNIQUE) impede duas assinaturas ao mesmo tempo
  await query(`INSERT INTO contrato_assinaturas (conta_id, contrato_id, imagem_cliente, imagem_empresa, nome_empresa, documento_html, documento_hash, ip, navegador)
    VALUES (?,?,?,?,?,?,?,?,?)`, [ct.conta_id, ct.id, imagem, padrao?.imagem || null, padrao?.nome || null, corpo, hash, String(ip || '').slice(0, 80), String(navegador || '').slice(0, 300)]);
  await query(`UPDATE contratos SET assinado_em = ${NOW}, assinatura_tipo = 'eletronica' WHERE id = ? AND conta_id = ?`, [ct.id, ct.conta_id]);
  await marcarLinksUsados(ct.id, 'contrato');
  return hash;
}

// PDF ou imagem, conferidos pelo conteúdo
function tipoArquivo(b) {
  if (b.length >= 5 && b.slice(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (b.length >= 12 && b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

function conferirTexto(texto) {
  if (texto.length > MAX_MODELO) throw new HttpError(400, 'O texto está grande demais.');
  const faltam = modelo.faltandoObrigatorias(texto);
  if (faltam.length) throw new HttpError(400, 'Estes campos são obrigatórios e não podem ser removidos: ' + faltam.join(', ') + '.');
}
const nomeModelo = v => {
  const n = String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 100);
  if (!n) throw new HttpError(400, 'Dê um nome ao modelo (ex.: Comodato com fidelidade de 12 meses).');
  return n;
};
// Texto igual ao padrão do sistema fica vazio: acompanha as melhorias do modelo padrão
const textoParaSalvar = v => {
  const t = String(v ?? '').replace(/\r\n?/g, '\n');
  if (!t.trim() || t.trim() === modelo.MODELO_PADRAO.trim()) return null;
  conferirTexto(t);
  return t;
};

/* ---------- Rotas (usuários logados) ---------- */

function makeContratos() {
  const r = express.Router();

  // Prazo indeterminado: completa as parcelas antes das telas que mostram parcelas
  r.use(async (req, res, next) => {
    if (req.method === 'GET' && /^\/(e\/(contratos|contas_receber)|contratos|dashboard|reports|cobranca|pessoas\/\d+\/resumo)(\/|$)/.test(req.path)) {
      try { await completarIndeterminados(contaAtual()); } catch (e) { console.error('[contratos] falha ao gerar parcelas:', e.message); }
    }
    next();
  });

  // Resumo do contrato: dados, totais, parcelas e veículos
  r.get('/contratos/:id/resumo', async (req, res) => {
    const ct = await one(`SELECT c.*, p.nome cliente_nome, p.telefone cliente_telefone, p.cpf_cnpj cliente_cpf, s.nome servico_nome, k.nome consultor_nome,
        COALESCE(m.nome, (SELECT nome FROM modelos_contrato WHERE padrao = 1 ORDER BY id LIMIT 1), 'Padrão do sistema') modelo_nome
      FROM contratos c LEFT JOIN pessoas p ON p.id = c.pessoa_id LEFT JOIN servicos s ON s.id = c.servico_id LEFT JOIN consultores k ON k.id = c.consultor_id
      LEFT JOIN modelos_contrato m ON m.id = c.modelo_id WHERE c.id = ?`, [idDe(req.params.id)]);
    if (!ct) throw new HttpError(404, 'Contrato não encontrado.');
    const parcelas = await query('SELECT r.*, cf.nome categoria_nome FROM contas_receber r LEFT JOIN categorias_financeiras cf ON cf.id = r.categoria_id WHERE r.contrato_id = ? ORDER BY r.vencimento, r.id', [ct.id]);
    const hoje = today(), ab = parcelas.filter(p => p.status === 'Aberto');
    res.json({ ...ct, parcelas, veiculos_lista: await veiculosDoContrato(ct), veiculos_escolhidos: veiculosDe(ct).length > 0,
      total_recebido: r2(parcelas.filter(p => p.status === 'Pago').reduce((s, p) => s + Number(p.valor_pago ?? p.valor), 0)),
      total_aberto: r2(ab.reduce((s, p) => s + Number(p.valor), 0)),
      parcelas_atrasadas: ab.filter(p => String(p.vencimento).slice(0, 10) < hoje).length,
      proximo_vencimento: ab.map(p => String(p.vencimento).slice(0, 10)).sort()[0] || null });
  });

  // Renovação: gera mais parcelas e estende a data final
  r.post('/contratos/:id/renovar', async (req, res) => {
    const ct = await contratoDaConta(idDe(req.params.id)), b = req.body || {};
    const quantidade = parseInt(b.quantidade, 10);
    if (!quantidade || quantidade < 1 || quantidade > MAX_PARCELAS) throw new HttpError(400, 'Informe a quantidade de parcelas.');
    if (ct.status !== 'Ativo') throw new HttpError(400, 'Apenas contratos ativos podem ser renovados.');
    const valor = num(b.valor_mensal);
    if (valor !== null && !(valor > 0)) throw new HttpError(400, 'Valor por período inválido.');
    const ult = await ultimaParcela(ct);
    const primeiro = data(b.primeiro_vencimento) || somarPeriodo(String(ult.venc || ct.data_inicio || today()).slice(0, 10), ct.periodicidade, ult.venc ? 1 : 0);
    const antes = ult.parcela || 0;
    const [ok] = await query('UPDATE contratos SET qtd_parcelas = ? WHERE id = ? AND conta_id = ? AND COALESCE(qtd_parcelas,0) = ? RETURNING id',
      [antes + quantidade, ct.id, ct.conta_id, ct.qtd_parcelas ?? 0]);
    if (!ok) throw new HttpError(409, 'O contrato foi alterado ao mesmo tempo. Recarregue a página e tente de novo.');
    const novo = { ...ct, valor_mensal: valor ?? ct.valor_mensal };
    await gerarParcelas(novo, primeiro, quantidade, antes + 1);
    const fim = ct.prazo_indeterminado ? null : somarDias(somarPeriodo(primeiro, ct.periodicidade, quantidade), -1);
    await update('contratos', ct.id, { data_fim: fim, valor_mensal: novo.valor_mensal });
    await log(req.user, 'Renovação', 'Contratos', ct.id, `${quantidade} parcela(s)`);
    res.json({ ok: true, data_fim: fim });
  });

  // Encerramento (fim normal) ou rescisão
  r.post('/contratos/:id/encerrar', async (req, res) => {
    const ct = await contratoDaConta(idDe(req.params.id)), b = req.body || {};
    if (!EM_VIGOR.includes(ct.status)) throw new HttpError(400, 'Este contrato não está em vigor.');
    const dataEnc = data(b.data_encerramento) || today();
    if (ct.data_inicio && dataEnc < String(ct.data_inicio).slice(0, 10)) throw new HttpError(400, 'O encerramento não pode ser antes do início.');
    const status = b.status === 'Rescindido' ? 'Rescindido' : 'Encerrado';
    const multa = num(b.valor_multa);
    if (multa !== null && multa < 0) throw new HttpError(400, 'Valor da multa inválido.');
    const [ok] = await query(`UPDATE contratos SET status = ?, data_encerramento = ?, motivo_encerramento = ?, updated_at = ${NOW} WHERE id = ? AND conta_id = ? AND status IN ('Ativo','Suspenso') RETURNING id`,
      [status, dataEnc, txt(b.motivo_encerramento), ct.id, ct.conta_id]);
    if (!ok) throw new HttpError(409, 'Este contrato já foi encerrado.');
    let canceladas = 0;
    if (b.cancelar_parcelas_futuras === true || b.cancelar_parcelas_futuras === 1 || b.cancelar_parcelas_futuras === '1') {
      canceladas = (await query(`UPDATE contas_receber SET status = 'Cancelado', observacoes = COALESCE(observacoes || ' | ', '') || 'Cancelada no encerramento do contrato'
        WHERE contrato_id = ? AND conta_id = ? AND status = 'Aberto' AND vencimento > ? AND numero_parcela IS NOT NULL RETURNING id`, [ct.id, ct.conta_id, dataEnc])).length;
    }
    if (multa > 0) await insert('contas_receber', { descricao: `Multa / encerramento — Contrato ${ct.numero}`, pessoa_id: ct.pessoa_id, contrato_id: ct.id, consultor_id: ct.consultor_id, valor: multa, vencimento: dataEnc, status: 'Aberto' });
    await log(req.user, status === 'Rescindido' ? 'Rescisão' : 'Encerramento', 'Contratos', ct.id, ct.numero);
    res.json({ ok: true, canceladas });
  });

  /* ---- Documento e assinatura do contrato ---- */

  // ?modo=manual: versão para baixar e assinar à mão ou pelo gov.br (linhas em branco e testemunhas)
  r.get('/contratos/:id/documento', async (req, res) => {
    const d = await documento(await contratoDaConta(idDe(req.params.id)), { manual: req.query.modo === 'manual' });
    res.json(d);
  });
  // Consulta leve usada pela tela enquanto espera a assinatura no celular
  r.get('/contratos/:id/assinatura', async (req, res) => {
    const ct = await contratoDaConta(idDe(req.params.id));
    res.json({ assinado: !!ct.assinado_em, assinado_em: ct.assinado_em });
  });
  r.post('/contratos/:id/assinatura/link', async (req, res) => {
    const ct = await contratoDaConta(idDe(req.params.id));
    if (ct.assinado_em) throw new HttpError(409, 'Este contrato já foi assinado.');
    if (!EM_VIGOR.includes(ct.status)) throw new HttpError(400, 'Contrato encerrado ou rescindido não pode ser assinado.');
    const link = await criarLink(req, { contratoId: ct.id, tipo: 'contrato' });
    await log(req.user, 'Link de assinatura', 'Contratos', ct.id, ct.numero);
    res.json(link);
  });
  // Contrato assinado fora do sistema (à mão ou pelo gov.br): PDF ou foto do documento assinado
  r.post('/contratos/:id/assinatura/importar', express.raw({ type: () => true, limit: MAX_ARQUIVO }), async (req, res) => {
    const ct = await contratoDaConta(idDe(req.params.id));
    const dados = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!dados.length) throw new HttpError(400, 'Arquivo vazio.');
    const tipo = tipoArquivo(dados);
    if (!tipo) throw new HttpError(400, 'Envie o contrato assinado em PDF ou imagem (JPG, PNG, WEBP).');
    if (ct.assinado_em) throw new HttpError(409, 'Este contrato já está assinado. Remova a assinatura atual antes de importar outra.');
    if (!EM_VIGOR.includes(ct.status)) throw new HttpError(400, 'Contrato encerrado ou rescindido não pode ser assinado.');
    let nome = 'contrato-assinado';
    try { nome = decodeURIComponent(String(req.headers['x-nome-arquivo'] || nome)); } catch { /* mantém o padrão */ }
    nome = nome.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(0, 160) || 'contrato-assinado';
    const arqId = await insert('arquivos', { nome, tipo, tamanho: dados.length, pessoa_id: ct.pessoa_id });
    try {
      await query('INSERT INTO arquivos_dados (arquivo_id, conta_id, dados) VALUES (?,?,?)', [arqId, ct.conta_id, dados]);
      const [ok] = await query(`UPDATE contratos SET assinado_em = ${NOW}, assinatura_tipo = 'importada', assinatura_arquivo_id = ? WHERE id = ? AND conta_id = ? AND assinado_em IS NULL RETURNING id`, [arqId, ct.id, ct.conta_id]);
      if (!ok) throw new HttpError(409, 'Este contrato já está assinado.');
    } catch (e) { await apagarArquivo(arqId, ct.conta_id).catch(() => {}); throw e; }
    await marcarLinksUsados(ct.id, 'contrato');
    await log(req.user, 'Contrato assinado importado', 'Contratos', ct.id, nome);
    res.json({ ok: true });
  });
  // Remove a assinatura do cliente (ex.: assinou a versão errada) para coletar de novo
  r.delete('/contratos/:id/assinatura', async (req, res) => {
    const ct = await contratoDaConta(idDe(req.params.id));
    if (!ct.assinado_em) throw new HttpError(404, 'Este contrato não tem assinatura.');
    await query('DELETE FROM contrato_assinaturas WHERE contrato_id = ? AND conta_id = ?', [ct.id, ct.conta_id]);
    if (ct.assinatura_arquivo_id) await apagarArquivo(ct.assinatura_arquivo_id, ct.conta_id);
    await query('UPDATE contratos SET assinado_em = NULL, assinatura_tipo = NULL, assinatura_arquivo_id = NULL WHERE id = ? AND conta_id = ?', [ct.id, ct.conta_id]);
    await log(req.user, 'Assinatura removida', 'Contratos', ct.id, ct.numero);
    res.json({ ok: true });
  });

  /* ---- Texto deste contrato ---- */
  r.get('/contratos/:id/texto', async (req, res) => {
    const ct = await contratoDaConta(idDe(req.params.id));
    const m = await modeloDoContrato(ct.modelo_id), daEmpresa = m?.conteudo || modelo.MODELO_PADRAO;
    res.json({ modelo: ct.texto_modelo || daEmpresa, personalizado: !!ct.texto_modelo, da_empresa: daEmpresa, modelo_nome: m?.nome || 'Padrão do sistema',
      assinado: !!ct.assinado_em, variaveis: modelo.VARIAVEIS, obrigatorias: modelo.OBRIGATORIAS });
  });
  r.put('/contratos/:id/texto', async (req, res) => {
    const ct = await contratoDaConta(idDe(req.params.id));
    let texto = String(req.body?.modelo ?? '').replace(/\r\n?/g, '\n');
    const daEmpresa = await textoDoModelo(ct.modelo_id);
    // Vazio ou igual ao modelo escolhido = volta a seguir o modelo
    if (!texto.trim() || texto.trim() === daEmpresa.trim()) texto = '';
    else conferirTexto(texto);
    if (ct.assinado_em) throw new HttpError(409, 'Contrato já assinado: remova a assinatura antes de mudar o texto.');
    await query('UPDATE contratos SET texto_modelo = ? WHERE id = ? AND conta_id = ? AND assinado_em IS NULL', [texto || null, ct.id, ct.conta_id]);
    await log(req.user, 'Texto do contrato', 'Contratos', ct.id, texto ? 'texto próprio' : 'modelo da empresa');
    res.json({ ok: true });
  });
  r.post('/contratos/:id/texto/previa', async (req, res) => {
    const texto = String(req.body?.modelo ?? '').slice(0, MAX_MODELO);
    const d = await documento(await contratoDaConta(idDe(req.params.id)), { textoModelo: texto, manual: true });
    res.json({ html: d.html, faltando: modelo.faltandoObrigatorias(texto) });
  });

  /* ---- Modelos de contrato ---- */
  r.get('/contrato-modelos', async (req, res) => {
    // Conta sem nenhum modelo: cria o modelo padrão (com o texto do sistema)
    if (!await one('SELECT 1 x FROM modelos_contrato LIMIT 1'))
      await insert('modelos_contrato', { nome: 'Contrato de rastreamento', meses: 12, ativo: 1, padrao: 1 });
    const modelos = await query(`SELECT m.id, m.nome, m.meses, COALESCE(m.padrao,0) padrao, COALESCE(m.ativo,1) ativo, (m.conteudo IS NULL OR m.conteudo = '') texto_do_sistema, m.updated_at,
        (SELECT COUNT(*)::int FROM contratos c WHERE c.modelo_id = m.id OR (c.modelo_id IS NULL AND m.padrao = 1)) contratos
      FROM modelos_contrato m ORDER BY m.padrao DESC NULLS LAST, m.nome`);
    const cfg = await lerConfig();
    res.json({ modelos, variaveis: modelo.VARIAVEIS, obrigatorias: modelo.OBRIGATORIAS, padrao_sistema: modelo.MODELO_PADRAO,
      config: { clausulas: cfg.clausulas || '', multa_atraso: cfg.multa_atraso ?? 2, juros_dia: cfg.juros_dia ?? 0.033, cidade_foro: cfg.cidade_foro || '' } });
  });
  r.get('/contrato-modelos/:id', async (req, res) => {
    const m = await raw('modelos_contrato', idDe(req.params.id));
    if (!m) throw new HttpError(404, 'Modelo não encontrado.');
    res.json({ ...m, texto: m.conteudo || modelo.MODELO_PADRAO, texto_do_sistema: !m.conteudo });
  });
  r.post('/contrato-modelos', async (req, res) => {
    const nome = nomeModelo(req.body?.nome), texto = textoParaSalvar(req.body?.texto);
    const padrao = await one('SELECT 1 x FROM modelos_contrato WHERE padrao = 1') ? 0 : 1;
    const id = await insert('modelos_contrato', { nome, conteudo: texto, meses: parseInt(req.body?.meses, 10) || 12, ativo: 1, padrao });
    await log(req.user, 'Inclusão', 'Modelos de contrato', id, nome);
    res.status(201).json({ id });
  });
  r.put('/contrato-modelos/:id', async (req, res) => {
    const m = await raw('modelos_contrato', idDe(req.params.id));
    if (!m) throw new HttpError(404, 'Modelo não encontrado.');
    const nome = nomeModelo(req.body?.nome), texto = textoParaSalvar(req.body?.texto);
    await update('modelos_contrato', m.id, { nome, conteudo: texto, meses: parseInt(req.body?.meses, 10) || m.meses });
    await log(req.user, 'Alteração', 'Modelos de contrato', m.id, nome);
    res.json({ ok: true });
  });
  r.post('/contrato-modelos/:id/padrao', async (req, res) => {
    const m = await raw('modelos_contrato', idDe(req.params.id));
    if (!m) throw new HttpError(404, 'Modelo não encontrado.');
    const conta = contaAtual();
    // Contratos sem modelo escolhido seguiam o padrão antigo: ficam presos a ele
    const antigo = await one('SELECT id FROM modelos_contrato WHERE padrao = 1 ORDER BY id LIMIT 1');
    if (antigo) await query('UPDATE contratos SET modelo_id = ? WHERE modelo_id IS NULL AND conta_id = ?', [antigo.id, conta]);
    await query('UPDATE modelos_contrato SET padrao = 0 WHERE padrao = 1 AND conta_id = ?', [conta]);
    await query('UPDATE modelos_contrato SET padrao = 1, ativo = 1 WHERE id = ? AND conta_id = ?', [m.id, conta]);
    res.json({ ok: true });
  });
  // Lê um .docx e devolve o texto já convertido para o formato do modelo (não salva nada)
  r.post('/contrato-modelos/importar', express.raw({ type: () => true, limit: MAX_ARQUIVO }), async (req, res) => {
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buf.length) throw new HttpError(400, 'Arquivo vazio.');
    const c = converter(buf);
    if (c.texto.length > MAX_MODELO) throw new HttpError(400, 'O contrato é grande demais para virar modelo.');
    res.json({ ...c, faltando: modelo.faltandoObrigatorias(c.texto) });
  });
  r.post('/contrato-modelos/previa', async (req, res) => {
    const cfg = await lerConfig();
    if (req.body?.clausulas !== undefined) cfg.clausulas = String(req.body.clausulas).slice(0, MAX_MODELO);
    res.json({ html: await documentoExemplo(String(req.body?.modelo ?? '').slice(0, MAX_MODELO), cfg) });
  });
  r.put('/contrato-config', async (req, res) => {
    const b = req.body || {}, multa = num(b.multa_atraso), juros = num(b.juros_dia);
    if (multa !== null && (multa < 0 || multa > 100)) throw new HttpError(400, 'Multa por atraso: de 0 a 100%.');
    if (juros !== null && (juros < 0 || juros > 10)) throw new HttpError(400, 'Juros ao dia: de 0 a 10%.');
    await salvarConfig({ clausulas: String(b.clausulas ?? '').slice(0, MAX_MODELO) || null, multa_atraso: multa, juros_dia: juros, cidade_foro: txt(b.cidade_foro, 100) });
    res.json({ ok: true });
  });

  /* ---- Assinatura padrão da empresa (entra em todos os contratos) ---- */
  r.get('/contrato-assinatura-empresa', async (req, res) => res.json(assinaturaEmpresa(await lerConfig())));
  r.put('/contrato-assinatura-empresa', async (req, res) => {
    validarImagem(req.body?.imagem);
    await salvarConfig({ assinatura_imagem: req.body.imagem, assinatura_nome: txt(req.body?.nome, 150), assinatura_em: now() });
    await log(req.user, 'Assinatura da empresa', 'Contratos', null, 'salva no sistema');
    res.json({ ok: true });
  });
  r.delete('/contrato-assinatura-empresa', async (req, res) => {
    await salvarConfig({ assinatura_imagem: null, assinatura_nome: null, assinatura_em: null });
    await log(req.user, 'Assinatura da empresa', 'Contratos', null, 'removida');
    res.json({ ok: true });
  });
  // A empresa também pode assinar pelo celular (o nome do responsável vai junto)
  r.post('/contrato-assinatura-empresa/link', async (req, res) => {
    await salvarConfig({ assinatura_nome_pendente: txt(req.body?.nome, 150) });
    res.json(await criarLink(req, { tipo: 'empresa' }));
  });
  return r;
}

/* ---------- Página pública de assinatura (sem login) ----------
   Quem tem o link (válido por poucos minutos e de uso único) vê o contrato e assina com o dedo.
   Nada além do próprio contrato é exposto. */

const JANELA = 10 * 60 * 1000;
const acessos = new Map();
function limitar(req, res, next) {
  const agora = Date.now(), chave = String(req.ip || '');
  const l = (acessos.get(chave) || []).filter(t => agora - t < JANELA);
  l.push(agora);
  acessos.set(chave, l);
  if (acessos.size > 10000) acessos.clear();
  if (l.length > 120) return res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos.' });
  next();
}
async function nomeDaEmpresa(conta) {
  const e = await one('SELECT COALESCE(nome_fantasia, razao_social) n FROM empresas ORDER BY id LIMIT 1');
  return e?.n || (await oneSistema('SELECT nome FROM contas WHERE id = ?', [conta]))?.nome || '';
}

function makeAssinarPublico() {
  const r = express.Router();
  r.use(limitar);
  r.get('/:token', async (req, res) => {
    const s = await lerLink(req.params.token);
    if (s.estado !== 'valido') return res.json({ estado: s.estado });
    const l = s.link;
    await comConta(l.conta_id, async () => {
      const base = { estado: 'valido', tipo: l.tipo, expira_em: String(l.expira_em).replace(' ', 'T') + '-03:00', empresa_nome: await nomeDaEmpresa(l.conta_id) };
      if (l.tipo === 'empresa') return res.json({ ...base, nome: (await lerConfig()).assinatura_nome_pendente || '' });
      const ct = await raw('contratos', l.contrato_id);
      if (!ct || ct.assinado_em) return res.json({ estado: 'usado' });
      if (!EM_VIGOR.includes(ct.status)) return res.json({ estado: 'indisponivel' });
      res.json({ ...base, contrato_numero: ct.numero, html: (await documento(ct)).html });
    });
  });
  r.post('/:token', async (req, res) => {
    const s = await lerLink(req.params.token);
    if (s.estado !== 'valido') throw new HttpError(409, s.estado === 'expirado' ? 'O link expirou. Peça um novo link à empresa.' : 'Este link não está mais disponível.');
    const l = s.link, imagem = validarImagem(req.body?.assinatura);
    // Usuário do link (quem gerou), para o registro de atividades
    const usuario = l.usuario_id ? await oneSistema('SELECT id, nome FROM usuarios WHERE id = ? AND conta_id = ?', [l.usuario_id, l.conta_id]) : null;
    await comConta(l.conta_id, async () => {
      if (l.tipo === 'empresa') {
        const cfg = await lerConfig();
        // Marca o link antes de gravar: dois envios do mesmo link não valem duas vezes
        const [ok] = await query(`UPDATE assinatura_links SET usado_em = ${NOW} WHERE id = ? AND conta_id = ? AND usado_em IS NULL RETURNING id`, [l.id, l.conta_id]);
        if (!ok) throw new HttpError(409, 'Este link não está mais disponível.');
        await salvarConfig({ assinatura_imagem: imagem, assinatura_nome: cfg.assinatura_nome_pendente || null, assinatura_em: now() });
        await marcarLinksUsados(null, 'empresa');
        await log({ nome: `${usuario?.nome || 'Link'} (celular)` }, 'Assinatura da empresa', 'Contratos', null, 'assinada pelo celular');
        return res.json({ ok: true });
      }
      if (!(req.body?.aceite === true || req.body?.aceite === 1)) throw new HttpError(400, 'Confirme que leu e concorda com o contrato.');
      let hash;
      try { hash = await assinarContrato(l.contrato_id, { imagem, ip: req.ip, navegador: req.headers['user-agent'] }); }
      catch (e) { if (e.code === '23505') throw new HttpError(409, 'Este contrato já foi assinado.'); throw e; }
      await log({ nome: 'Cliente (celular)' }, 'Contrato assinado', 'Contratos', l.contrato_id, hash.slice(0, 16));
      // Devolve a cópia assinada para o cliente guardar
      res.json({ ok: true, html: (await documento(await raw('contratos', l.contrato_id))).html });
    });
  });
  return r;
}

module.exports = { makeContratos, makeAssinarPublico, completarIndeterminados, gerarParcelas };
