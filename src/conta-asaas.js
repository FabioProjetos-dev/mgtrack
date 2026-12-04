// Conta Asaas vinculada a um banco do financeiro: saldo e extrato lidos direto do Asaas (mesma lógica do lib/conta-asaas.js do LeandroLoc).
// Documentação: GET /finance/balance e GET /financialTransactions. Só leituras: nada é movimentado no Asaas.
//  - Parte comum (chave, saldo, extrato em páginas): usada aqui e no financeiro do gestor (src/financeiro-gestor.js, tabelas gf_*).
//  - Bancos das empresas (Financeiro → Banco): colunas extras em `bancos` e o extrato em `movimentos_banco` (ver src/db.js).
// A chave fica cifrada (asaas.cifrar) e nunca volta ao navegador. Cada lançamento é gravado uma vez (id do Asaas único por banco).
// saldo_inicial do banco vinculado = saldo real − soma do extrato importado, assim "saldo inicial + movimentos" bate com o Asaas.
// Regra para não contar em dobro: no banco vinculado valem só os movimentos do extrato; contas pagas e transferências
// ligadas a ele não entram no saldo nem no extrato dele (o dinheiro já está no extrato do Asaas). Ver src/reports.js.
const express = require('express');
const { query, one, today, now, contaAtual } = require('./db');
const { HttpError, log } = require('./crud');
const asaas = require('./asaas');

const INTERVALO_MIN = 5;   // sincroniza sozinho no máximo a cada 5 minutos
const PAGINAS_POR_VEZ = 6; // até 600 lançamentos por vez (o resto continua na próxima)

const TIPOS = {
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
const nomeTipo = t => TIPOS[t] || (t ? String(t).replace(/_/g, ' ').toLowerCase() : 'Movimento');
const ambienteDaChave = chave => (/^\$aact_prod_/.test(chave) ? 'producao' : /^\$aact_hmlg_/.test(chave) ? 'sandbox' : null);

const iso = d => d.toISOString().slice(0, 10);
const somarDias = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
// Primeiro dia do mês, 11 meses atrás: o extrato importado ao vincular cobre os últimos 12 meses
const desdeInicial = () => { const d = new Date(today().slice(0, 8) + '01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 11); return iso(d); };

/* ───────────── Parte comum ───────────── */

// cfg: { chave, ambiente, dica } — dica diz onde vincular de novo quando o Asaas recusa a chave
async function chamarConta(cfg, caminho) {
  try { return await asaas.chamar(cfg, 'GET', caminho); } catch (e) {
    if (/Chave de API|outro ambiente/.test(e.message)) throw new HttpError(400, `A chave do Asaas desta conta foi recusada. ${cfg.dica || 'Vincule a conta de novo.'}`);
    throw e;
  }
}

// Confere a chave (lendo o saldo) e devolve o que for útil para mostrar
async function testarChave(chave) {
  chave = String(chave || '').trim();
  const ambiente = ambienteDaChave(chave);
  if (!ambiente) throw new HttpError(400, 'Chave inválida. A chave de API do Asaas começa com $aact_prod_ (ou $aact_hmlg_ no sandbox).');
  const cfg = { chave, ambiente, dica: 'Confira se copiou a chave inteira.' };
  const saldo = await chamarConta(cfg, '/finance/balance');
  let titular = null;
  try { titular = (await asaas.chamar(cfg, 'GET', '/myAccount/commercialInfo'))?.name || null; } catch { titular = null; }
  return { chave, ambiente, saldo: Number(saldo?.balance) || 0, titular };
}

// Lê o saldo e o extrato a partir do ponto salvo (sinc_ate/sinc_desde). gravar(lista) grava uma página.
// Devolve { saldo, ate, maisDados }: se ainda há páginas, a próxima sincronização continua de "ate".
async function lerSaldoExtrato(cfg, conta, gravar) {
  const saldo = Number((await chamarConta(cfg, '/finance/balance'))?.balance);
  if (!Number.isFinite(saldo)) throw new HttpError(502, 'O Asaas não informou o saldo.');
  // Retoma 3 dias antes do último ponto (lançamentos podem chegar com data retroativa)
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
    if (porId.size) await gravar([...porId.values()]);
    maisDados = !!lista?.hasMore && itens.length > 0;
    offset += itens.length;
  }
  return { saldo, ate: maisDados ? (ultimaData || inicio) : fim, maisDados };
}

/* ───────────── Bancos das empresas (Financeiro → Banco) ───────────── */
// Rodam no contexto da conta (db.js): leituras já vêm filtradas; gravações citam conta_id.

const DICA_EMPRESA = 'Vincule de novo em Financeiro → Banco.';

async function banco(id) {
  const b = await one('SELECT * FROM bancos WHERE id = ?', [id]);
  if (!b) throw new HttpError(404, 'Banco não encontrado.');
  return b;
}

// Dados para a tela (sem a chave)
async function situacao(id) {
  const b = await banco(id);
  const mov = await one('SELECT COUNT(*)::int qtd, MIN(data) desde FROM movimentos_banco WHERE banco_id = ?', [id]);
  return {
    id: b.id, nome: b.nome, vinculada: b.integracao === 'asaas', ambiente: b.integracao_ambiente, titular: b.integracao_titular,
    saldo_real: b.saldo_real, saldo_real_em: b.saldo_real_em, sinc_ate: b.sinc_ate, sinc_erro: b.sinc_erro,
    movimentos: mov?.qtd || 0, desde: mov?.desde || b.sinc_desde,
  };
}

async function vincular(id, chave) {
  const conta = contaAtual();
  await banco(id);
  const t = await testarChave(chave);
  // A mesma conta Asaas não pode estar vinculada em dois bancos (o saldo seria somado em dobro)
  const outras = await query("SELECT nome, integracao_chave FROM bancos WHERE integracao = 'asaas' AND id <> ?", [id]);
  const repetida = outras.find(o => asaas.decifrar(o.integracao_chave) === t.chave);
  if (repetida) throw new HttpError(400, `Esta conta Asaas já está vinculada ao banco "${repetida.nome}".`);
  await query('DELETE FROM movimentos_banco WHERE banco_id = ? AND conta_id = ?', [id, conta]);
  await query(`UPDATE bancos SET integracao = 'asaas', integracao_ambiente = ?, integracao_chave = ?, integracao_titular = ?,
      saldo_real = ?, saldo_real_em = ?::timestamp, saldo_inicial = ?, sinc_em = NULL, sinc_desde = ?, sinc_ate = NULL, sinc_erro = NULL
    WHERE id = ? AND conta_id = ?`, [t.ambiente, asaas.cifrar(t.chave), t.titular, t.saldo, now(), t.saldo, desdeInicial(), id, conta]);
  return t;
}

async function desvincular(id) {
  const conta = contaAtual();
  const b = await banco(id);
  // O banco volta a ser manual com o mesmo saldo de hoje: o saldo inicial é ajustado para bater com as contas pagas e transferências
  const s = await one(`SELECT
      (SELECT COALESCE(SUM(COALESCE(valor_pago,valor)),0) FROM contas_receber WHERE banco_id = ? AND status = 'Pago') entradas,
      (SELECT COALESCE(SUM(COALESCE(valor_pago,valor)),0) FROM contas_pagar WHERE banco_id = ? AND status = 'Pago') saidas,
      (SELECT COALESCE(SUM(CASE WHEN destino_id = ? THEN valor ELSE -valor END),0) FROM transferencias_banco WHERE ? IN (origem_id, destino_id)) transf,
      (SELECT COALESCE(SUM(valor),0) FROM movimentos_banco WHERE banco_id = ?) extrato`, [id, id, id, id, id]);
  const atual = b.saldo_real ?? (Number(b.saldo_inicial) || 0) + Number(s.extrato);
  const inicial = Math.round((atual - s.entradas + s.saidas - s.transf) * 100) / 100;
  await query('DELETE FROM movimentos_banco WHERE banco_id = ? AND conta_id = ?', [id, conta]);
  await query(`UPDATE bancos SET integracao = NULL, integracao_ambiente = NULL, integracao_chave = NULL, integracao_titular = NULL,
      saldo_inicial = ?, saldo_real = NULL, saldo_real_em = NULL, sinc_em = NULL, sinc_desde = NULL, sinc_ate = NULL, sinc_erro = NULL
    WHERE id = ? AND conta_id = ?`, [inicial, id, conta]);
}

// Sincroniza um banco. Sem "forcar", respeita o intervalo mínimo (e só um pedido por vez sincroniza).
async function sincronizar(id, { forcar = false } = {}) {
  const conta = contaAtual();
  const agora = now();
  const [b] = await query(`UPDATE bancos SET sinc_em = ?::timestamp
    WHERE id = ? AND conta_id = ? AND integracao = 'asaas' AND COALESCE(ativo, 1) = 1
      AND (sinc_em IS NULL OR sinc_em < ?::timestamp - make_interval(secs => ?::int))
    RETURNING id, integracao_chave, integracao_ambiente, sinc_desde, sinc_ate`, [agora, id, conta, agora, forcar ? 10 : INTERVALO_MIN * 60]);
  if (!b) return false;
  const chave = asaas.decifrar(b.integracao_chave);
  if (!chave) {
    await query('UPDATE bancos SET sinc_erro = ? WHERE id = ? AND conta_id = ?', ['A chave salva não pôde ser lida. Vincule o banco de novo.', id, conta]);
    if (forcar) throw new HttpError(400, 'A chave salva não pôde ser lida. Vincule o banco de novo.');
    return false;
  }
  try {
    const r = await lerSaldoExtrato({ chave, ambiente: b.integracao_ambiente, dica: DICA_EMPRESA }, b, lista => query(
      `INSERT INTO movimentos_banco (conta_id, banco_id, externo_id, data, valor, saldo, tipo, descricao, pagamento_id)
       SELECT ?, ?, x.externo_id, x.data, x.valor, x.saldo, x.tipo, x.descricao, x.pagamento_id
       FROM jsonb_to_recordset(?::jsonb) AS x(externo_id TEXT, data DATE, valor NUMERIC, saldo NUMERIC, tipo TEXT, descricao TEXT, pagamento_id TEXT)
       ON CONFLICT (banco_id, externo_id) DO UPDATE SET data = EXCLUDED.data, valor = EXCLUDED.valor,
         saldo = EXCLUDED.saldo, tipo = EXCLUDED.tipo, descricao = EXCLUDED.descricao`, [conta, id, JSON.stringify(lista)]));
    const soma = Number((await one('SELECT COALESCE(SUM(valor),0) s FROM movimentos_banco WHERE banco_id = ?', [id])).s) || 0;
    await query(`UPDATE bancos SET saldo_real = ?, saldo_real_em = ?::timestamp, sinc_ate = ?, sinc_erro = NULL, saldo_inicial = ?,
        sinc_em = CASE WHEN ? THEN NULL ELSE sinc_em END
      WHERE id = ? AND conta_id = ?`, [r.saldo, now(), r.ate, Math.round((r.saldo - soma) * 100) / 100, r.maisDados, id, conta]);
    return true;
  } catch (e) {
    await query('UPDATE bancos SET sinc_erro = ? WHERE id = ? AND conta_id = ?', [String(e.message || 'Erro ao sincronizar').slice(0, 300), id, conta]);
    if (forcar) throw e;
    return false;
  }
}

// Antes dos relatórios de saldo e extrato: atualiza os bancos vinculados (se já passou o intervalo). Nunca derruba a página.
async function sincronizarTodos() {
  try {
    const l = await query(`SELECT id FROM bancos WHERE integracao = 'asaas' AND COALESCE(ativo, 1) = 1
      AND (sinc_em IS NULL OR sinc_em < ?::timestamp - interval '${INTERVALO_MIN} minutes')`, [now()]);
    await Promise.all(l.map(b => sincronizar(b.id).catch(() => false)));
  } catch (e) { console.warn('[conta-asaas] sincronização falhou:', e.message); }
}

function makeContaAsaas() {
  const r = express.Router();
  const idBanco = req => { const n = Number(req.params.id); if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Banco inválido.'); return n; };

  r.get('/bancos/:id/asaas', async (req, res) => res.json(await situacao(idBanco(req))));

  r.post('/bancos/:id/asaas', async (req, res) => {
    const id = idBanco(req);
    const t = await vincular(id, req.body?.chave);
    await asaas.auditar('banco_asaas_vinculado', req.user.conta_id, { banco: id, titular: t.titular, ambiente: t.ambiente }, req);
    await log(req.user, 'Vincular Asaas', 'Bancos', id, t.titular || 'Asaas');
    await sincronizar(id, { forcar: true }).catch(() => false); // o erro, se houver, fica em sinc_erro e aparece na tela
    res.json({ ...(await situacao(id)), saldo: t.saldo });
  });

  r.post('/bancos/:id/asaas/sincronizar', async (req, res) => {
    const id = idBanco(req);
    if (!await sincronizar(id, { forcar: true })) throw new HttpError(429, 'Este banco acabou de ser atualizado. Aguarde alguns segundos.');
    res.json(await situacao(id));
  });

  r.delete('/bancos/:id/asaas', async (req, res) => {
    const id = idBanco(req);
    await desvincular(id);
    await asaas.auditar('banco_asaas_desvinculado', req.user.conta_id, { banco: id }, req);
    await log(req.user, 'Desvincular Asaas', 'Bancos', id, '');
    res.json(await situacao(id));
  });

  return r;
}

module.exports = { nomeTipo, ambienteDaChave, chamarConta, testarChave, lerSaldoExtrato, desdeInicial, sincronizarTodos, makeContaAsaas };
