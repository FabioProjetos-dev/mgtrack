// Integração com o Asaas (cobrança das assinaturas via Pix) — mesma lógica do Gestão Locadora (LeandroLoc).
// Documentação: https://docs.asaas.com
//  - Autenticação: header "access_token" com a chave de API; User-Agent obrigatório
//  - Pix: POST /payments (billingType PIX) + GET /payments/{id}/pixQrCode
//  - Confirmação: webhook (header "asaas-access-token") e consulta da tela a cada poucos segundos
// Configuração feita no Painel do Gestor → Pagamentos (como no LeandroLoc): ambiente, chave de API (guardada cifrada
// na tabela plataforma) e webhook (token gerado aqui e cadastrado no Asaas pelo botão "Configurar webhook").
// Toda consulta aqui é de sistema (querySistema) e filtra a conta explicitamente.
const crypto = require('crypto');
const { querySistema, oneSistema, now, TODAY } = require('./db');
const { HttpError } = require('./crud');
const pix = require('./pix');
const planos = require('./planos');

const URLS = { sandbox: 'https://api-sandbox.asaas.com/v3', producao: 'https://api.asaas.com/v3' };
const USER_AGENT = 'MGTrack/1.0';
const PAGO = ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'];
const EVENTOS_WEBHOOK = ['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED', 'PAYMENT_OVERDUE', 'PAYMENT_DELETED', 'PAYMENT_REFUNDED', 'PAYMENT_UPDATED'];
// Prefixo das referências: a conta Asaas é a mesma do LeandroLoc, então os ids não podem se confundir
const REF = 'mgtrack';

// Registra ações sensíveis. req (opcional) identifica quem fez e de onde. Nunca lança erro.
async function auditar(acao, contaId, detalhes, req) {
  try {
    await querySistema('INSERT INTO auditoria (conta_id, usuario_id, acao, detalhes, ip) VALUES (?,?,?,?,?)',
      [contaId ?? null, req?.user?.id ?? null, acao, detalhes ? JSON.stringify(detalhes).slice(0, 2000) : null, req ? String(req.ip || '').slice(0, 80) : null]);
  } catch (e) { console.error('[auditoria]', e.message); }
}

/* ---------- Configuração ---------- */

/* Cifra da chave de API e do token do webhook (AES-256-GCM). A chave de cifra NÃO fica no banco:
   vem de ASAAS_SECRET, ou JWT_SECRET, ou da própria DATABASE_URL (que tem a senha do banco). Assim uma cópia
   do banco sozinha não revela a chave do Asaas. Se a variável usada mudar, a chave salva precisa ser informada de novo. */
function segredo() { return process.env.ASAAS_SECRET || process.env.JWT_SECRET || process.env.DATABASE_URL || process.env.POSTGRES_URL || ''; }
const segredoForte = () => segredo().length >= 32;
const chaveCifra = () => crypto.createHash('sha256').update((segredo() || 'mgtrack-desenvolvimento-local') + ':asaas').digest();
function cifrar(texto) {
  if (!texto) return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', chaveCifra(), iv);
  const dados = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), dados].map(b => b.toString('base64')).join('.');
}
function decifrar(valor) {
  if (!valor) return null;
  try {
    const [iv, tag, dados] = valor.split('.').map(x => Buffer.from(x, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', chaveCifra(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(dados), d.final()]).toString('utf8');
  } catch { return null; }
}
const novoTokenWebhook = () => 'mg_' + crypto.randomBytes(30).toString('base64url');

async function salvarPlataforma(chave, valor) {
  if (valor === null || valor === undefined) return querySistema('DELETE FROM plataforma WHERE chave = ?', [chave]);
  await querySistema('INSERT INTO plataforma (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor', [chave, String(valor)]);
}
async function salvarConfig(valores) { for (const [k, v] of Object.entries(valores)) await salvarPlataforma(k, v); }

async function lerConfig() {
  const p = {};
  for (const l of await querySistema("SELECT chave, valor FROM plataforma WHERE chave LIKE 'asaas_%'")) p[l.chave] = l.valor;
  const ambiente = p.asaas_ambiente === 'producao' ? 'producao' : 'sandbox';
  return {
    ativo: p.asaas_ativo === 'true',
    ambiente,
    chave: decifrar(p.asaas_chave_cifrada),
    chaveCifrada: p.asaas_chave_cifrada || null,
    webhookToken: decifrar(p.asaas_webhook_token_cifrado),
    webhookId: p.asaas_webhook_id || null,
    // Nome do recebedor dos Pix deste ambiente (conferido em todo QR Code; registrado na primeira cobrança)
    recebedor: p['asaas_recebedor_' + ambiente] || null,
  };
}
const pagamentoDisponivel = cfg => !!(cfg.ativo && cfg.chave);

/* ---------- Chamada HTTP ---------- */

async function chamar(cfg, metodo, caminho, corpo) {
  if (!cfg.chave) throw new HttpError(503, 'Pagamento online não configurado.');
  let resp;
  try {
    resp = await fetch(String(process.env.ASAAS_URL || URLS[cfg.ambiente]).replace(/\/$/, '') + caminho, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT, access_token: cfg.chave },
      body: corpo ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new HttpError(502, 'Não foi possível falar com o Asaas agora. Tente novamente em instantes.');
  }
  let json = null;
  try { json = await resp.json(); } catch { json = null; }
  if (resp.status === 401) {
    throw new HttpError(502, json?.errors?.[0]?.code === 'invalid_environment'
      ? 'A chave do Asaas é de outro ambiente (sandbox x produção). Confira o ambiente escolhido em Pagamentos.'
      : 'Chave de API do Asaas inválida. Confira em Painel do Gestor → Pagamentos.');
  }
  if (resp.status === 429) throw new HttpError(503, 'O Asaas limitou as requisições por alguns instantes. Tente novamente em 1 minuto.');
  if (!resp.ok) throw new HttpError(502, 'Asaas: ' + (json?.errors?.map(e => e.description).filter(Boolean).join(' ') || `erro ${resp.status}`));
  return json;
}

/* ---------- Cliente e cobrança ---------- */

// Cria (uma vez por ambiente) o cliente da conta no Asaas e guarda o id
async function garantirCliente(cfg, conta) {
  if (conta.asaas_cliente_id && conta.asaas_cliente_ambiente === cfg.ambiente) return conta.asaas_cliente_id;
  const c = await chamar(cfg, 'POST', '/customers', {
    name: conta.nome, cpfCnpj: String(conta.documento || '').replace(/\D/g, ''), email: conta.email || undefined,
    mobilePhone: String(conta.telefone || '').replace(/\D/g, '') || undefined,
    externalReference: `${REF}:conta:${conta.id}`, notificationDisabled: true,
  });
  await querySistema('UPDATE contas SET asaas_cliente_id = ?, asaas_cliente_ambiente = ? WHERE id = ?', [c.id, cfg.ambiente, conta.id]);
  return c.id;
}

// Confere o recebedor do código Pix. Na primeira cobrança do ambiente, registra o nome.
async function conferirRecebedor(cfg, info, contexto) {
  if (!cfg.recebedor) {
    await salvarPlataforma('asaas_recebedor_' + cfg.ambiente, info.recebedor);
    cfg.recebedor = info.recebedor;
    await auditar('pix_recebedor_registrado', null, { ambiente: cfg.ambiente, recebedor: info.recebedor, ...contexto });
    return;
  }
  if (!pix.mesmoRecebedor(info.recebedor, cfg.recebedor)) {
    await auditar('pix_recebedor_divergente', null, { ambiente: cfg.ambiente, esperado: cfg.recebedor, recebido: info.recebedor, ...contexto });
    throw new HttpError(502, 'Não foi possível gerar o Pix com segurança agora. Tente mais tarde ou fale com o suporte.');
  }
}

// Gera a cobrança Pix de uma fatura já gravada e confere o código antes de guardar
async function gerarPix(cfg, fatura, clienteId) {
  const venc = (await oneSistema(`SELECT (${TODAY} + 2)::text d`)).d;
  const pag = await chamar(cfg, 'POST', '/payments', {
    customer: clienteId, billingType: 'PIX', value: fatura.valor, dueDate: venc,
    description: (fatura.descricao || `MG-TRACK — plano ${fatura.plano_nome}`).slice(0, 500),
    externalReference: `${REF}:fatura:${fatura.id}`,
  });
  // Grava o id da cobrança já, para não perder o vínculo se a conferência falhar
  await querySistema('UPDATE faturas SET asaas_id = ?, status = ?, vencimento = ? WHERE id = ?', [pag.id, pag.status || 'PENDING', pag.dueDate || venc, fatura.id]);
  if (Math.abs(Number(pag.value) - Number(fatura.valor)) > 0.001 || pag.externalReference !== `${REF}:fatura:${fatura.id}`) {
    await auditar('pix_cobranca_divergente', fatura.conta_id, { fatura: fatura.id, asaas: pag.id, valor: pag.value });
    throw new HttpError(502, 'Não foi possível gerar o Pix com segurança agora. Tente mais tarde ou fale com o suporte.');
  }
  const qr = await chamar(cfg, 'GET', `/payments/${encodeURIComponent(pag.id)}/pixQrCode`);
  let info;
  try { info = pix.conferirPayload(qr.payload, fatura.valor); } catch (err) {
    await auditar('pix_codigo_invalido', fatura.conta_id, { fatura: fatura.id, motivo: err.message });
    throw new HttpError(502, 'O código Pix recebido não passou na conferência de segurança. Tente novamente.');
  }
  await conferirRecebedor(cfg, info, { fatura: fatura.id });
  return oneSistema('UPDATE faturas SET pix_payload = ?, pix_recebedor = ?, pix_expira = ? WHERE id = ? RETURNING *',
    [qr.payload, info.recebedor, qr.expirationDate || null, fatura.id]);
}

// Antes de mostrar um Pix guardado: confere de novo (protege contra alteração no banco)
// e gera a imagem a partir do código conferido. Devolve null se não passar.
async function pixSeguro(cfg, fatura) {
  if (!fatura.pix_payload) return null;
  try {
    const info = pix.conferirPayload(fatura.pix_payload, fatura.valor);
    if (fatura.ambiente !== cfg.ambiente || !cfg.recebedor || !pix.mesmoRecebedor(info.recebedor, cfg.recebedor)) throw new Error('recebedor diferente do esperado');
    return { payload: fatura.pix_payload, imagem: await pix.imagemQr(fatura.pix_payload), recebedor: info.recebedor };
  } catch (err) {
    await auditar('pix_guardado_invalido', fatura.conta_id, { fatura: fatura.id, motivo: err.message });
    await querySistema("UPDATE faturas SET status = 'ERRO' WHERE id = ? AND liberado = 0", [fatura.id]);
    return null;
  }
}

/* ---------- Liberação do acesso após o pagamento (idempotente) ---------- */

// Aplica a situação já confirmada pela API do Asaas (nunca chame com dados vindos do webhook).
// Pago: estende a assinatura a partir do maior entre hoje e o vencimento atual, numa única instrução SQL
// (a fatura é travada e só é liberada uma vez, mesmo com webhook e consulta da tela ao mesmo tempo).
async function aplicarStatus(faturaId, status) {
  const f = await oneSistema('SELECT * FROM faturas WHERE id = ?', [faturaId]);
  if (!f) return null;
  if (!PAGO.includes(status) || f.liberado) {
    return oneSistema(`UPDATE faturas SET status = ?, verificado_em = ? WHERE id = ? RETURNING *`, [f.liberado ? f.status : status, now(), f.id]);
  }
  const plano = await planos.buscar(f.plano_id);
  const paga = await oneSistema(`
    WITH alvo AS (
      SELECT f.id, f.conta_id, (GREATEST(COALESCE(c.vencimento, ${TODAY}), ${TODAY}) + make_interval(months => f.meses))::date ate
      FROM faturas f JOIN contas c ON c.id = f.conta_id WHERE f.id = ? AND f.liberado = 0 FOR UPDATE OF f
    ), fat AS (
      UPDATE faturas SET status = ?, liberado = 1, liberado_ate = alvo.ate, pago_em = ?, verificado_em = ?
      FROM alvo WHERE faturas.id = alvo.id AND faturas.liberado = 0 RETURNING faturas.*
    ), cta AS (
      UPDATE contas SET vencimento = alvo.ate, em_teste = 0, plano_id = fat.plano_id, plano_nome = fat.plano_nome,
        valor_mensal = fat.valor / fat.meses, limite_veiculos = ?, limite_usuarios = ?,
        valor_veiculo = COALESCE(fat.valor_veiculo, contas.valor_veiculo), minimo_veiculos = ?::int
      FROM alvo JOIN fat ON fat.id = alvo.id WHERE contas.id = alvo.conta_id RETURNING contas.id
    )
    SELECT fat.*, (SELECT COUNT(*) FROM cta) contas_atualizadas FROM fat`,
  [f.id, status, now(), now(), plano ? plano.limite_veiculos : null, plano ? plano.limite_usuarios : null, plano ? plano.minimo_veiculos || null : null]);
  if (!paga) return oneSistema('SELECT * FROM faturas WHERE id = ?', [f.id]); // outra requisição liberou antes
  console.log(`[asaas] fatura ${f.id} paga: conta ${f.conta_id} liberada até ${paga.liberado_ate}`);
  await auditar('pagamento_liberado', f.conta_id, { fatura: f.id, asaas: f.asaas_id, valor: f.valor, ate: paga.liberado_ate, status });
  return paga;
}

/*
  Consulta a cobrança direto na API do Asaas e só então atualiza a fatura.
  Confere: mesmo ambiente, mesma cobrança (externalReference) e valor pago >= valor da fatura.
  Usado pelo webhook e pela consulta da tela: um aviso falso ou adulterado não libera nada.
  Cobranças do LeandroLoc (mesma conta Asaas) não têm fatura aqui e são ignoradas.
*/
async function sincronizarFatura(cfg, asaasId) {
  const f = await oneSistema('SELECT * FROM faturas WHERE asaas_id = ?', [String(asaasId)]);
  if (!f || f.ambiente !== cfg.ambiente || f.liberado) return f || null;
  const p = await chamar(cfg, 'GET', `/payments/${encodeURIComponent(f.asaas_id)}`);
  if (p.id !== f.asaas_id || p.externalReference !== `${REF}:fatura:${f.id}`) {
    await auditar('pagamento_divergente', f.conta_id, { fatura: f.id, asaas: f.asaas_id, ref: p.externalReference });
    return f;
  }
  if (PAGO.includes(p.status) && Number(p.value) + 0.001 < Number(f.valor)) {
    await auditar('pagamento_valor_divergente', f.conta_id, { fatura: f.id, pago: p.value, esperado: f.valor });
    return oneSistema("UPDATE faturas SET status = 'VALOR_DIVERGENTE', verificado_em = ? WHERE id = ? RETURNING *", [now(), f.id]);
  }
  return (await aplicarStatus(f.id, p.status || f.status)) || f;
}

/* ---------- Webhook e validações ---------- */

function tokenConfere(recebido, esperado) {
  if (!recebido || !esperado) return false;
  const a = Buffer.from(String(recebido)), b = Buffer.from(String(esperado));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// CPF/CNPJ com dígitos verificadores
function documentoValido(doc) {
  const d = String(doc || '').replace(/\D/g, '');
  if (/^(\d)\1+$/.test(d)) return false;
  if (d.length === 11) {
    const dv = n => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
    return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
  }
  if (d.length === 14) {
    const dv = n => {
      const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
      const r = pesos.reduce((t, p, i) => t + Number(d[i]) * p, 0) % 11;
      return r < 2 ? 0 : 11 - r;
    };
    return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
  }
  return false;
}

module.exports = { PAGO, EVENTOS_WEBHOOK, chamar, salvarPlataforma, salvarConfig, cifrar, decifrar, novoTokenWebhook, segredoForte, lerConfig, pagamentoDisponivel, garantirCliente, gerarPix, pixSeguro, aplicarStatus, sincronizarFatura, tokenConfere, documentoValido, auditar };
