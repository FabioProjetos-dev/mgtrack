// Integração com a Gestão Locadora (projeto LeandroLoc). Cada conta cola aqui a chave gerada na empresa dela na locadora.
// O sistema da locadora em si abre dentro do MG-TRACK (public/js/locadora.js), com o login de cada usuário.
// A mesma chave autentica os dois sentidos:
//  - daqui → LeandroLoc: GET {leandroloc_url}/api/integracao/mgtrack/painel (só para conferir a chave ao conectar)
//  - LeandroLoc → aqui:  GET /api/integracao/leandroloc/veiculos (km de cada veículo, ligados pela placa)
//                        /api/integracao/leandroloc/frota (posições, cadastro, rastreador e bloqueio: leandroloc-frota.js)
// O endereço do LeandroLoc é definido só no painel do gestor (o servidor não chama endereço escolhido por cliente).
const express = require('express');
const crypto = require('crypto');
const { query, querySistema, oneSistema, now, comConta } = require('./db');
const { HttpError } = require('./crud');
const asaas = require('./asaas');
const plataforma = require('./plataforma');
const traccar = require('./traccar');
const { situacao } = require('./sessao');
const { makeFrota } = require('./leandroloc-frota');

const hash = chave => crypto.createHash('sha256').update(chave).digest('hex');
const config = conta => oneSistema('SELECT * FROM leandroloc_config WHERE conta_id = ?', [conta]);

async function buscarPainel(chave, rota = 'painel') {
  const { leandroloc_url: base } = await plataforma.lerConfig();
  if (!base) throw new HttpError(400, 'O endereço da Gestão Locadora ainda não foi definido pelo suporte do MG-TRACK.');
  let r;
  try {
    r = await fetch(base + '/api/integracao/mgtrack/' + rota, {
      headers: { Authorization: 'Bearer ' + chave, Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    throw new HttpError(502, e.name === 'TimeoutError' ? 'A Gestão Locadora demorou demais para responder.' : 'Não foi possível conectar à Gestão Locadora.');
  }
  const j = await r.json().catch(() => null);
  // O status nunca é repassado: 401/402 aqui encerrariam a sessão do MG-TRACK
  if (!r.ok || !j?.sucesso || !j.dados) {
    throw new HttpError(502, j?.mensagem || `Resposta inválida da Gestão Locadora (HTTP ${r.status}). Confira o endereço configurado.`);
  }
  return j;
}

// Painel do gestor: só o endereço, para abrir o painel da plataforma da locadora dentro do MG-TRACK (montado em /api/gestor).
function makeLeandrolocGestor() {
  const r = express.Router();
  r.get('/', async (req, res) => res.json({ url: (await plataforma.lerConfig()).leandroloc_url || '' }));
  return r;
}

// Rotas do usuário logado
function makeLeandroloc() {
  const r = express.Router();

  // Endereço da Gestão Locadora (aberta dentro do dashboard) e a empresa ligada pela chave, se houver
  r.get('/leandroloc/status', async (req, res) => {
    const c = await config(req.user.conta_id);
    res.json({ url: (await plataforma.lerConfig()).leandroloc_url || '', conectado: !!c, empresa: c?.empresa_nome || null });
  });

  r.post('/leandroloc/conectar', async (req, res) => {
    const chave = String(req.body?.chave || '').trim();
    if (!/^glmg_[\w-]{20,100}$/.test(chave)) throw new HttpError(400, 'Cole a chave inteira, gerada na Gestão Locadora em Configurações → Rastreamento — MG-TRACK (começa com "glmg_").');
    const p = await buscarPainel(chave);
    const outra = await oneSistema('SELECT conta_id FROM leandroloc_config WHERE chave_hash = ? AND conta_id <> ?', [hash(chave), req.user.conta_id]);
    if (outra) throw new HttpError(409, 'Esta chave já está em uso em outra conta do MG-TRACK. Gere uma nova na Gestão Locadora.');
    await querySistema(`INSERT INTO leandroloc_config (conta_id, chave_cifrada, chave_hash, empresa_nome, conectado_em) VALUES (?,?,?,?,?)
      ON CONFLICT (conta_id) DO UPDATE SET chave_cifrada = EXCLUDED.chave_cifrada, chave_hash = EXCLUDED.chave_hash,
        empresa_nome = EXCLUDED.empresa_nome, conectado_em = EXCLUDED.conectado_em`,
      [req.user.conta_id, asaas.cifrar(chave), hash(chave), String(p.empresa || '').slice(0, 200), now()]);
    await asaas.auditar('leandroloc_conectado', req.user.conta_id, { empresa: p.empresa }, req);
    res.json({ ok: true, empresa: p.empresa });
  });

  r.delete('/leandroloc/conectar', async (req, res) => {
    await querySistema('DELETE FROM leandroloc_config WHERE conta_id = ?', [req.user.conta_id]);
    await asaas.auditar('leandroloc_desconectado', req.user.conta_id, null, req);
    res.json({ ok: true });
  });

  return r;
}

// Rota chamada pelo servidor do LeandroLoc (sem sessão; a chave define a conta)
function makeLeandrolocPublico() {
  const r = express.Router();
  // A chave define a conta; daqui em diante tudo roda no contexto dela, como numa sessão
  r.use(async (req, res, next) => {
    const chave = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const c = chave && await oneSistema(`SELECT c.id, c.ativo conta_ativa, c.interna, c.vencimento, c.em_teste, c.limite_veiculos
      FROM leandroloc_config l JOIN contas c ON c.id = l.conta_id WHERE l.chave_hash = ?`, [hash(chave)]);
    if (!c) throw new HttpError(401, 'Chave ainda não conectada. Cole-a no Dashboard de Gestão (opção Gestão Locadora).');
    if (situacao(c)) throw new HttpError(403, 'O acesso desta conta está suspenso ou vencido.');
    // Quem fez a ação na Gestão Locadora, para os registros de comandos e logs
    let nome = '';
    try { nome = decodeURIComponent(String(req.headers['x-usuario'] || '')).trim().slice(0, 80); } catch { /* cabeçalho malformado */ }
    req.conta = c.id;
    req.user = { nome: nome ? `${nome} (Gestão Locadora)` : 'Gestão Locadora', conta_id: c.id, limite_veiculos: c.limite_veiculos };
    comConta(c.id, next);
  });
  r.use('/frota', makeFrota());
  r.get('/veiculos', async (req, res) => {
    await traccar.syncIfStale();
    // km: distância total calculada pelo Traccar; só vale se foi lida do rastreador que está hoje no veículo
    const veiculos = await query(`SELECT regexp_replace(upper(v.placa), '[^A-Z0-9]', '', 'g') placa,
        e.imei "ref", v.km_gps km, v.km_gps_em em
      FROM veiculos v JOIN equipamentos e ON e.id = v.equipamento_id
      WHERE v.placa IS NOT NULL AND v.km_gps IS NOT NULL AND v.km_gps_imei = e.imei`);
    res.json({ veiculos });
  });
  return r;
}

module.exports = { makeLeandrolocGestor, makeLeandroloc, makeLeandrolocPublico };
