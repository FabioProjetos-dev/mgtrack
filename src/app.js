// Aplicação Express (usada pelo servidor local e pela função serverless da Vercel)
const express = require('express');
const path = require('path');
const { query, one, oneSistema, querySistema, ready, checkPassword, hashPassword, comConta, now } = require('./db');
const { makeCrud, HttpError, log } = require('./crud');
const site = require('./site');
const { makeContratos, makeAssinarPublico } = require('./contratos');
const { makeDashboard } = require('./dashboard');
const { makeReports } = require('./reports');
const { makeIntegration } = require('./integration');
const traccar = require('./traccar');
const { cookies, criarSessao, encerrarSessao, usuarioDaSessao, situacao, contaPublica } = require('./sessao');
const { makePublico, makeAssinatura } = require('./assinatura');
const { makeGestor } = require('./gestor');
const { makeLeandroloc, makeLeandrolocPublico } = require('./leandroloc');
const { makeContaAsaas } = require('./conta-asaas');
const plataforma = require('./plataforma');
const { makeRegras } = require('./regras');
const { makePortal } = require('./portal');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));

// Garante esquema e usuário inicial antes de qualquer chamada à API
app.use('/api', async (req, res, next) => {
  try { await ready(); next(); } catch (e) {
    console.error('[banco]', e);
    // Mostra o motivo da falha de conexão/inicialização do banco (sem expor a URL de conexão)
    const err = new Error(e.status ? e.message : `Falha ao conectar no banco de dados: ${e.message}`);
    err.status = 503;
    next(err);
  }
});

// Limite simples de tentativas de login por IP (por instância)
const attempts = new Map();
app.post('/api/login', async (req, res) => {
  const ip = req.ip || 'x', t = Date.now();
  const a = attempts.get(ip) || { n: 0, t };
  if (t - a.t > 15 * 60000) { a.n = 0; a.t = t; }
  if (a.n >= 10) throw new HttpError(429, 'Muitas tentativas. Aguarde alguns minutos.');
  const { login, senha } = req.body || {};
  // Login pelo nome de usuário ou, para contas criadas pelo site, pelo e-mail (sem diferenciar maiúsculas)
  const u = await oneSistema('SELECT * FROM usuarios WHERE lower(login) = lower(?) AND ativo = 1 ORDER BY id LIMIT 1', [String(login || '').trim()]);
  if (!u || !checkPassword(String(senha || ''), u.senha)) { a.n++; attempts.set(ip, a); throw new HttpError(401, 'Usuário ou senha inválidos'); }
  attempts.delete(ip);
  await criarSessao(req, res, u.id);
  await oneSistema('UPDATE usuarios SET ultimo_acesso = ? WHERE id = ? RETURNING id', [now(), u.id]);
  await comConta(u.conta_id, () => log(u, 'Login', 'Sistema', u.id, null));
  res.json({ ok: true });
});

// Site público (planos, cadastro, termo) e webhook do Asaas — sem login
app.use('/api', makePublico());

// LeandroLoc busca os km dos veículos (autenticado pela chave da conta)
app.use('/api/integracao/leandroloc', makeLeandrolocPublico());

// Integração com rastreadores (autenticada por token próprio, não por sessão)
app.use('/api/integracao', makeIntegration());

// Portal do cliente (login próprio, só leitura dos dados da pessoa)
app.use('/api/cliente', makePortal());
// Assinatura do contrato pelo celular (link de uso único, sem login)
app.use('/api/assinar', makeAssinarPublico());

// Sessão: identifica o usuário e a conta dele. Daqui em diante tudo roda no contexto da conta
// (as consultas só enxergam os dados dela — ver db.js). Com o teste encerrado ou a assinatura vencida,
// só ficam liberadas as rotas para ver a situação e pagar.
const LIVRES_BLOQUEADO = /^\/(me|logout|assinatura|pagamento)(\/|$)/;
app.use('/api', async (req, res, next) => {
  const token = cookies(req).sid;
  const s = token && await usuarioDaSessao(token);
  if (!s) return res.status(401).json({ error: 'Sessão expirada. Faça login novamente.' });
  req.user = s; req.token = token;
  const bloqueio = situacao(s);
  if (bloqueio && !LIVRES_BLOQUEADO.test(req.path)) return res.status(402).json({ error: bloqueio.mensagem, codigo: bloqueio.codigo });
  // Usuários das empresas clientes precisam aceitar a versão vigente do Termo de Uso (o dono não)
  if (!s.interna) {
    const versao = (await plataforma.lerTermos()).versao;
    s.termos_pendentes = (s.termos_versao || 0) < versao;
    s.termos_vigente = versao;
    if (s.termos_pendentes && !LIVRES_BLOQUEADO.test(req.path)) return res.status(403).json({ error: 'Leia e aceite o Termo de Uso para continuar.', codigo: 'TERMOS_PENDENTES' });
  }
  comConta(s.conta_id, next);
});

app.post('/api/logout', async (req, res) => {
  await query('DELETE FROM sessoes WHERE token = ?', [req.token]);
  encerrarSessao(req, res);
  res.json({ ok: true });
});
app.get('/api/me', (req, res) => res.json({ id: req.user.id, nome: req.user.nome, login: req.user.login, email: req.user.email,
  gestor: !!req.user.gestor, termos_pendentes: !!req.user.termos_pendentes, conta: contaPublica(req.user) }));
// Aceite do Termo de Uso (nova versão publicada no painel do gestor)
app.post('/api/me/termos', async (req, res) => {
  const versao = (await plataforma.lerTermos()).versao;
  if (Number(req.body?.versao) !== versao) throw new HttpError(409, 'O Termo de Uso foi atualizado. Recarregue a página e leia a nova versão.');
  await querySistema('UPDATE usuarios SET termos_versao = ? WHERE id = ?', [versao, req.user.id]);
  await querySistema('INSERT INTO termos_aceites (usuario_id, conta_id, nome, email, versao, ip, navegador) VALUES (?,?,?,?,?,?,?)',
    [req.user.id, req.user.conta_id, req.user.nome, req.user.email || req.user.login, versao, String(req.ip || '').slice(0, 80), String(req.headers['user-agent'] || '').slice(0, 300)]);
  res.json({ ok: true });
});
// Painel do gestor (dono do MG-TRACK): empresas clientes, planos, pagamentos, site, termo e administradores
app.use('/api/gestor', makeGestor());
app.use('/api', makeAssinatura());
app.put('/api/me', async (req, res) => {
  const { nome, email, senha_atual, senha_nova } = req.body || {};
  if (!String(nome || '').trim()) throw new HttpError(400, 'Informe o nome');
  if (senha_nova) {
    const u = await one('SELECT senha FROM usuarios WHERE id = ?', [req.user.id]);
    if (!checkPassword(String(senha_atual || ''), u.senha)) throw new HttpError(400, 'Senha atual incorreta');
    if (String(senha_nova).length < 6) throw new HttpError(400, 'A nova senha deve ter ao menos 6 caracteres');
    await query('UPDATE usuarios SET senha = ? WHERE id = ? AND conta_id = ?', [hashPassword(String(senha_nova)), req.user.id, req.user.conta_id]);
  }
  await query('UPDATE usuarios SET nome = ?, email = ? WHERE id = ? AND conta_id = ?', [String(nome).trim(), email || null, req.user.id, req.user.conta_id]);
  res.json({ ok: true });
});

// Nome e logo da empresa (aparecem no menu lateral). Qualquer usuário da empresa altera; o gestor usa a marca MG-TRACK.
const LOGO_MAX = 1024 * 1024;
app.get('/api/conta/logo', async (req, res) => {
  const l = await oneSistema('SELECT mime, dados FROM contas_logo WHERE conta_id = ?', [req.user.conta_id]);
  if (!l) throw new HttpError(404, 'Sem logo.');
  res.set({ 'Content-Type': l.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000' });
  res.send(Buffer.from(l.dados));
});
app.put('/api/conta/logo', express.raw({ type: () => true, limit: LOGO_MAX }), async (req, res) => {
  const dados = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), mime = site.detectarMime(dados);
  if (!['image/png', 'image/jpeg'].includes(mime)) throw new HttpError(400, 'Envie uma imagem PNG ou JPEG.');
  await querySistema(`INSERT INTO contas_logo (conta_id, mime, dados, atualizado_em) VALUES (?,?,?,?)
    ON CONFLICT (conta_id) DO UPDATE SET mime = EXCLUDED.mime, dados = EXCLUDED.dados, atualizado_em = EXCLUDED.atualizado_em`, [req.user.conta_id, mime, dados, now()]);
  res.json({ ok: true });
});
app.delete('/api/conta/logo', async (req, res) => {
  await querySistema('DELETE FROM contas_logo WHERE conta_id = ?', [req.user.conta_id]);
  res.json({ ok: true });
});
app.put('/api/conta/nome', async (req, res) => {
  const nome = String(req.body?.nome || '').trim().slice(0, 120);
  if (!nome) throw new HttpError(400, 'Informe o nome da empresa.');
  if (req.user.gestor) throw new HttpError(403, 'O nome da conta do gestor é alterado no painel.');
  await querySistema('UPDATE contas SET nome = ? WHERE id = ?', [nome, req.user.conta_id]);
  res.json({ ok: true });
});

// Posições do Traccar: atualiza os veículos (no máximo a cada 15 s) antes das telas que mostram posição/conexão
const SYNC_PATHS = /^\/(monitor|header|dashboard\/gestao|dashboard\/operacao|e\/veiculos)(\/|$)/;
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' && SYNC_PATHS.test(req.path)) traccar.syncIfStale().then(() => next());
  else next();
});
// O servidor Traccar é um só para todas as contas: totais gerais só aparecem para a conta do dono
app.get('/api/traccar/status', async (req, res) => {
  const st = await traccar.status();
  if (!req.user.interna) { delete st.dispositivos; delete st.veiculos_atualizados; }
  res.json(st);
});

app.use('/api', makeLeandroloc());
// Banco do financeiro vinculado a uma conta Asaas (saldo e extrato automáticos)
app.use('/api', makeContaAsaas());
app.use('/api', makeContratos());
app.use('/api', makeRegras());
app.use('/api', makeCrud());
app.use('/api', makeDashboard());
app.use('/api', makeReports());
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada' }));

// Em produção na Vercel os estáticos de public/ são servidos pela CDN; localmente, pelo Express.
app.use(express.static(path.join(__dirname, '..', 'public')));

app.use((err, req, res, next) => {
  // Valor único repetido (ex.: IMEI já cadastrado em qualquer conta, login já usado)
  if (err.code === '23505') { err.status = 409; err.message = 'Já existe um cadastro com este valor (ex.: IMEI ou login já usado).'; }
  if (err.type === 'entity.too.large') err.message = req.path === '/api/conta/logo' ? 'Logo grande demais (máximo de 1 MB).' : 'Arquivo ou envio grande demais (máximo de 3 MB por arquivo).';
  const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
  if (status >= 500) console.error(err);
  // Erros inesperados (sem status definido) não expõem detalhes; os tratados mostram sua mensagem
  res.status(status).json({ error: err.status || status < 500 ? err.message : 'Erro interno do servidor' });
});

module.exports = app;
