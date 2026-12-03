// Sessões por cookie HttpOnly (usadas pelo login e pelo cadastro pelo site)
const crypto = require('crypto');
const { querySistema, oneSistema, now, fmtDateTime, nowDate, today } = require('./db');

const SESSION_H = 12;
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').filter(c => c.includes('=')).map(c => {
  const i = c.indexOf('='); return [c.slice(0, i).trim(), decodeURIComponent(c.slice(i + 1).trim())];
}));
const cookie = (req, value, maxAge) => `sid=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${req.secure ? '; Secure' : ''}`;

async function criarSessao(req, res, usuarioId) {
  const token = crypto.randomBytes(32).toString('hex');
  await querySistema('INSERT INTO sessoes (token, usuario_id, expira) VALUES (?,?,?)', [token, usuarioId, fmtDateTime(new Date(nowDate().getTime() + SESSION_H * 3600000))]);
  await querySistema('DELETE FROM sessoes WHERE expira < ?', [now()]);
  res.setHeader('Set-Cookie', cookie(req, token, SESSION_H * 3600));
  return token;
}
function encerrarSessao(req, res) { res.setHeader('Set-Cookie', cookie(req, '', 0)); }

// Usuário da sessão com os dados da conta (empresa) dele
function usuarioDaSessao(token) {
  return oneSistema(`SELECT u.id, u.nome, u.login, u.email, u.conta_id, (u.gestor = 1 AND c.interna = 1) gestor, u.termos_versao, c.nome conta_nome, c.vencimento, c.em_teste, c.ativo conta_ativa,
      c.interna, c.plano_id, c.plano_nome, c.limite_veiculos, c.limite_usuarios,
      (SELECT l.atualizado_em FROM contas_logo l WHERE l.conta_id = c.id) logo_em
    FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id JOIN contas c ON c.id = u.conta_id
    WHERE s.token = ? AND s.expira > ? AND u.ativo = 1`, [token, now()]);
}

const dataBR = d => String(d).split('-').reverse().join('/');
// Situação de acesso da conta: null = liberada; senão { codigo, mensagem } (o usuário só acessa a tela de planos)
function situacao(c) {
  if (c.interna) return null;
  if (!c.conta_ativa) return { codigo: 'CONTA_SUSPENSA', mensagem: 'O acesso da sua empresa está suspenso. Fale com o suporte.' };
  if (c.vencimento && c.vencimento < today()) {
    return c.em_teste
      ? { codigo: 'TESTE_ENCERRADO', mensagem: `O teste grátis terminou em ${dataBR(c.vencimento)}. Escolha um plano para continuar.` }
      : { codigo: 'ASSINATURA_VENCIDA', mensagem: `A assinatura venceu em ${dataBR(c.vencimento)}. Escolha um plano para renovar.` };
  }
  return null;
}
// Dias de uso que ainda restam (contando hoje); null para a conta do dono
function diasRestantes(c) {
  if (c.interna || !c.vencimento) return null;
  const [a, m, d] = c.vencimento.split('-').map(Number), [ha, hm, hd] = today().split('-').map(Number);
  return Math.round((Date.UTC(a, m - 1, d) - Date.UTC(ha, hm - 1, hd)) / 86400000) + 1;
}

// O que vai para o navegador sobre a conta
const contaPublica = u => ({
  nome: u.conta_nome, interna: !!u.interna, plano_id: u.plano_id, plano_nome: u.plano_nome, vencimento: u.vencimento,
  em_teste: !!u.em_teste, dias_restantes: diasRestantes(u), limite_veiculos: u.limite_veiculos, limite_usuarios: u.limite_usuarios,
  bloqueio: situacao(u), logo: u.logo_em ? String(u.logo_em) : null,
});

module.exports = { cookies, criarSessao, encerrarSessao, usuarioDaSessao, situacao, contaPublica };
