// Financeiro próprio do gestor do MG-TRACK (custos e receitas da gestão da plataforma).
// Mesma lógica do financeiro do gestor do Gestão Locadora (LeandroLoc): contas a receber e a pagar com parcelamento,
// baixa com juros/multa, desconto e pagamento parcial, estorno, cancelamento, recibo, caixa e bancos com extrato e saldo,
// transferências entre contas, conta Asaas vinculada (saldo e extrato lidos direto do banco), categorias e fornecedores.
// Os dados ficam em tabelas próprias (gf_*), fora das contas das empresas clientes: só o gestor acessa (/api/gestor/financeiro).
//
// Regra para não contar nada em dobro (igual ao LeandroLoc):
// - Conta manual: saldo inicial + baixas de contas a receber/pagar + transferências.
// - Conta vinculada (Asaas): saldo e movimentos vêm do extrato do banco. Baixas feitas nessa conta só marcam o título
//   como pago (o dinheiro já está no extrato) e transferências só contam do lado da conta manual.
const express = require('express');
const { querySistema, oneSistema, today, now } = require('./db');
const { HttpError } = require('./crud');
const asaas = require('./asaas');
const plataforma = require('./plataforma');

/* ───────────── Utilitários ───────────── */

const arred = v => Math.round((Number(v) || 0) * 100) / 100;
const txt = v => { const s = String(v ?? '').trim(); return s || null; };
const bool = v => v === true || v === 1 || v === '1' || v === 'true' || v === 'on';
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const data = v => (DATA.test(String(v || '')) ? String(v) : null);
const int = v => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : null; };
const num = v => {
  if (v === '' || v === null || v === undefined) return null;
  // "1.234,56" (formato brasileiro) ou "1234.56"
  let t = String(v).replace(/\s|R\$/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? arred(n) : null;
};
const idParam = v => { const n = int(v); if (!n) throw new HttpError(400, 'ID inválido.'); return n; };
const iso = d => d.toISOString().slice(0, 10);
const somarDias = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
function somarMeses(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const alvo = new Date(Date.UTC(y, m - 1 + n, 1, 12));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0, 12)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return iso(alvo);
}

// Lê só os campos enviados, convertendo pelo tipo: text | int | num | date | bool
function limpar(body, campos) {
  const d = {};
  for (const [k, tipo] of Object.entries(campos)) {
    if (!(k in (body || {}))) continue;
    const v = body[k];
    if (tipo === 'int') d[k] = int(v);
    else if (tipo === 'num') d[k] = num(v);
    else if (tipo === 'date') d[k] = data(v);
    else if (tipo === 'bool') d[k] = bool(v) ? 1 : 0;
    else d[k] = txt(v)?.slice(0, 2000) ?? null;
  }
  return d;
}
const insertSQL = (tabela, d) => {
  const k = Object.keys(d);
  return [`INSERT INTO ${tabela} (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')}) RETURNING *`, k.map(x => d[x])];
};
const updateSQL = (tabela, id, d, extra = '') => {
  const k = Object.keys(d);
  return [`UPDATE ${tabela} SET ${k.map(x => `${x} = ?`).join(', ')} WHERE id = ? ${extra} RETURNING *`, [...k.map(x => d[x]), id]];
};

/* ───────────── Categorias padrão e configuração ───────────── */

const CATEGORIAS = {
  receita: ['Assinaturas', 'Venda de rastreadores', 'Implantação e serviços', 'Outras receitas'],
  despesa: ['Hospedagem e servidores', 'Banco de dados', 'APIs e integrações', 'Rastreamento', 'Chips e operadoras', 'Softwares e licenças',
    'Marketing', 'Salários e pró-labore', 'Prestadores de serviço', 'Contabilidade', 'Impostos', 'Tarifas bancárias', 'Outras despesas'],
};
const FORMAS = ['PIX', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito', 'Boleto', 'Transferência', 'Cheque', 'Outro'];

// Na primeira vez que o financeiro é aberto: categorias voltadas à gestão do sistema e um "Caixa"
let pronto = null;
function preparar() {
  if (!pronto) {
    pronto = (async () => {
      const novo = await oneSistema("INSERT INTO plataforma (chave, valor) VALUES ('fin_preparado', '1') ON CONFLICT (chave) DO NOTHING RETURNING chave");
      if (!novo) return;
      const linhas = Object.entries(CATEGORIAS).flatMap(([tipo, nomes]) => nomes.map(n => [n, tipo]));
      await querySistema(`INSERT INTO gf_categorias (nome, tipo) VALUES ${linhas.map(() => '(?, ?)').join(', ')} ON CONFLICT DO NOTHING`, linhas.flat());
      await querySistema("INSERT INTO gf_contas_bancarias (nome, tipo, saldo_inicial) VALUES ('Caixa', 'caixa', 0)");
    })().catch(e => { pronto = null; throw e; });
  }
  return pronto;
}

async function lerConfigFin() {
  const p = await plataforma.ler();
  const dono = await oneSistema('SELECT nome, documento, telefone, cidade FROM contas WHERE interna = 1 ORDER BY id LIMIT 1');
  return {
    multa_atraso_pct: Number(p.fin_multa_atraso_pct ?? 2),
    juros_dia_pct: Number(p.fin_juros_dia_pct ?? 0.033),
    empresa_nome: p.fin_empresa_nome || dono?.nome || 'MG-TRACK',
    empresa_documento: p.fin_empresa_documento ?? dono?.documento ?? '',
    empresa_telefone: p.fin_empresa_telefone ?? dono?.telefone ?? '',
    empresa_cidade: p.fin_empresa_cidade ?? dono?.cidade ?? '',
  };
}

/* ───────────── Saldos e extrato ───────────── */

const VINCULADAS = 'SELECT id FROM gf_contas_bancarias WHERE integracao IS NOT NULL';
const foraVinculada = col => `(${col} IS NULL OR ${col} NOT IN (${VINCULADAS}))`;

// Saldo atual de cada conta (alias t = gf_contas_bancarias)
const SALDO_CONTA = `CASE WHEN t.integracao IS NOT NULL THEN
    t.saldo_inicial + COALESCE((SELECT SUM(valor) FROM gf_movimentos_bancarios WHERE conta_bancaria_id = t.id), 0)
  ELSE t.saldo_inicial
    + COALESCE((SELECT SUM(valor_pago) FROM gf_receber WHERE status = 'pago' AND conta_bancaria_id = t.id), 0)
    - COALESCE((SELECT SUM(valor_pago) FROM gf_pagar   WHERE status = 'pago' AND conta_bancaria_id = t.id), 0)
    + COALESCE((SELECT SUM(valor) FROM gf_transferencias WHERE conta_destino_id = t.id), 0)
    - COALESCE((SELECT SUM(valor) FROM gf_transferencias WHERE conta_origem_id  = t.id), 0)
  END`;

/* Extrato unificado. 'interna' = transferência entre duas contas manuais (no extrato de todas as contas ela se anula). */
const SQL_MOVIMENTOS = `
  SELECT r.data_pagamento AS data, r.descricao, e.nome AS pessoa, cat.nome AS categoria, cb.nome AS conta,
    r.conta_bancaria_id AS conta_id, r.valor_pago AS valor, 'entrada' AS tipo, 'receber' AS origem, r.id, 0 AS ignorado, FALSE AS interna
  FROM gf_receber r LEFT JOIN contas e ON e.id = r.empresa_id LEFT JOIN gf_categorias cat ON cat.id = r.categoria_id
  LEFT JOIN gf_contas_bancarias cb ON cb.id = r.conta_bancaria_id
  WHERE r.status = 'pago' AND ${foraVinculada('r.conta_bancaria_id')}
  UNION ALL
  SELECT p.data_pagamento, p.descricao, f.nome, cat.nome, cb.nome, p.conta_bancaria_id, -p.valor_pago, 'saida', 'pagar', p.id, 0, FALSE
  FROM gf_pagar p LEFT JOIN gf_fornecedores f ON f.id = p.fornecedor_id LEFT JOIN gf_categorias cat ON cat.id = p.categoria_id
  LEFT JOIN gf_contas_bancarias cb ON cb.id = p.conta_bancaria_id
  WHERE p.status = 'pago' AND ${foraVinculada('p.conta_bancaria_id')}
  UNION ALL
  SELECT t.data, COALESCE(t.descricao, 'Transferência') || ' (para ' || d.nome || ')', NULL, 'Transferência', o.nome,
    t.conta_origem_id, -t.valor, 'saida', 'transferencia', t.id, 0, (d.integracao IS NULL)
  FROM gf_transferencias t JOIN gf_contas_bancarias o ON o.id = t.conta_origem_id JOIN gf_contas_bancarias d ON d.id = t.conta_destino_id
  WHERE o.integracao IS NULL
  UNION ALL
  SELECT t.data, COALESCE(t.descricao, 'Transferência') || ' (de ' || o.nome || ')', NULL, 'Transferência', d.nome,
    t.conta_destino_id, t.valor, 'entrada', 'transferencia', t.id, 0, (o.integracao IS NULL)
  FROM gf_transferencias t JOIN gf_contas_bancarias o ON o.id = t.conta_origem_id JOIN gf_contas_bancarias d ON d.id = t.conta_destino_id
  WHERE d.integracao IS NULL
  UNION ALL
  SELECT m.data, m.descricao, NULL, m.tipo, cb.nome, m.conta_bancaria_id, m.valor,
    CASE WHEN m.valor >= 0 THEN 'entrada' ELSE 'saida' END, 'banco', m.id, m.ignorar_resultado, FALSE
  FROM gf_movimentos_bancarios m JOIN gf_contas_bancarias cb ON cb.id = m.conta_bancaria_id`;

/* ───────────── Conta Asaas vinculada (só leitura: saldo e extrato) ───────────── */

const INTERVALO_MIN = 5;
const PAGINAS_POR_VEZ = 6;
const TIPOS_ASAAS = {
  PAYMENT_RECEIVED: 'Cobrança recebida', PAYMENT_FEE: 'Taxa de cobrança', PAYMENT_REVERSAL: 'Estorno de cobrança',
  PAYMENT_FEE_REVERSAL: 'Estorno de taxa', TRANSFER: 'Transferência / Pix enviado', TRANSFER_FEE: 'Taxa de transferência',
  TRANSFER_REVERSAL: 'Transferência devolvida', PIX_TRANSACTION_CREDIT: 'Pix recebido', PIX_TRANSACTION_DEBIT: 'Pix enviado',
  PIX_TRANSACTION_CREDIT_FEE: 'Taxa de Pix', PIX_TRANSACTION_CREDIT_REFUND: 'Devolução de Pix', BILL_PAYMENT: 'Pagamento de conta',
  BILL_PAYMENT_FEE: 'Taxa de pagamento de conta', BILL_PAYMENT_CANCELLED: 'Pagamento de conta cancelado',
  INTERNAL_TRANSFER_CREDIT: 'Transferência recebida (Asaas)', INTERNAL_TRANSFER_DEBIT: 'Transferência enviada (Asaas)',
  CREDIT: 'Crédito', DEBIT: 'Débito', CHARGEBACK: 'Contestação (chargeback)', MOBILE_PHONE_RECHARGE: 'Recarga de celular',
  RECEIVABLE_ANTICIPATION_GROSS_CREDIT: 'Antecipação', RECEIVABLE_ANTICIPATION_FEE: 'Taxa de antecipação',
  PAYMENT_MESSAGING_NOTIFICATION_FEE: 'Taxa de notificação', PAYMENT_SMS_NOTIFICATION_FEE: 'Taxa de SMS',
  INVOICE_FEE: 'Taxa de nota fiscal', CARD_SALE_RECEIVED: 'Venda no cartão',
};
const nomeTipo = t => TIPOS_ASAAS[t] || (t ? String(t).replace(/_/g, ' ').toLowerCase() : 'Movimento');
const ambienteDaChave = chave => (/^\$aact_prod_/.test(chave) ? 'producao' : /^\$aact_hmlg_/.test(chave) ? 'sandbox' : null);

// Mesma chamada do Asaas usada nos pagamentos, com mensagens próprias desta tela
async function chamarConta(cfg, caminho) {
  try { return await asaas.chamar(cfg, 'GET', caminho); } catch (e) {
    if (/Chave de API|outro ambiente/.test(e.message)) throw new HttpError(400, 'A chave do Asaas desta conta foi recusada. Vincule a conta de novo em Caixa e bancos.');
    throw e;
  }
}

async function testarChave(chave) {
  chave = String(chave || '').trim();
  const ambiente = ambienteDaChave(chave);
  if (!ambiente) throw new HttpError(400, 'Chave inválida. A chave de API do Asaas começa com $aact_prod_ (ou $aact_hmlg_ no sandbox).');
  const cfg = { chave, ambiente };
  const saldo = await chamarConta(cfg, '/finance/balance');
  let titular = null;
  try { titular = (await asaas.chamar(cfg, 'GET', '/myAccount/commercialInfo'))?.name || null; } catch { titular = null; }
  return { chave, ambiente, saldo: Number(saldo?.balance) || 0, titular };
}

async function vincular(contaId, chave) {
  const t = await testarChave(chave);
  // A mesma conta Asaas não pode estar vinculada duas vezes (o saldo seria somado em dobro)
  const outras = await querySistema("SELECT id, integracao_chave FROM gf_contas_bancarias WHERE integracao = 'asaas' AND id <> ?", [contaId]);
  if (outras.some(o => asaas.decifrar(o.integracao_chave) === t.chave)) throw new HttpError(400, 'Esta conta Asaas já está vinculada em outra conta do financeiro.');
  const desde = somarMeses(today().slice(0, 8) + '01', -11);
  await querySistema(`UPDATE gf_contas_bancarias SET integracao = 'asaas', integracao_ambiente = ?, integracao_chave = ?, integracao_titular = ?,
      banco = COALESCE(banco, 'Asaas'), tipo = 'digital', saldo_real = ?, saldo_real_em = ?::timestamp, saldo_inicial = ?,
      sinc_em = NULL, sinc_desde = ?, sinc_ate = NULL, sinc_erro = NULL WHERE id = ?`,
  [t.ambiente, asaas.cifrar(t.chave), t.titular, t.saldo, now(), t.saldo, desde, contaId]);
  await querySistema('DELETE FROM gf_movimentos_bancarios WHERE conta_bancaria_id = ?', [contaId]);
  return t;
}

async function desvincular(contaId) {
  // A conta volta a ser manual com o mesmo saldo de hoje (o saldo inicial é ajustado para bater)
  await querySistema('DELETE FROM gf_movimentos_bancarios WHERE conta_bancaria_id = ?', [contaId]);
  await querySistema(`UPDATE gf_contas_bancarias SET integracao = NULL, integracao_ambiente = NULL, integracao_chave = NULL, integracao_titular = NULL,
      saldo_inicial = COALESCE(saldo_real, saldo_inicial)
        - COALESCE((SELECT SUM(valor_pago) FROM gf_receber WHERE status = 'pago' AND conta_bancaria_id = gf_contas_bancarias.id), 0)
        + COALESCE((SELECT SUM(valor_pago) FROM gf_pagar   WHERE status = 'pago' AND conta_bancaria_id = gf_contas_bancarias.id), 0)
        - COALESCE((SELECT SUM(valor) FROM gf_transferencias WHERE conta_destino_id = gf_contas_bancarias.id), 0)
        + COALESCE((SELECT SUM(valor) FROM gf_transferencias WHERE conta_origem_id  = gf_contas_bancarias.id), 0),
      saldo_real = NULL, saldo_real_em = NULL, sinc_em = NULL, sinc_desde = NULL, sinc_ate = NULL, sinc_erro = NULL
    WHERE id = ?`, [contaId]);
}

// Sincroniza uma conta. Sem "forcar", respeita o intervalo mínimo (e só um pedido por vez sincroniza).
async function sincronizarConta(contaId, { forcar = false } = {}) {
  const agora = now();
  const conta = await oneSistema(`UPDATE gf_contas_bancarias SET sinc_em = ?::timestamp
    WHERE id = ? AND integracao = 'asaas' AND ativo = 1 AND (sinc_em IS NULL OR sinc_em < ?::timestamp - make_interval(secs => ?::int))
    RETURNING *`, [agora, contaId, agora, forcar ? 10 : INTERVALO_MIN * 60]);
  if (!conta) return false;
  const chave = asaas.decifrar(conta.integracao_chave);
  if (!chave) {
    await querySistema('UPDATE gf_contas_bancarias SET sinc_erro = ? WHERE id = ?', ['A chave salva não pôde ser lida. Vincule a conta de novo.', contaId]);
    return false;
  }
  const cfg = { chave, ambiente: conta.integracao_ambiente };
  try {
    const saldo = Number((await chamarConta(cfg, '/finance/balance'))?.balance);
    if (!Number.isFinite(saldo)) throw new HttpError(502, 'O Asaas não informou o saldo.');
    // Extrato: retoma 3 dias antes do último ponto (lançamentos podem chegar com data retroativa)
    const fim = today();
    let inicio = conta.sinc_ate ? somarDias(String(conta.sinc_ate).slice(0, 10), -3) : String(conta.sinc_desde || somarDias(fim, -30)).slice(0, 10);
    if (inicio > fim) inicio = fim;
    let offset = 0, maisDados = true, ultimaData = null;
    for (let pag = 0; pag < PAGINAS_POR_VEZ && maisDados; pag++) {
      const q = new URLSearchParams({ startDate: inicio, finishDate: fim, offset: String(offset), limit: '100', order: 'asc' });
      const lista = await chamarConta(cfg, '/financialTransactions?' + q);
      const itens = Array.isArray(lista?.data) ? lista.data : [];
      const porId = new Map();
      for (const m of itens) {
        const valor = Number(m.value);
        if (!m.id || !/^\d{4}-\d{2}-\d{2}/.test(String(m.date || '')) || !Number.isFinite(valor)) continue;
        porId.set(String(m.id).slice(0, 60), {
          externo_id: String(m.id).slice(0, 60), data: String(m.date).slice(0, 10), valor,
          saldo: m.balance !== null && Number.isFinite(Number(m.balance)) ? Number(m.balance) : null,
          tipo: String(m.type || '').slice(0, 80), descricao: String(m.description || nomeTipo(m.type)).slice(0, 300),
          pagamento_id: m.paymentId ? String(m.paymentId).slice(0, 60) : null,
        });
        ultimaData = String(m.date).slice(0, 10);
      }
      if (porId.size) {
        // A página inteira num único comando (rápido mesmo com banco remoto)
        await querySistema(`INSERT INTO gf_movimentos_bancarios (conta_bancaria_id, externo_id, data, valor, saldo, tipo, descricao, pagamento_id)
          SELECT ?, x.externo_id, x.data, x.valor, x.saldo, x.tipo, x.descricao, x.pagamento_id
          FROM jsonb_to_recordset(?::jsonb) AS x(externo_id TEXT, data DATE, valor NUMERIC, saldo NUMERIC, tipo TEXT, descricao TEXT, pagamento_id TEXT)
          ON CONFLICT (conta_bancaria_id, externo_id) DO UPDATE SET data = EXCLUDED.data, valor = EXCLUDED.valor,
            saldo = EXCLUDED.saldo, tipo = EXCLUDED.tipo, descricao = EXCLUDED.descricao`, [contaId, JSON.stringify([...porId.values()])]);
      }
      maisDados = !!lista?.hasMore && itens.length > 0;
      offset += itens.length;
    }
    // Se ainda há páginas, a próxima sincronização continua da última data importada
    const ate = maisDados ? (ultimaData || inicio) : fim;
    await querySistema(`UPDATE gf_contas_bancarias SET saldo_real = ?, saldo_real_em = ?::timestamp, sinc_ate = ?, sinc_erro = NULL,
        saldo_inicial = ? - COALESCE((SELECT SUM(valor) FROM gf_movimentos_bancarios WHERE conta_bancaria_id = ?), 0),
        sinc_em = CASE WHEN ? THEN NULL ELSE sinc_em END
      WHERE id = ?`, [saldo, now(), ate, saldo, contaId, maisDados, contaId]);
    return true;
  } catch (e) {
    await querySistema('UPDATE gf_contas_bancarias SET sinc_erro = ? WHERE id = ?', [String(e.message || 'Erro ao sincronizar').slice(0, 300), contaId]);
    if (forcar) throw e;
    return false;
  }
}

// Sincroniza (se já passou o intervalo) todas as contas vinculadas. Nunca derruba a página.
async function sincronizarTodas() {
  try {
    const contas = await querySistema(`SELECT id FROM gf_contas_bancarias WHERE integracao = 'asaas' AND ativo = 1
      AND (sinc_em IS NULL OR sinc_em < ?::timestamp - interval '${INTERVALO_MIN} minutes')`, [now()]);
    await Promise.all(contas.map(c => sincronizarConta(c.id).catch(() => false)));
  } catch (e) { console.warn('[financeiro-gestor] sincronização falhou:', e.message); }
}

/* ───────────── Vínculos (ids enviados precisam existir) ───────────── */

async function checarVinculos(d, tipoCategoria) {
  const checar = async (id, sql, msg) => { if (id && !await oneSistema(sql, [id])) throw new HttpError(400, msg); };
  await checar(d.categoria_id, `SELECT 1 x FROM gf_categorias WHERE id = ?${tipoCategoria ? ` AND tipo = '${tipoCategoria}'` : ''}`, 'Categoria inválida.');
  await checar(d.conta_bancaria_id, 'SELECT 1 x FROM gf_contas_bancarias WHERE id = ?', 'Conta/caixa inválida.');
  await checar(d.conta_origem_id, 'SELECT 1 x FROM gf_contas_bancarias WHERE id = ?', 'Conta de origem inválida.');
  await checar(d.conta_destino_id, 'SELECT 1 x FROM gf_contas_bancarias WHERE id = ?', 'Conta de destino inválida.');
  await checar(d.fornecedor_id, 'SELECT 1 x FROM gf_fornecedores WHERE id = ?', 'Fornecedor inválido.');
  await checar(d.empresa_id, 'SELECT 1 x FROM contas WHERE id = ? AND interna = 0', 'Empresa cliente inválida.');
}

/* ───────────── Rotas ───────────── */

function makeFinanceiroGestor() {
  const r = express.Router();
  r.use(async (req, res, next) => { await preparar(); next(); });

  // Listas para os formulários e filtros
  r.get('/opcoes', async (req, res) => {
    const [categorias, fornecedores, empresas, contas, config] = await Promise.all([
      querySistema('SELECT id, nome, tipo FROM gf_categorias ORDER BY tipo, nome'),
      querySistema('SELECT id, nome FROM gf_fornecedores WHERE ativo = 1 ORDER BY nome'),
      querySistema('SELECT id, nome FROM contas WHERE interna = 0 ORDER BY nome'),
      querySistema('SELECT id, nome FROM gf_contas_bancarias WHERE ativo = 1 ORDER BY nome'),
      lerConfigFin(),
    ]);
    res.json({ categorias, fornecedores, empresas, contas, config, formas: FORMAS });
  });

  /* ---------- Configuração (multa/juros e dados do recibo) ---------- */

  r.get('/config', async (req, res) => res.json(await lerConfigFin()));
  r.put('/config', async (req, res) => {
    const b = req.body || {}, v = {};
    for (const k of ['multa_atraso_pct', 'juros_dia_pct']) if (k in b) {
      // Percentual com até 4 casas (juros ao dia costuma ser 0,033)
      const n = Number(String(b[k] ?? '').trim().replace(',', '.'));
      if (String(b[k] ?? '').trim() === '' || !Number.isFinite(n) || n < 0 || n > 100) throw new HttpError(400, 'Percentual inválido.');
      v['fin_' + k] = String(Math.round(n * 10000) / 10000);
    }
    for (const k of ['empresa_nome', 'empresa_documento', 'empresa_telefone', 'empresa_cidade']) if (k in b) v['fin_' + k] = String(b[k] ?? '').trim().slice(0, 150);
    await plataforma.salvar(v);
    res.json(await lerConfigFin());
  });

  /* ---------- Categorias ---------- */

  r.get('/categorias', async (req, res) => res.json(await querySistema(`SELECT c.*,
      (SELECT COUNT(*) FROM gf_receber WHERE categoria_id = c.id)::int + (SELECT COUNT(*) FROM gf_pagar WHERE categoria_id = c.id)::int AS lancamentos
    FROM gf_categorias c ORDER BY c.tipo, c.nome`)));
  const validarCategoria = d => {
    if ('nome' in d && !d.nome) throw new HttpError(400, 'Informe o nome.');
    if ('tipo' in d && !['receita', 'despesa'].includes(d.tipo)) throw new HttpError(400, 'Tipo deve ser receita ou despesa.');
  };
  r.post('/categorias', async (req, res) => {
    const d = limpar(req.body, { nome: 'text', tipo: 'text' });
    if (!d.nome || !d.tipo) throw new HttpError(400, 'Informe o nome e o tipo.');
    validarCategoria(d);
    res.status(201).json(await oneSistema(...insertSQL('gf_categorias', d)));
  });
  r.put('/categorias/:id', async (req, res) => {
    const d = limpar(req.body, { nome: 'text', tipo: 'text' });
    validarCategoria(d);
    if (!Object.keys(d).length) throw new HttpError(400, 'Nenhum dado enviado.');
    const c = await oneSistema(...updateSQL('gf_categorias', idParam(req.params.id), d));
    if (!c) throw new HttpError(404, 'Categoria não encontrada.');
    res.json(c);
  });
  r.delete('/categorias/:id', async (req, res) => {
    const id = idParam(req.params.id);
    // Lançamentos da categoria ficam sem categoria (como o ON DELETE SET NULL do LeandroLoc)
    const x = await oneSistema(`WITH a AS (UPDATE gf_receber SET categoria_id = NULL WHERE categoria_id = ?), b AS (UPDATE gf_pagar SET categoria_id = NULL WHERE categoria_id = ?)
      DELETE FROM gf_categorias WHERE id = ? RETURNING id`, [id, id, id]);
    if (!x) throw new HttpError(404, 'Categoria não encontrada.');
    res.json({ ok: true });
  });

  /* ---------- Fornecedores ---------- */

  const CAMPOS_FORN = { nome: 'text', documento: 'text', tipo: 'text', telefone: 'text', email: 'text', endereco: 'text', cidade: 'text', observacoes: 'text', ativo: 'bool' };
  r.get('/fornecedores', async (req, res) => {
    const b = txt(req.query.busca);
    res.json(await querySistema(`SELECT f.*, (SELECT COUNT(*) FROM gf_pagar WHERE fornecedor_id = f.id)::int AS lancamentos FROM gf_fornecedores f
      ${b ? 'WHERE f.nome ILIKE ? OR f.documento ILIKE ? OR f.tipo ILIKE ?' : ''} ORDER BY f.nome`, b ? Array(3).fill(`%${b}%`) : []));
  });
  r.post('/fornecedores', async (req, res) => {
    const d = limpar(req.body, CAMPOS_FORN);
    if (!d.nome) throw new HttpError(400, 'Informe o nome.');
    if (!('ativo' in d)) d.ativo = 1;
    res.status(201).json(await oneSistema(...insertSQL('gf_fornecedores', d)));
  });
  r.put('/fornecedores/:id', async (req, res) => {
    const d = limpar(req.body, CAMPOS_FORN);
    if ('nome' in d && !d.nome) throw new HttpError(400, 'Informe o nome.');
    if (!Object.keys(d).length) throw new HttpError(400, 'Nenhum dado enviado.');
    const f = await oneSistema(...updateSQL('gf_fornecedores', idParam(req.params.id), d));
    if (!f) throw new HttpError(404, 'Fornecedor não encontrado.');
    res.json(f);
  });
  r.delete('/fornecedores/:id', async (req, res) => {
    const id = idParam(req.params.id);
    const x = await oneSistema(`WITH a AS (UPDATE gf_pagar SET fornecedor_id = NULL WHERE fornecedor_id = ?)
      DELETE FROM gf_fornecedores WHERE id = ? RETURNING id`, [id, id]);
    if (!x) throw new HttpError(404, 'Fornecedor não encontrado.');
    res.json({ ok: true });
  });

  /* ---------- Contas bancárias / caixa ---------- */

  const semChave = c => { if (c) delete c.integracao_chave; return c; };
  const CAMPOS_CONTA = { nome: 'text', tipo: 'text', banco: 'text', agencia: 'text', conta: 'text', saldo_inicial: 'num', ativo: 'bool' };
  const TIPOS_CONTA = ['caixa', 'banco', 'digital', 'cartao'];

  // Contas vinculadas ao Asaas atualizam saldo/extrato ao abrir a lista
  r.get('/contas-bancarias', async (req, res) => {
    await sincronizarTodas();
    res.json((await querySistema(`SELECT t.*, (t.integracao IS NOT NULL) AS vinculada, ${SALDO_CONTA} AS saldo_atual
      FROM gf_contas_bancarias t ORDER BY t.nome`)).map(c => ({ ...semChave(c), saldo_atual: arred(c.saldo_atual) })));
  });
  r.post('/contas-bancarias', async (req, res) => {
    const d = limpar(req.body, CAMPOS_CONTA);
    if (!d.nome) throw new HttpError(400, 'Informe o nome.');
    if (d.tipo && !TIPOS_CONTA.includes(d.tipo)) throw new HttpError(400, 'Tipo de conta inválido.');
    d.saldo_inicial ??= 0;
    if (!('ativo' in d)) d.ativo = 1;
    res.status(201).json(semChave(await oneSistema(...insertSQL('gf_contas_bancarias', d))));
  });
  r.put('/contas-bancarias/:id', async (req, res) => {
    const id = idParam(req.params.id);
    const atual = await oneSistema('SELECT integracao FROM gf_contas_bancarias WHERE id = ?', [id]);
    if (!atual) throw new HttpError(404, 'Conta não encontrada.');
    const d = limpar(req.body, CAMPOS_CONTA);
    if ('nome' in d && !d.nome) throw new HttpError(400, 'Informe o nome.');
    if (d.tipo && !TIPOS_CONTA.includes(d.tipo)) throw new HttpError(400, 'Tipo de conta inválido.');
    if ('saldo_inicial' in d && d.saldo_inicial === null) d.saldo_inicial = 0;
    // Na conta vinculada o saldo vem do banco: saldo inicial e tipo não são editáveis
    if (atual.integracao) { delete d.saldo_inicial; delete d.tipo; }
    if (!Object.keys(d).length) throw new HttpError(400, 'Nenhum dado enviado.');
    res.json(semChave(await oneSistema(...updateSQL('gf_contas_bancarias', id, d))));
  });
  r.delete('/contas-bancarias/:id', async (req, res) => {
    const id = idParam(req.params.id);
    const c = await oneSistema('SELECT integracao FROM gf_contas_bancarias WHERE id = ?', [id]);
    if (!c) throw new HttpError(404, 'Conta não encontrada.');
    if (c.integracao) throw new HttpError(400, 'Desvincule a conta do Asaas antes de excluir.');
    if (await oneSistema('SELECT 1 x FROM gf_transferencias WHERE conta_origem_id = ? OR conta_destino_id = ? LIMIT 1', [id, id]))
      throw new HttpError(400, 'Esta conta tem transferências. Exclua as transferências antes ou apenas desative a conta.');
    await querySistema(`WITH a AS (UPDATE gf_receber SET conta_bancaria_id = NULL WHERE conta_bancaria_id = ?),
      b AS (UPDATE gf_pagar SET conta_bancaria_id = NULL WHERE conta_bancaria_id = ?) DELETE FROM gf_contas_bancarias WHERE id = ?`, [id, id, id]);
    res.json({ ok: true });
  });

  // Vincula uma conta existente (conta_id) ou cria uma nova com o nome informado.
  // usar_chave_pagamentos: reaproveita a chave já salva em Pagamentos (a mesma conta Asaas que recebe as assinaturas).
  r.post('/contas-bancarias/asaas', async (req, res) => {
    let chave = String(req.body?.chave || '').trim();
    if (!chave && bool(req.body?.usar_chave_pagamentos)) chave = (await asaas.lerConfig()).chave || '';
    if (!chave) throw new HttpError(400, 'Cole a chave de API do Asaas.');
    let contaId = int(req.body?.conta_id);
    if (contaId) {
      if (!await oneSistema('SELECT 1 x FROM gf_contas_bancarias WHERE id = ?', [contaId])) throw new HttpError(400, 'Conta inválida.');
    } else {
      await testarChave(chave); // confere antes de criar a conta
      contaId = (await oneSistema("INSERT INTO gf_contas_bancarias (nome, tipo, banco, saldo_inicial) VALUES (?, 'digital', 'Asaas', 0) RETURNING id",
        [txt(req.body?.nome) || 'Asaas'])).id;
    }
    const t = await vincular(contaId, chave);
    await asaas.auditar('financeiro_asaas_vinculado', null, { conta: contaId, ambiente: t.ambiente, titular: t.titular }, req);
    await sincronizarConta(contaId, { forcar: true }).catch(() => false);
    res.json({ conta_id: contaId, ambiente: t.ambiente, titular: t.titular, saldo: t.saldo });
  });
  r.delete('/contas-bancarias/:id/asaas', async (req, res) => {
    const id = idParam(req.params.id);
    if (!await oneSistema("SELECT 1 x FROM gf_contas_bancarias WHERE id = ? AND integracao = 'asaas'", [id])) throw new HttpError(400, 'Esta conta não está vinculada ao Asaas.');
    await desvincular(id);
    await asaas.auditar('financeiro_asaas_desvinculado', null, { conta: id }, req);
    res.json({ ok: true });
  });
  r.post('/contas-bancarias/:id/sincronizar', async (req, res) => {
    const id = idParam(req.params.id);
    if (!await oneSistema("SELECT 1 x FROM gf_contas_bancarias WHERE id = ? AND integracao = 'asaas'", [id])) throw new HttpError(400, 'Esta conta não está vinculada ao Asaas.');
    if (!await sincronizarConta(id, { forcar: true })) throw new HttpError(429, 'A conta acabou de ser atualizada. Aguarde alguns segundos e tente de novo.');
    res.json({ ok: true });
  });

  // "Transferência entre minhas contas": continua no saldo, mas sai das receitas/despesas
  r.post('/movimentos-bancarios/:id/resultado', async (req, res) => {
    const m = await oneSistema('UPDATE gf_movimentos_bancarios SET ignorar_resultado = ? WHERE id = ? RETURNING id, ignorar_resultado',
      [bool(req.body?.ignorar) ? 1 : 0, idParam(req.params.id)]);
    if (!m) throw new HttpError(404, 'Movimento não encontrado.');
    res.json(m);
  });

  /* ---------- Transferências entre contas ---------- */

  r.get('/transferencias', async (req, res) => res.json(await querySistema(`SELECT t.*, o.nome AS origem_nome, d.nome AS destino_nome
    FROM gf_transferencias t JOIN gf_contas_bancarias o ON o.id = t.conta_origem_id JOIN gf_contas_bancarias d ON d.id = t.conta_destino_id
    ORDER BY t.data DESC, t.id DESC LIMIT 500`)));
  r.post('/transferencias', async (req, res) => {
    const origem = int(req.body?.conta_origem_id), destino = int(req.body?.conta_destino_id), valor = num(req.body?.valor);
    if (!origem || !destino) throw new HttpError(400, 'Selecione as contas de origem e destino.');
    if (origem === destino) throw new HttpError(400, 'Origem e destino devem ser diferentes.');
    if (!valor || valor <= 0) throw new HttpError(400, 'Informe um valor maior que zero.');
    await checarVinculos({ conta_origem_id: origem, conta_destino_id: destino });
    res.status(201).json(await oneSistema(`INSERT INTO gf_transferencias (conta_origem_id, conta_destino_id, valor, data, descricao)
      VALUES (?, ?, ?, ?, ?) RETURNING *`, [origem, destino, valor, data(req.body?.data) || today(), txt(req.body?.descricao)]));
  });
  r.delete('/transferencias/:id', async (req, res) => {
    if (!await oneSistema('DELETE FROM gf_transferencias WHERE id = ? RETURNING id', [idParam(req.params.id)])) throw new HttpError(404, 'Transferência não encontrada.');
    res.json({ ok: true });
  });

  /* ---------- Extrato / movimentação de caixa ---------- */

  r.get('/extrato', async (req, res) => {
    await sincronizarTodas();
    const inicio = data(req.query.inicio) || somarDias(today(), -30);
    const fim = data(req.query.fim) || today();
    const conta = int(req.query.conta_bancaria_id);
    if (conta) await checarVinculos({ conta_bancaria_id: conta });
    const filtro = conta ? 'm.conta_id = ?' : 'NOT m.interna';
    const pc = conta ? [conta] : [];
    const s0 = await oneSistema(`SELECT COALESCE(SUM(saldo_inicial), 0) s FROM gf_contas_bancarias ${conta ? 'WHERE id = ?' : ''}`, pc);
    const ant = await oneSistema(`SELECT COALESCE(SUM(valor), 0) s FROM (${SQL_MOVIMENTOS}) m WHERE ${filtro} AND m.data < ?`, [...pc, inicio]);
    const lista = await querySistema(`SELECT * FROM (${SQL_MOVIMENTOS}) m WHERE ${filtro} AND m.data BETWEEN ? AND ? ORDER BY m.data, m.tipo, m.id`, [...pc, inicio, fim]);
    let saldo = arred(s0.s + ant.s);
    const saldoAnterior = saldo;
    const linhas = lista.map(l => {
      saldo = arred(saldo + l.valor);
      const extra = l.origem === 'banco' ? { categoria: 'Asaas · ' + nomeTipo(l.categoria) } : {};
      delete l.interna;
      return { ...l, ...extra, ignorado: !!l.ignorado, saldo };
    });
    const entradas = arred(linhas.filter(l => l.valor > 0).reduce((s, l) => s + l.valor, 0));
    const saidas = arred(linhas.filter(l => l.valor < 0).reduce((s, l) => s - l.valor, 0));
    const vinc = await querySistema(`SELECT id, nome, saldo_real, saldo_real_em, sinc_erro, integracao_ambiente FROM gf_contas_bancarias
      WHERE integracao = 'asaas' ${conta ? 'AND id = ?' : ''}`, pc);
    res.json({ dados: linhas, resumo: { saldo_anterior: saldoAnterior, entradas, saidas, saldo_final: saldo, inicio, fim, contas_vinculadas: vinc } });
  });

  /* ---------- Contas a receber / a pagar (mesma lógica) ---------- */

  rotasTitulos(r, '/receber', 'gf_receber', 'empresa');
  rotasTitulos(r, '/pagar', 'gf_pagar', 'fornecedor');

  return r;
}

// 'parte': empresa cliente (receber) ou fornecedor (pagar)
function rotasTitulos(r, caminho, tabela, parte) {
  const receber = tabela === 'gf_receber';
  const campoParte = parte + '_id';
  const juntaParte = receber ? 'LEFT JOIN contas p ON p.id = t.empresa_id' : 'LEFT JOIN gf_fornecedores p ON p.id = t.fornecedor_id';
  const tipoCategoria = receber ? 'receita' : 'despesa';
  const CAMPOS = {
    descricao: 'text', [campoParte]: 'int', categoria_id: 'int', conta_bancaria_id: 'int', valor: 'num', vencimento: 'date',
    documento: 'text', observacoes: 'text', forma_pagamento: 'text',
  };
  // ? 1 e 2 = hoje (situação e dias de atraso)
  const SELECT = `SELECT t.*, p.nome AS ${parte}_nome, cat.nome AS categoria_nome, cb.nome AS conta_nome,
      CASE WHEN t.status = 'aberto' AND t.vencimento < ?::date THEN 'atrasado' ELSE t.status END AS situacao,
      CASE WHEN t.status = 'aberto' AND t.vencimento < ?::date THEN (?::date - t.vencimento) ELSE 0 END AS dias_atraso
    FROM ${tabela} t ${juntaParte}
    LEFT JOIN gf_categorias cat ON cat.id = t.categoria_id LEFT JOIN gf_contas_bancarias cb ON cb.id = t.conta_bancaria_id`;
  const hj3 = () => { const h = today(); return [h, h, h]; };

  r.get(caminho, async (req, res) => {
    const q = req.query, hoje = today();
    const params = hj3(), where = ['TRUE'];
    const add = (sql, v) => { where.push(sql); params.push(v); };
    if (q.status === 'atrasado') add("t.status = 'aberto' AND t.vencimento < ?", hoje);
    else if (q.status === 'a_vencer') add("t.status = 'aberto' AND t.vencimento >= ?", hoje);
    else if (q.status) add('t.status = ?', String(q.status));
    const campoData = q.tipo_data === 'pagamento' ? 't.data_pagamento' : 't.vencimento';
    if (data(q.inicio)) add(`${campoData} >= ?`, q.inicio);
    if (data(q.fim)) add(`${campoData} <= ?`, q.fim);
    if (int(q[campoParte])) add(`t.${campoParte} = ?`, int(q[campoParte]));
    if (int(q.categoria_id)) add('t.categoria_id = ?', int(q.categoria_id));
    if (int(q.conta_bancaria_id)) add('t.conta_bancaria_id = ?', int(q.conta_bancaria_id));
    if (txt(q.busca)) {
      where.push('(t.descricao ILIKE ? OR p.nome ILIKE ? OR t.documento ILIKE ?)');
      params.push(...Array(3).fill(`%${txt(q.busca)}%`));
    }
    const linhas = await querySistema(`${SELECT} WHERE ${where.join(' AND ')}
      ORDER BY ${q.tipo_data === 'pagamento' ? 't.data_pagamento DESC NULLS LAST' : 't.vencimento'}, t.id LIMIT 2000`, params);
    const soma = (f, c) => arred(linhas.filter(f).reduce((s, l) => s + (l[c] || 0), 0));
    res.json({
      dados: linhas,
      resumo: {
        total: soma(l => l.status !== 'cancelado', 'valor'), pago: soma(l => l.status === 'pago', 'valor_pago'),
        aberto: soma(l => l.status === 'aberto', 'valor'), atrasado: soma(l => l.situacao === 'atrasado', 'valor'),
      },
    });
  });

  r.get(caminho + '/:id', async (req, res) => {
    const t = await oneSistema(`${SELECT} WHERE t.id = ?`, [...hj3(), idParam(req.params.id)]);
    if (!t) throw new HttpError(404, 'Lançamento não encontrado.');
    res.json(t);
  });

  // Criação com parcelamento opcional e opção "já pago"
  r.post(caminho, async (req, res) => {
    const b = req.body || {};
    const d = limpar(b, CAMPOS);
    if (!d.descricao) throw new HttpError(400, 'Informe a descrição.');
    if (!d.valor || d.valor <= 0) throw new HttpError(400, 'Informe um valor maior que zero.');
    if (!d.vencimento) throw new HttpError(400, 'Informe o vencimento.');
    const qtd = Math.min(Math.max(parseInt(b.qtd_parcelas, 10) || 1, 1), 360);
    const intervalo = ['mensal', 'quinzenal', 'semanal'].includes(b.intervalo) ? b.intervalo : 'mensal';
    const jaPago = bool(b.ja_pago);
    if (jaPago && !d.conta_bancaria_id) throw new HttpError(400, 'Selecione a conta/caixa para lançamentos já pagos.');
    await checarVinculos(d, tipoCategoria);

    // Dividir valor total em parcelas (ajuste de centavos na última)
    const valores = [];
    if (bool(b.valor_e_total) && qtd > 1) {
      const base = Math.floor((d.valor / qtd) * 100) / 100;
      for (let i = 0; i < qtd; i++) valores.push(i === qtd - 1 ? arred(d.valor - base * (qtd - 1)) : base);
    } else for (let i = 0; i < qtd; i++) valores.push(d.valor);

    const linhas = valores.map((valor, i) => ({
      ...d,
      descricao: qtd > 1 ? `${d.descricao} (${i + 1}/${qtd})` : d.descricao,
      valor,
      vencimento: intervalo === 'semanal' ? somarDias(d.vencimento, 7 * i) : intervalo === 'quinzenal' ? somarDias(d.vencimento, 14 * i) : somarMeses(d.vencimento, i),
      parcela: qtd > 1 ? i + 1 : null, total_parcelas: qtd > 1 ? qtd : null,
      status: jaPago && i === 0 ? 'pago' : 'aberto',
      data_pagamento: jaPago && i === 0 ? (data(b.data_pagamento) || today()) : null,
      valor_pago: jaPago && i === 0 ? valor : null,
    }));
    // Todas as parcelas num único INSERT (ou entram todas, ou nenhuma)
    const cols = Object.keys(linhas[0]);
    const criados = await querySistema(`INSERT INTO ${tabela} (${cols.join(', ')}) VALUES ${linhas.map(() => `(${cols.map(() => '?').join(', ')})`).join(', ')} RETURNING *`,
      linhas.flatMap(l => cols.map(c => l[c])));
    res.status(201).json(criados);
  });

  r.put(caminho + '/:id', async (req, res) => {
    const id = idParam(req.params.id);
    const d = limpar(req.body, CAMPOS);
    const atual = await oneSistema(`SELECT * FROM ${tabela} WHERE id = ?`, [id]);
    if (!atual) throw new HttpError(404, 'Lançamento não encontrado.');
    if (atual.status === 'pago' && d.valor !== undefined && d.valor !== atual.valor) throw new HttpError(400, 'Estorne o pagamento antes de alterar o valor.');
    if ('descricao' in d && !d.descricao) throw new HttpError(400, 'Informe a descrição.');
    if ('valor' in d && (!d.valor || d.valor <= 0)) throw new HttpError(400, 'Informe um valor maior que zero.');
    if ('vencimento' in d && !d.vencimento) throw new HttpError(400, 'Informe o vencimento.');
    await checarVinculos(d, tipoCategoria);
    if (!Object.keys(d).length) throw new HttpError(400, 'Nenhum dado enviado.');
    res.json(await oneSistema(...updateSQL(tabela, id, d)));
  });

  // Baixa (recebimento/pagamento): juros, desconto e pagamento parcial (gera novo título com o saldo restante)
  r.post(caminho + '/:id/baixar', async (req, res) => {
    const b = req.body || {};
    const t = await oneSistema(`SELECT * FROM ${tabela} WHERE id = ?`, [idParam(req.params.id)]);
    if (!t) throw new HttpError(404, 'Lançamento não encontrado.');
    if (t.status !== 'aberto') throw new HttpError(400, 'Este lançamento não está em aberto.');
    const juros = num(b.juros) || 0, desconto = num(b.desconto) || 0;
    const devido = arred(t.valor + juros - desconto);
    const valorPago = num(b.valor_pago) ?? devido;
    if (valorPago <= 0) throw new HttpError(400, 'Valor pago deve ser maior que zero.');
    const dataPag = data(b.data_pagamento) || today();
    const conta = int(b.conta_bancaria_id) || t.conta_bancaria_id;
    if (!conta) throw new HttpError(400, 'Selecione a conta/caixa da movimentação.');
    await checarVinculos({ conta_bancaria_id: conta });
    const forma = txt(b.forma_pagamento) || t.forma_pagamento;
    const parcial = valorPago < devido - 0.009 && bool(b.gerar_saldo);
    const saldo = parcial ? arred(devido - valorPago) : 0;
    const valorOriginal = parcial ? arred(valorPago - juros + desconto) : t.valor;
    // Baixa e saldo restante num único comando; "status = 'aberto'" impede baixa dupla de duas abas
    const up = await oneSistema(`WITH up AS (
        UPDATE ${tabela} SET status = 'pago', data_pagamento = ?, valor_pago = ?, juros = ?, desconto = ?, conta_bancaria_id = ?, forma_pagamento = ?, valor = ?,
          observacoes = CASE WHEN ?::text IS NULL THEN observacoes ELSE COALESCE(observacoes || ' | ', '') || ?::text END
        WHERE id = ? AND status = 'aberto' RETURNING *
      ), novo AS (
        INSERT INTO ${tabela} (descricao, ${campoParte}, categoria_id, conta_bancaria_id, parcela, total_parcelas, valor, vencimento, forma_pagamento, status, documento, observacoes)
        SELECT descricao || ' (saldo restante)', ${campoParte}, categoria_id, ?::int, parcela, total_parcelas, ?, ?, ?, 'aberto', documento, ?
        FROM ${tabela} WHERE id = ? AND ?::boolean AND EXISTS (SELECT 1 FROM up) RETURNING *
      )
      SELECT (SELECT row_to_json(up) FROM up) titulo, (SELECT row_to_json(novo) FROM novo) restante`,
    [dataPag, valorPago, juros, desconto, conta, forma, valorOriginal, txt(b.observacao_baixa), txt(b.observacao_baixa), t.id,
      t.conta_bancaria_id, saldo, data(b.vencimento_saldo) || t.vencimento, t.forma_pagamento, t.observacoes, t.id, parcial]);
    if (!up?.titulo) throw new HttpError(409, 'Este lançamento acabou de ser baixado por outra pessoa.');
    res.json({ titulo: up.titulo, restante: up.restante });
  });

  r.post(caminho + '/:id/estornar', async (req, res) => {
    const t = await oneSistema(`UPDATE ${tabela} SET status = 'aberto', data_pagamento = NULL, valor_pago = NULL, juros = 0, desconto = 0
      WHERE id = ? AND status = 'pago' RETURNING *`, [idParam(req.params.id)]);
    if (!t) throw new HttpError(400, 'Lançamento não está pago.');
    res.json(t);
  });

  r.post(caminho + '/:id/cancelar', async (req, res) => {
    const motivo = txt(req.body?.motivo);
    const t = await oneSistema(`UPDATE ${tabela} SET status = 'cancelado',
        observacoes = CASE WHEN ?::text IS NULL THEN observacoes ELSE COALESCE(observacoes || ' | ', '') || ?::text END
      WHERE id = ? AND status = 'aberto' RETURNING *`, [motivo, motivo, idParam(req.params.id)]);
    if (!t) throw new HttpError(400, 'Apenas lançamentos em aberto podem ser cancelados.');
    res.json(t);
  });

  r.post(caminho + '/:id/reabrir', async (req, res) => {
    const t = await oneSistema(`UPDATE ${tabela} SET status = 'aberto' WHERE id = ? AND status = 'cancelado' RETURNING *`, [idParam(req.params.id)]);
    if (!t) throw new HttpError(400, 'Apenas lançamentos cancelados podem ser reabertos.');
    res.json(t);
  });

  r.delete(caminho + '/:id', async (req, res) => {
    if (!await oneSistema(`DELETE FROM ${tabela} WHERE id = ? RETURNING id`, [idParam(req.params.id)])) throw new HttpError(404, 'Lançamento não encontrado.');
    res.json({ ok: true });
  });
}

module.exports = { makeFinanceiroGestor, somarMeses, somarDias };
