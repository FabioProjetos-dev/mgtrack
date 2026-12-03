// Portal do cliente (/cliente.html): o cliente da empresa vê só os próprios veículos e, se liberado, as próprias faturas.
// Login, sessão e cookie são separados dos usuários do sistema; não há nenhuma rota de gravação além da troca da própria senha.
const express = require('express');
const crypto = require('crypto');
const { query, one, oneSistema, querySistema, comConta, checkPassword, hashPassword, now, nowDate, fmtDateTime, TODAY } = require('./db');
const { HttpError } = require('./crud');
const { cookies, situacao } = require('./sessao');
const { CONN } = require('./dashboard');
const traccar = require('./traccar');

const HORAS = 12;
const cookie = (req, v, idade) => `cid=${v}; HttpOnly; SameSite=Strict; Path=/api/cliente; Max-Age=${idade}${req.secure ? '; Secure' : ''}`;
const ACESSO = `SELECT a.*, p.nome pessoa_nome, p.status pessoa_status, c.nome empresa, c.vencimento, c.em_teste, c.ativo conta_ativa, c.interna
  FROM acessos_cliente a JOIN pessoas p ON p.id = a.pessoa_id AND p.conta_id = a.conta_id JOIN contas c ON c.id = a.conta_id`;
const tentativas = new Map();

function makePortal() {
  const r = express.Router();

  r.post('/login', async (req, res) => {
    const login = String(req.body?.login || '').trim().toLowerCase(), senha = String(req.body?.senha || '');
    const chaves = [`ip:${req.ip}`, `login:${login}`], t = Date.now();
    if (tentativas.size > 5000) tentativas.clear();
    for (const k of chaves) { const a = tentativas.get(k); if (a && t - a.t > 15 * 60000) tentativas.delete(k); else if (a?.n >= 10) throw new HttpError(429, 'Muitas tentativas. Aguarde alguns minutos.'); }
    const digitos = login.replace(/[.\-/\s]/g, '');
    // O mesmo CPF pode ser cliente de mais de uma empresa: vale a que tiver esta senha
    const lista = login ? (await querySistema(`${ACESSO} WHERE a.ativo = 1 AND lower(a.login) IN (?, ?) ORDER BY a.id LIMIT 20`, [login, digitos])).filter(a => checkPassword(senha, a.senha)) : [];
    if (!lista.length) {
      for (const k of chaves) { const a = tentativas.get(k) || { n: 0, t }; a.n++; tentativas.set(k, a); }
      throw new HttpError(401, 'Login ou senha inválidos.');
    }
    const a = lista.length === 1 ? lista[0] : lista.find(x => x.conta_id === Number(req.body?.empresa));
    if (!a) return res.json({ empresas: lista.map(x => ({ id: x.conta_id, nome: x.empresa })) });
    if (situacao(a)) throw new HttpError(403, 'O acesso está indisponível. Fale com a empresa de rastreamento.');
    chaves.forEach(k => tentativas.delete(k));
    const token = crypto.randomBytes(32).toString('hex');
    await querySistema('INSERT INTO sessoes_cliente (token, acesso_id, expira) VALUES (?,?,?)', [token, a.id, fmtDateTime(new Date(nowDate().getTime() + HORAS * 3600000))]);
    await querySistema('DELETE FROM sessoes_cliente WHERE expira < ?', [now()]);
    await querySistema('UPDATE acessos_cliente SET ultimo_acesso = ? WHERE id = ?', [now(), a.id]);
    res.setHeader('Set-Cookie', cookie(req, token, HORAS * 3600));
    res.json({ ok: true });
  });

  r.use(async (req, res, next) => {
    const token = cookies(req).cid;
    const a = token && await oneSistema(`${ACESSO} JOIN sessoes_cliente s ON s.acesso_id = a.id WHERE s.token = ? AND s.expira > ? AND a.ativo = 1`, [token, now()]);
    if (!a) throw new HttpError(401, 'Entre novamente.');
    if (situacao(a)) throw new HttpError(403, 'O acesso está indisponível. Fale com a empresa de rastreamento.');
    req.acesso = a; req.tokenCliente = token;
    if (a.trocar_senha && !['/me', '/senha', '/logout'].includes(req.path)) throw new HttpError(403, 'Crie uma nova senha para continuar.');
    comConta(a.conta_id, next);
  });
  r.get('/me', (req, res) => { const a = req.acesso; res.json({ nome: a.nome, cliente: a.pessoa_nome, empresa: a.empresa, faturas: !!a.exibir_faturas, trocar_senha: !!a.trocar_senha }); });
  r.post('/logout', async (req, res) => {
    await querySistema('DELETE FROM sessoes_cliente WHERE token = ?', [req.tokenCliente]);
    res.setHeader('Set-Cookie', cookie(req, '', 0));
    res.json({ ok: true });
  });
  r.post('/senha', async (req, res) => {
    const { atual, nova } = req.body || {};
    if (!checkPassword(String(atual || ''), req.acesso.senha)) throw new HttpError(400, 'Senha atual incorreta.');
    if (String(nova || '').length < 8) throw new HttpError(400, 'A nova senha deve ter pelo menos 8 caracteres.');
    if (nova === atual) throw new HttpError(400, 'A nova senha deve ser diferente da atual.');
    await query('UPDATE acessos_cliente SET senha = ?, trocar_senha = 0 WHERE id = ? AND conta_id = ?', [hashPassword(String(nova)), req.acesso.id, req.acesso.conta_id]);
    await querySistema('DELETE FROM sessoes_cliente WHERE acesso_id = ? AND token <> ?', [req.acesso.id, req.tokenCliente]);
    res.json({ ok: true });
  });
  r.get('/veiculos', async (req, res) => {
    await traccar.syncIfStale();
    res.json(await query(`SELECT v.id, v.placa, v.marca, v.modelo, v.lat, v.lng, v.velocidade, v.ignicao, v.bloqueado, v.ultima_posicao, v.ultima_conexao, ${CONN} conexao
      FROM veiculos v WHERE v.pessoa_id = ? AND v.status = 'Ativo' ORDER BY v.placa`, [req.acesso.pessoa_id]));
  });
  r.get('/faturas', async (req, res) => {
    if (!req.acesso.exibir_faturas) throw new HttpError(403, 'Faturas não liberadas para este acesso.');
    res.json(await query(`SELECT r.descricao, r.valor, r.vencimento, r.data_pagamento, CASE WHEN r.status = 'Aberto' AND r.vencimento < ${TODAY} THEN 'Vencida' ELSE r.status END status,
        (SELECT c.linha_digitavel FROM cobrancas c WHERE c.conta_receber_id = r.id AND c.status = 'Pendente' ORDER BY c.id DESC LIMIT 1) codigo
      FROM contas_receber r WHERE r.pessoa_id = ? AND r.status <> 'Cancelado' ORDER BY (r.status = 'Pago'), CASE WHEN r.status <> 'Pago' THEN r.vencimento END, r.vencimento DESC LIMIT 60`, [req.acesso.pessoa_id]));
  });
  r.use((req, res) => res.status(404).json({ error: 'Rota não encontrada' }));
  return r;
}

module.exports = { makePortal };
