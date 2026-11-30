// Venda de acesso ao MG-TRACK (mesma lógica de revenda do Gestão Locadora):
//  Públicas (sem login):
//   GET  /api/publico               dados do site: planos, dias de teste, pagamento online disponível
//   GET  /api/termos                Termo de Uso vigente
//   GET  /api/site/tema.css         cores do site; GET /api/site/imagem/:chave  logo e imagem principal
//   POST /api/cadastro              cria a conta da empresa em teste grátis + o administrador e já entra
//   POST /api/asaas/webhook         aviso do Asaas quando o Pix é pago
//  Com login (liberadas mesmo com o teste encerrado / assinatura vencida):
//   GET  /api/assinatura            situação da assinatura da conta
//   POST /api/pagamento/pix         gera (ou reaproveita) a cobrança Pix de um plano
//   GET  /api/pagamento/faturas/:id situação da cobrança (a tela consulta a cada poucos segundos)
// Contas, faturas e usuários são consultados como sistema (querySistema) e sempre filtrados pela conta da sessão.
const express = require('express');
const { querySistema, oneSistema, prepararConta, hashPassword, today, now } = require('./db');
const { HttpError } = require('./crud');
const { criarSessao, contaPublica } = require('./sessao');
const asaas = require('./asaas');
const planos = require('./planos');
const plataforma = require('./plataforma');
const site = require('./site');

const txt = v => { const s = String(v ?? '').trim(); return s ? s.slice(0, 200) : null; };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* ---------- Limite simples de tentativas por IP (por instância) ---------- */
const HORA = 60 * 60 * 1000;
const tentativas = new Map(); // ip -> [horários]  (qualquer envio do formulário)
const criadas = new Map();    // ip -> [horários]  (contas criadas com sucesso)
function contar(mapa, ip, max, mensagem, registrar = true) {
  const agora = Date.now();
  const lista = (mapa.get(ip) || []).filter(t => agora - t < HORA);
  if (lista.length >= max) throw new HttpError(429, mensagem);
  if (registrar) lista.push(agora);
  mapa.set(ip, lista);
  if (mapa.size > 5000) mapa.clear();
}

function makePublico() {
  const r = express.Router();

  r.get('/publico', async (req, res) => {
    const p = await plataforma.ler(), cfg = plataforma.config(p);
    res.json({
      plataforma_nome: 'MG-TRACK', whatsapp: cfg.whatsapp, suporte_contato: cfg.suporte_contato,
      cadastro_aberto: cfg.cadastro_aberto, dias_teste: cfg.dias_teste, termos_versao: plataforma.termos(p).versao,
      planos: await planos.lista(), pagamento_online: asaas.pagamentoDisponivel(await asaas.lerConfig()),
      textos: site.mesclarTextos(p.site_textos), imagens: await site.imagensAtuais(),
    });
  });

  r.get('/termos', async (req, res) => {
    const p = await plataforma.ler();
    res.json({ ...plataforma.termos(p), suporte_contato: plataforma.config(p).suporte_contato });
  });

  // Cores do site (variáveis CSS) e logo personalizado
  r.get('/site/tema.css', async (req, res) => {
    res.set({ 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'public, max-age=60' });
    res.send(await site.temaCss(await plataforma.valor('site_cores')));
  });
  r.get('/site/imagem/:chave', async (req, res) => {
    const img = await oneSistema('SELECT mime, dados FROM site_imagens WHERE chave = ?', [String(req.params.chave)]);
    if (!img) return res.status(404).end();
    res.set({ 'Content-Type': img.mime, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    res.send(Buffer.from(img.dados));
  });

  // Cadastro da empresa pelo próprio cliente: cria a conta em período de teste + o usuário administrador
  r.post('/cadastro', async (req, res) => {
    const b = req.body || {};
    if (txt(b.site)) throw new HttpError(400, 'Cadastro inválido.'); // campo isca contra robôs
    const ip = req.ip || 'sem-ip';
    contar(tentativas, ip, 30, 'Muitas tentativas de cadastro. Aguarde alguns minutos e tente novamente.');
    contar(criadas, ip, 5, 'Limite de contas criadas a partir desta conexão atingido. Fale com a nossa equipe.', false);
    const cfg = await plataforma.lerConfig();
    if (!cfg.cadastro_aberto) throw new HttpError(403, 'O cadastro pelo site está temporariamente fechado. Fale com a nossa equipe.');

    const empresa = txt(b.empresa_nome), responsavel = txt(b.responsavel), telefone = txt(b.telefone);
    const email = txt(b.email)?.toLowerCase(), senha = String(b.senha || '');
    if (!empresa || empresa.length < 2) throw new HttpError(400, 'Informe o nome da empresa.');
    if (!responsavel) throw new HttpError(400, 'Informe o seu nome.');
    if (!telefone || telefone.replace(/\D/g, '').length < 10) throw new HttpError(400, 'Informe um telefone/WhatsApp com DDD.');
    if (!email || !EMAIL.test(email)) throw new HttpError(400, 'Informe um e-mail válido.');
    if (senha.length < 8) throw new HttpError(400, 'A senha deve ter pelo menos 8 caracteres.');
    if (b.aceite_termos !== true) throw new HttpError(400, 'É necessário aceitar o Termo de Uso para criar a conta.');
    const versaoTermos = (await plataforma.lerTermos()).versao;
    if (Number(b.termos_versao) !== versaoTermos) throw new HttpError(409, 'O Termo de Uso foi atualizado. Recarregue a página e leia a nova versão.');
    const documento = txt(b.documento);
    if (documento && !asaas.documentoValido(documento)) throw new HttpError(400, 'CPF ou CNPJ inválido.');
    if (await oneSistema('SELECT 1 x FROM usuarios WHERE lower(login) = ? OR lower(email) = ?', [email, email]))
      throw new HttpError(400, 'Este e-mail já possui cadastro. Use "Entrar" ou outro e-mail.');

    // Não escolhe plano no cadastro: o teste usa o plano mais completo, sem limites. O plano é escolhido ao assinar.
    const plano = await planos.maisCompleto();
    const dias = cfg.dias_teste;
    // O dia do cadastro conta como o 1º dia: com 7 dias, o último dia de uso é hoje + 6
    const vencimento = (await oneSistema('SELECT (?::date + ?::int)::text d', [today(), dias - 1])).d;
    const conta = await oneSistema(`INSERT INTO contas (nome, documento, responsavel, email, telefone, cidade, plano_id, plano_nome, vencimento,
        em_teste, ativo, interna, origem, termos_versao, termos_aceite_em, termos_ip)
      VALUES (?,?,?,?,?,?,?,?,?,1,1,0,'site',?,?,?) RETURNING id`,
    [empresa, documento, responsavel, email, telefone, txt(b.cidade), plano?.id ?? null, plano ? `${plano.nome} (teste grátis)` : 'Teste grátis', vencimento,
      versaoTermos, now(), String(req.ip || '').slice(0, 80)]);
    let usuario;
    try {
      const grupo = await prepararConta(conta.id);
      usuario = await oneSistema(`INSERT INTO usuarios (conta_id, nome, login, email, senha, grupo_permissao_id, ativo, termos_versao, ultimo_acesso)
        VALUES (?,?,?,?,?,?,1,?,?) RETURNING id`, [conta.id, responsavel, email, email, hashPassword(senha), grupo, versaoTermos, now()]);
      await querySistema('INSERT INTO termos_aceites (usuario_id, conta_id, nome, email, versao, ip, navegador) VALUES (?,?,?,?,?,?,?)',
        [usuario.id, conta.id, responsavel, email, versaoTermos, String(req.ip || '').slice(0, 80), String(req.headers['user-agent'] || '').slice(0, 300)]);
    } catch (e) {
      // Sem transação no driver: desfaz o que foi criado para não deixar conta sem usuário
      for (const t of ['termos_aceites', 'usuarios', 'categorias_os', 'grupos_permissao']) await querySistema(`DELETE FROM ${t} WHERE conta_id = ?`, [conta.id]).catch(() => {});
      await querySistema('DELETE FROM contas WHERE id = ?', [conta.id]).catch(() => {});
      throw e;
    }
    contar(criadas, ip, 999, '', true);
    await querySistema(`INSERT INTO logs (conta_id, data, usuario, acao, entidade, registro_id, detalhes) VALUES (?,?,?,?,?,?,?)`,
      [conta.id, now(), responsavel, 'Cadastro pelo site', 'Sistema', usuario.id, `Teste grátis de ${dias} dias`]);
    await criarSessao(req, res, usuario.id);
    res.status(201).json({ ok: true, vencimento });
  });

  // Webhook do Asaas. Responde 200 rápido; eventos repetidos são ignorados.
  // A conta Asaas é a mesma do LeandroLoc: cobranças de lá chegam aqui também e são ignoradas (não há fatura).
  let ultimoAlerta = 0;
  r.post('/asaas/webhook', async (req, res) => {
    const cfg = await asaas.lerConfig();
    if (!asaas.tokenConfere(req.headers['asaas-access-token'], cfg.webhookToken)) {
      if (Date.now() - ultimoAlerta > 60000) { ultimoAlerta = Date.now(); await asaas.auditar('webhook_token_invalido', null, { ip: req.ip, evento: req.body?.event }); }
      return res.status(401).json({ received: false });
    }
    const ev = req.body || {}, pagamento = ev.payment || {};
    if (!ev.id || !ev.event) return res.json({ received: true });
    const novo = await oneSistema('INSERT INTO asaas_eventos (id, evento, pagamento) VALUES (?,?,?) ON CONFLICT (id) DO NOTHING RETURNING id',
      [String(ev.id).slice(0, 80), String(ev.event).slice(0, 60), pagamento.id ? String(pagamento.id).slice(0, 40) : null]);
    if (!novo) return res.json({ received: true }); // já processado
    try {
      // O conteúdo do aviso não é usado como verdade: a cobrança é consultada direto na API do Asaas
      if (pagamento.id && String(ev.event).startsWith('PAYMENT_')) await asaas.sincronizarFatura(cfg, String(pagamento.id));
    } catch (err) {
      await querySistema('DELETE FROM asaas_eventos WHERE id = ?', [String(ev.id).slice(0, 80)]); // o Asaas reenvia
      throw err;
    }
    res.json({ received: true });
  });

  return r;
}

/* ---------- Pagamento (com login) ---------- */

// O que vai para o navegador. O Pix só é mostrado depois de conferido de novo (código, valor e recebedor).
async function faturaPublica(cfg, f, contaVenc) {
  const dados = { id: f.id, plano: f.plano_nome, meses: f.meses, valor: Number(f.valor), qtd_veiculos: f.qtd_veiculos ?? null,
    valor_veiculo: f.valor_veiculo == null ? null : Number(f.valor_veiculo), status: f.status, pago: !!f.liberado,
    liberado_ate: f.liberado_ate, vencimento: f.vencimento, conta_vencimento: contaVenc ?? null };
  if (!f.liberado && f.status === 'PENDING') {
    const seguro = await asaas.pixSeguro(cfg, f);
    if (seguro) Object.assign(dados, { pix_payload: seguro.payload, pix_imagem: seguro.imagem, pix_recebedor: seguro.recebedor, pix_expira: f.pix_expira });
    else dados.status = 'ERRO';
  }
  return dados;
}

function makeAssinatura() {
  const r = express.Router();

  r.get('/assinatura', async (req, res) => {
    const faturas = await querySistema(`SELECT id, plano_nome, valor, qtd_veiculos, valor_veiculo, status, liberado, liberado_ate, pago_em, created_at FROM faturas
      WHERE conta_id = ? ORDER BY id DESC LIMIT 12`, [req.user.conta_id]);
    // Veículos cadastrados: base da mensalidade (preço por veículo × veículos, respeitando o mínimo do plano)
    const v = await oneSistema('SELECT COUNT(*)::int n FROM veiculos WHERE conta_id = ?', [req.user.conta_id]);
    res.json({ conta: contaPublica(req.user), email: req.user.email, veiculos: v.n, faturas });
  });

  // Mensalidade de um plano (1 mês): preço por veículo × veículos cadastrados (no mínimo o mínimo do plano)
  r.post('/pagamento/pix', async (req, res) => {
    if (req.user.interna) throw new HttpError(400, 'A conta do dono do sistema não paga assinatura.');
    const cfg = await asaas.lerConfig();
    if (!asaas.pagamentoDisponivel(cfg)) throw new HttpError(503, 'O pagamento online ainda não está disponível. Fale com a nossa equipe.');
    const plano = await planos.buscar(req.body?.plano_id);
    if (!plano) throw new HttpError(400, 'Escolha um plano.');
    if (plano.sob_consulta) throw new HttpError(400, 'Este plano é sob consulta. Fale com a nossa equipe.');
    const contaId = req.user.conta_id;
    const qtd = (await oneSistema('SELECT COUNT(*)::int n FROM veiculos WHERE conta_id = ?', [contaId])).n;
    const cobrados = planos.veiculosCobrados(qtd, plano.minimo_veiculos);
    const valor = planos.mensalidade(plano.preco_veiculo, qtd, plano.minimo_veiculos);

    // Confere o CPF/CNPJ de quem paga (obrigatório no Asaas)
    let conta = await oneSistema('SELECT * FROM contas WHERE id = ?', [contaId]);
    const doc = txt(req.body?.documento);
    if (doc) {
      if (!asaas.documentoValido(doc)) throw new HttpError(400, 'CPF ou CNPJ inválido.');
      if (doc.replace(/\D/g, '') !== String(conta.documento || '').replace(/\D/g, ''))
        conta = await oneSistema('UPDATE contas SET documento = ?, asaas_cliente_id = NULL WHERE id = ? RETURNING *', [doc, contaId]);
    }
    if (!asaas.documentoValido(conta.documento)) {
      return res.status(400).json({ error: 'Informe o CPF ou CNPJ de quem vai pagar para gerar o Pix.', codigo: 'DOCUMENTO_NECESSARIO' });
    }

    // Reaproveita um Pix em aberto igual (mesmo plano e valor): evita cobranças repetidas
    const aberta = await oneSistema(`SELECT * FROM faturas WHERE conta_id = ? AND plano_id = ? AND ambiente = ? AND status = 'PENDING' AND liberado = 0
      AND pix_payload IS NOT NULL AND vencimento >= ? AND valor = ? ORDER BY id DESC LIMIT 1`, [contaId, plano.id, cfg.ambiente, today(), valor]);
    if (aberta) {
      const pub = await faturaPublica(cfg, aberta, conta.vencimento);
      if (pub.pix_payload) return res.json(pub);
    }
    const n = (await oneSistema(`SELECT COUNT(*)::int n FROM faturas WHERE conta_id = ? AND created_at > ?::timestamp - interval '1 hour'`, [contaId, now()])).n;
    if (n >= 10) throw new HttpError(429, 'Muitas cobranças geradas na última hora. Aguarde um pouco e tente de novo.');

    const clienteId = await asaas.garantirCliente(cfg, conta);
    const brl = n => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const fatura = await oneSistema(`INSERT INTO faturas (conta_id, plano_id, plano_nome, meses, valor, qtd_veiculos, valor_veiculo, ambiente, criado_por, descricao)
      VALUES (?,?,?,1,?,?,?,?,?,?) RETURNING *`,
    [contaId, plano.id, plano.nome, valor, cobrados, plano.preco_veiculo, cfg.ambiente, req.user.id,
      `MG-TRACK — plano ${plano.nome} (1 mês): ${cobrados} veículo(s) × R$ ${brl(plano.preco_veiculo)} — ${conta.nome}`]);
    let pronta;
    try { pronta = await asaas.gerarPix(cfg, fatura, clienteId); } catch (err) {
      await querySistema("UPDATE faturas SET status = 'ERRO' WHERE id = ?", [fatura.id]);
      throw err;
    }
    const pub = await faturaPublica(cfg, pronta, conta.vencimento);
    if (!pub.pix_payload) throw new HttpError(502, 'Não foi possível gerar o Pix com segurança agora. Tente novamente.');
    res.json(pub);
  });

  // Situação da cobrança. Se ainda estiver em aberto, confere no Asaas (no máximo a cada 10 s),
  // assim o acesso é liberado mesmo se o webhook atrasar ou não estiver configurado.
  r.get('/pagamento/faturas/:id', async (req, res) => {
    const id = parseInt(req.params.id, 10);
    let f = id && await oneSistema('SELECT * FROM faturas WHERE id = ? AND conta_id = ?', [id, req.user.conta_id]);
    if (!f) throw new HttpError(404, 'Cobrança não encontrada.');
    const cfg = await asaas.lerConfig();
    const recente = f.verificado_em && Date.now() - new Date(String(f.verificado_em).replace(' ', 'T') + '-03:00').getTime() < 10000;
    if (!f.liberado && f.asaas_id && !recente && !['ERRO', 'DELETED', 'REFUNDED', 'VALOR_DIVERGENTE'].includes(f.status)) {
      try { if (cfg.chave && cfg.ambiente === f.ambiente) f = (await asaas.sincronizarFatura(cfg, f.asaas_id)) || f; }
      catch (err) { console.warn('[asaas] consulta da fatura', f.id, err.message); }
    }
    const c = await oneSistema('SELECT vencimento FROM contas WHERE id = ?', [req.user.conta_id]);
    res.json(await faturaPublica(cfg, f, c?.vencimento));
  });

  return r;
}

module.exports = { makePublico, makeAssinatura };
