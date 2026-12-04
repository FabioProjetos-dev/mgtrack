// Painel do gestor (dono do MG-TRACK) — mesmas funções do painel da plataforma do Gestão Locadora (LeandroLoc):
// empresas clientes e seus usuários, planos, pagamentos (Asaas), termo de uso e aceites, textos/cores/imagens do site,
// administradores do painel e configurações. Acesso: usuários da conta do dono com gestor = 1.
// Não mostra os dados operacionais das empresas (veículos, clientes, financeiro), só contagens.
// Tudo aqui é consulta de sistema (querySistema), com ids conferidos.
const express = require('express');
const { querySistema, oneSistema, prepararConta, contaDono, hashPassword, checkPassword, today, now, TODAY, TENANT } = require('./db');
const { HttpError } = require('./crud');
const asaas = require('./asaas');
const planos = require('./planos');
const plataforma = require('./plataforma');
const site = require('./site');
const { makeLeandrolocGestor } = require('./leandroloc');
const { makeFinanceiroGestor } = require('./financeiro-gestor');

const txt = v => { const s = String(v ?? '').trim(); return s || null; };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const idParam = v => { const n = parseInt(v, 10); if (!n) throw new HttpError(400, 'ID inválido.'); return n; };
const bool = v => v === true || v === 1 || v === '1' || v === 'true' || v === 'on';

// Lê só os campos enviados, convertendo pelo tipo: text | int | num | date | bool
function limpar(body, campos) {
  const d = {};
  for (const [k, tipo] of Object.entries(campos)) {
    if (!(k in (body || {}))) continue;
    const v = body[k];
    if (v === '' || v === null || v === undefined) { d[k] = tipo === 'bool' ? 0 : null; continue; }
    if (tipo === 'int') { const n = parseInt(v, 10); if (!Number.isFinite(n) || n < 0) throw new HttpError(400, `Valor inválido em ${k}.`); d[k] = n; }
    else if (tipo === 'num') { const n = Number(String(v).replace(',', '.')); if (!Number.isFinite(n) || n < 0) throw new HttpError(400, `Valor inválido em ${k}.`); d[k] = Math.round(n * 100) / 100; }
    else if (tipo === 'date') { if (!DATA.test(String(v))) throw new HttpError(400, `Data inválida em ${k}.`); d[k] = String(v); }
    else if (tipo === 'bool') d[k] = bool(v) ? 1 : 0;
    else d[k] = String(v).trim().slice(0, 2000);
  }
  return d;
}
const sets = d => Object.keys(d).map(k => `${k} = ?`).join(', ');

async function grupoAdministradores(contaId) {
  const g = await oneSistema(`SELECT id FROM grupos_permissao WHERE conta_id = ? ORDER BY (nome = 'Administradores') DESC, id LIMIT 1`, [contaId]);
  return g?.id ?? null;
}
async function loginLivre(login, exceto = 0) {
  if (await oneSistema('SELECT 1 x FROM usuarios WHERE lower(login) = lower(?) AND id <> ?', [login, exceto])) throw new HttpError(400, 'Este login/e-mail já está em uso.');
}

function makeGestor() {
  const r = express.Router();
  r.use((req, res, next) => {
    if (!req.user?.gestor) throw new HttpError(403, 'Acesso restrito ao gestor do sistema.');
    next();
  });

  // Financeiro próprio do gestor (contas a receber/pagar, caixa e bancos, categorias, fornecedores)
  r.use('/financeiro', makeFinanceiroGestor());
  r.use('/leandroloc', makeLeandrolocGestor());

  /* ---------- Resumo ---------- */

  // Mensalidade de uma conta: valor por veículo × maior entre veículos cadastrados e o mínimo (contas antigas: valor mensal fixo)
  const MENSALIDADE = a => `CASE WHEN ${a}.valor_veiculo IS NOT NULL THEN ROUND(${a}.valor_veiculo * GREATEST(
      (SELECT COUNT(*) FROM veiculos v WHERE v.conta_id = ${a}.id), COALESCE(${a}.minimo_veiculos, 0), 1), 2) ELSE ${a}.valor_mensal END`;

  r.get('/resumo', async (req, res) => {
    const hj = today();
    const s = await oneSistema(`SELECT COUNT(*)::int total,
        COUNT(*) FILTER (WHERE ativo = 1 AND (vencimento IS NULL OR vencimento >= ?))::int ativas,
        COUNT(*) FILTER (WHERE ativo = 1 AND em_teste = 1 AND (vencimento IS NULL OR vencimento >= ?))::int em_teste,
        COUNT(*) FILTER (WHERE ativo = 0)::int bloqueadas,
        COUNT(*) FILTER (WHERE ativo = 1 AND vencimento < ?)::int vencidas,
        COUNT(*) FILTER (WHERE ativo = 1 AND vencimento BETWEEN ? AND ?::date + 7)::int vencendo,
        COALESCE(SUM(${MENSALIDADE('contas')}) FILTER (WHERE ativo = 1 AND em_teste = 0 AND (vencimento IS NULL OR vencimento >= ?)), 0) receita_mensal
      FROM contas WHERE interna = 0`, [hj, hj, hj, hj, hj, hj]);
    const u = await oneSistema('SELECT COUNT(*)::int n FROM usuarios u JOIN contas c ON c.id = u.conta_id WHERE c.interna = 0 AND u.ativo = 1');
    res.json({ ...s, usuarios: u.n });
  });

  /* ---------- Empresas clientes (contas) ---------- */

  const CAMPOS_CONTA = {
    nome: 'text', documento: 'text', responsavel: 'text', email: 'text', telefone: 'text', cidade: 'text',
    plano_id: 'int', plano_nome: 'text', valor_mensal: 'num', valor_veiculo: 'num', minimo_veiculos: 'int', vencimento: 'date', limite_veiculos: 'int', limite_usuarios: 'int',
    ativo: 'bool', em_teste: 'bool', observacoes: 'text',
  };
  const SELECT_CONTAS = `SELECT c.*,
      (SELECT COUNT(*)::int FROM usuarios u WHERE u.conta_id = c.id AND u.ativo = 1) qtd_usuarios,
      (SELECT COUNT(*)::int FROM veiculos v WHERE v.conta_id = c.id) qtd_veiculos,
      ${MENSALIDADE('c')} mensalidade,
      (SELECT COUNT(*)::int FROM contratos k WHERE k.conta_id = c.id AND k.status = 'Ativo') contratos_ativos,
      (SELECT MAX(u.ultimo_acesso) FROM usuarios u WHERE u.conta_id = c.id) ultimo_acesso,
      (SELECT COUNT(*)::int FROM usuarios u WHERE u.conta_id = c.id AND u.ativo = 1 AND COALESCE(u.termos_versao, 0) < ?) termos_pendentes
    FROM contas c`;
  const semSegredos = c => { if (c) { delete c.asaas_cliente_id; } return c; };

  r.get('/contas', async (req, res) => {
    const versao = (await plataforma.lerTermos()).versao;
    res.json((await querySistema(`${SELECT_CONTAS} WHERE c.interna = 0 ORDER BY c.nome`, [versao])).map(semSegredos));
  });

  r.get('/contas/:id', async (req, res) => {
    const versao = (await plataforma.lerTermos()).versao;
    const c = await oneSistema(`${SELECT_CONTAS} WHERE c.id = ? AND c.interna = 0`, [versao, idParam(req.params.id)]);
    if (!c) throw new HttpError(404, 'Empresa não encontrada.');
    res.json(semSegredos(c));
  });

  // Plano escolhido no formulário: preenche nome e limites (os campos enviados explicitamente prevalecem)
  async function aplicarPlano(d, body) {
    if (!d.plano_id) return;
    const p = await planos.buscar(d.plano_id);
    if (!p) throw new HttpError(400, 'Plano não encontrado.');
    if (!('plano_nome' in d) || !d.plano_nome) d.plano_nome = p.nome;
    if (!('valor_veiculo' in body)) d.valor_veiculo = p.preco_veiculo;
    if (!('minimo_veiculos' in body)) d.minimo_veiculos = p.minimo_veiculos || null;
    if (!('limite_veiculos' in body)) d.limite_veiculos = p.limite_veiculos;
    if (!('limite_usuarios' in body)) d.limite_usuarios = p.limite_usuarios;
  }

  // Cria a empresa, os dados padrão e o primeiro administrador
  r.post('/contas', async (req, res) => {
    const d = limpar(req.body, CAMPOS_CONTA);
    if (!d.nome) throw new HttpError(400, 'Informe o nome da empresa.');
    if (d.documento && !asaas.documentoValido(d.documento)) throw new HttpError(400, 'CPF ou CNPJ inválido.');
    const adm = { nome: txt(req.body.admin_nome), login: txt(req.body.admin_email)?.toLowerCase(), senha: String(req.body.admin_senha || '') };
    if (!adm.nome || !adm.login || !adm.senha) throw new HttpError(400, 'Informe nome, e-mail e senha do administrador da empresa.');
    if (!EMAIL.test(adm.login)) throw new HttpError(400, 'Informe um e-mail válido para o administrador.');
    if (adm.senha.length < 6) throw new HttpError(400, 'A senha deve ter pelo menos 6 caracteres.');
    await loginLivre(adm.login);
    await aplicarPlano(d, req.body);
    if (d.ativo === undefined) d.ativo = 1;
    d.origem = 'painel';
    const ch = Object.keys(d);
    const conta = await oneSistema(`INSERT INTO contas (${ch.join(',')}) VALUES (${ch.map(() => '?').join(',')}) RETURNING *`, ch.map(k => d[k]));
    try {
      const grupo = await prepararConta(conta.id);
      await querySistema('INSERT INTO usuarios (conta_id, nome, login, email, senha, grupo_permissao_id, ativo) VALUES (?,?,?,?,?,?,1)',
        [conta.id, adm.nome, adm.login, adm.login, hashPassword(adm.senha), grupo]);
    } catch (e) {
      for (const t of ['usuarios', 'categorias_os', 'grupos_permissao']) await querySistema(`DELETE FROM ${t} WHERE conta_id = ?`, [conta.id]).catch(() => {});
      await querySistema('DELETE FROM contas WHERE id = ?', [conta.id]).catch(() => {});
      throw e;
    }
    await asaas.auditar('conta_criada', conta.id, { nome: conta.nome, admin: adm.login }, req);
    res.status(201).json(semSegredos(conta));
  });

  r.put('/contas/:id', async (req, res) => {
    const id = idParam(req.params.id);
    const d = limpar(req.body, CAMPOS_CONTA);
    if ('nome' in d && !d.nome) throw new HttpError(400, 'Informe o nome da empresa.');
    if (d.documento && !asaas.documentoValido(d.documento)) throw new HttpError(400, 'CPF ou CNPJ inválido.');
    await aplicarPlano(d, req.body);
    if (!Object.keys(d).length) throw new HttpError(400, 'Nenhum dado enviado.');
    const c = await oneSistema(`UPDATE contas SET ${sets(d)} WHERE id = ? AND interna = 0 RETURNING *`, [...Object.values(d), id]);
    if (!c) throw new HttpError(404, 'Empresa não encontrada.');
    if ('ativo' in d) await asaas.auditar(d.ativo ? 'conta_liberada' : 'conta_bloqueada', id, { nome: c.nome }, req);
    res.json(semSegredos(c));
  });

  // Estende o vencimento a partir da data maior entre hoje e o vencimento atual (e encerra o teste)
  r.post('/contas/:id/renovar', async (req, res) => {
    const id = idParam(req.params.id);
    const meses = parseInt(req.body?.meses, 10) || 1;
    if (meses < 1 || meses > 60) throw new HttpError(400, 'Quantidade de meses inválida.');
    const c = await oneSistema(`UPDATE contas SET vencimento = (GREATEST(COALESCE(vencimento, ${TODAY}), ${TODAY}) + make_interval(months => ?::int))::date,
        ativo = 1, em_teste = 0 WHERE id = ? AND interna = 0 RETURNING *`, [meses, id]);
    if (!c) throw new HttpError(404, 'Empresa não encontrada.');
    await asaas.auditar('renovacao_manual', id, { meses, ate: c.vencimento }, req);
    res.json(semSegredos(c));
  });

  // Exclui a empresa e TODOS os seus dados (exige digitar o nome)
  r.delete('/contas/:id', async (req, res) => {
    const id = idParam(req.params.id);
    const c = await oneSistema('SELECT * FROM contas WHERE id = ? AND interna = 0', [id]);
    if (!c) throw new HttpError(404, 'Empresa não encontrada.');
    if (txt(req.query.confirmacao) !== c.nome) throw new HttpError(400, 'Digite o nome exato da empresa para confirmar a exclusão.');
    await querySistema('DELETE FROM sessoes WHERE usuario_id IN (SELECT id FROM usuarios WHERE conta_id = ?)', [id]);
    for (const t of [...TENANT, 'faturas', 'termos_aceites', 'leandroloc_config', 'contas_logo']) await querySistema(`DELETE FROM ${t} WHERE conta_id = ?`, [id]);
    await querySistema('DELETE FROM contas WHERE id = ?', [id]);
    await asaas.auditar('conta_excluida', null, { id, nome: c.nome }, req);
    res.json({ ok: true });
  });

  /* ---------- Usuários das empresas ---------- */

  const CAMPOS_USUARIO = 'u.id, u.conta_id, u.nome, u.login, u.email, u.ativo, u.created_at, u.ultimo_acesso, u.termos_versao';
  async function usuarioDeCliente(id) {
    const u = await oneSistema(`SELECT u.* FROM usuarios u JOIN contas c ON c.id = u.conta_id WHERE u.id = ? AND c.interna = 0`, [id]);
    if (!u) throw new HttpError(404, 'Usuário não encontrado.');
    return u;
  }

  r.get('/contas/:id/usuarios', async (req, res) => {
    res.json(await querySistema(`SELECT ${CAMPOS_USUARIO} FROM usuarios u JOIN contas c ON c.id = u.conta_id
      WHERE u.conta_id = ? AND c.interna = 0 ORDER BY u.nome`, [idParam(req.params.id)]));
  });

  r.post('/contas/:id/usuarios', async (req, res) => {
    const contaId = idParam(req.params.id);
    const nome = txt(req.body?.nome), login = txt(req.body?.login || req.body?.email)?.toLowerCase(), senha = String(req.body?.senha || '');
    const email = txt(req.body?.email)?.toLowerCase() || (EMAIL.test(login || '') ? login : null);
    if (!nome || !login || !senha) throw new HttpError(400, 'Preencha nome, login e senha.');
    if (senha.length < 6) throw new HttpError(400, 'A senha deve ter pelo menos 6 caracteres.');
    if (!await oneSistema('SELECT 1 x FROM contas WHERE id = ? AND interna = 0', [contaId])) throw new HttpError(404, 'Empresa não encontrada.');
    await loginLivre(login);
    const u = await oneSistema(`INSERT INTO usuarios (conta_id, nome, login, email, senha, grupo_permissao_id, ativo) VALUES (?,?,?,?,?,?,1)
      RETURNING id, conta_id, nome, login, email, ativo`, [contaId, nome, login, email, hashPassword(senha), await grupoAdministradores(contaId)]);
    res.status(201).json(u);
  });

  r.put('/usuarios/:id', async (req, res) => {
    const atual = await usuarioDeCliente(idParam(req.params.id));
    const b = req.body || {};
    const login = txt(b.login)?.toLowerCase() || atual.login;
    if (login !== atual.login) await loginLivre(login, atual.id);
    const params = [txt(b.nome) || atual.nome, login, b.email === undefined ? atual.email : txt(b.email)?.toLowerCase() ?? null,
      b.ativo === undefined ? atual.ativo : (bool(b.ativo) ? 1 : 0)];
    let sqlSenha = '';
    if (b.senha) {
      if (String(b.senha).length < 6) throw new HttpError(400, 'A senha deve ter pelo menos 6 caracteres.');
      params.push(hashPassword(String(b.senha))); sqlSenha = ', senha = ?';
    }
    const u = await oneSistema(`UPDATE usuarios SET nome = ?, login = ?, email = ?, ativo = ? ${sqlSenha} WHERE id = ? RETURNING id, conta_id, nome, login, email, ativo`, [...params, atual.id]);
    // Senha trocada ou usuário desativado: encerra as sessões abertas
    if (b.senha || !u.ativo) await querySistema('DELETE FROM sessoes WHERE usuario_id = ?', [atual.id]);
    res.json(u);
  });

  r.delete('/usuarios/:id', async (req, res) => {
    const u = await usuarioDeCliente(idParam(req.params.id));
    await querySistema('DELETE FROM sessoes WHERE usuario_id = ?', [u.id]);
    await querySistema('DELETE FROM usuarios WHERE id = ?', [u.id]);
    res.json({ ok: true });
  });

  /* ---------- Planos (aparecem no site, no cadastro e na página de planos) ---------- */

  const CAMPOS_PLANO = {
    nome: 'text', descricao: 'text', preco_mensal: 'num', minimo_veiculos: 'int', sob_consulta: 'bool', limite_veiculos: 'int',
    limite_usuarios: 'int', recursos: 'text', destaque: 'bool', ordem: 'int', ativo: 'bool',
  };

  r.get('/planos', async (req, res) => {
    res.json(await querySistema(`SELECT p.*, (SELECT COUNT(*)::int FROM contas c WHERE c.plano_id = p.id AND c.interna = 0) empresas
      FROM planos p ORDER BY p.ordem, p.id`));
  });

  async function salvarPlano(req, id) {
    const d = limpar(req.body, CAMPOS_PLANO);
    if ((!id || 'nome' in d) && !d.nome) throw new HttpError(400, 'Informe o nome do plano.');
    if (!d.sob_consulta && 'preco_mensal' in d && !(d.preco_mensal > 0)) throw new HttpError(400, 'Informe o preço por veículo ou marque "sob consulta".');
    if (!Object.keys(d).length) throw new HttpError(400, 'Nenhum dado enviado.');
    const p = id
      ? await oneSistema(`UPDATE planos SET ${sets(d)} WHERE id = ? RETURNING *`, [...Object.values(d), id])
      : await oneSistema(`INSERT INTO planos (${Object.keys(d).join(',')}) VALUES (${Object.keys(d).map(() => '?').join(',')}) RETURNING *`, Object.values(d));
    if (!p) throw new HttpError(404, 'Plano não encontrado.');
    return p;
  }
  r.post('/planos', async (req, res) => res.status(201).json(await salvarPlano(req, null)));
  r.put('/planos/:id', async (req, res) => res.json(await salvarPlano(req, idParam(req.params.id))));
  // Empresas que usavam o plano mantêm preço e limites; só perdem o vínculo
  r.delete('/planos/:id', async (req, res) => {
    const id = idParam(req.params.id);
    await querySistema('UPDATE contas SET plano_id = NULL WHERE plano_id = ?', [id]);
    await querySistema('DELETE FROM planos WHERE id = ?', [id]);
    res.json({ ok: true });
  });

  /* ---------- Termo de uso e aceites ---------- */

  r.get('/termos', async (req, res) => res.json(await plataforma.lerTermos()));

  // Salva o texto. Com nova_versao = true, todos os usuários das empresas precisam aceitar de novo.
  r.put('/termos', async (req, res) => {
    const texto = txt(req.body?.texto);
    if (!texto || texto.length < 50) throw new HttpError(400, 'O termo de uso está muito curto.');
    const t = await plataforma.salvarTermos(texto.slice(0, 100000), bool(req.body?.nova_versao));
    await asaas.auditar('termos_atualizados', null, { versao: t.versao, nova_versao: bool(req.body?.nova_versao) }, req);
    res.json(t);
  });

  r.get('/aceites', async (req, res) => {
    const contaId = parseInt(req.query.conta_id, 10);
    res.json(await querySistema(`SELECT a.*, c.nome conta_nome FROM termos_aceites a LEFT JOIN contas c ON c.id = a.conta_id
      ${contaId ? 'WHERE a.conta_id = ?' : ''} ORDER BY a.aceito_em DESC, a.id DESC LIMIT 1000`, contaId ? [contaId] : []));
  });

  /* ---------- Configurações ---------- */

  r.get('/config', async (req, res) => res.json(await plataforma.lerConfig()));

  r.put('/config', async (req, res) => {
    const b = req.body || {}, v = {};
    if (b.dias_teste !== undefined) {
      const d = parseInt(b.dias_teste, 10);
      if (!d || d < 1 || d > 90) throw new HttpError(400, 'Dias de teste deve ser entre 1 e 90.');
      v.dias_teste = d;
    }
    if (b.cadastro_aberto !== undefined) v.cadastro_aberto = bool(b.cadastro_aberto) ? 'true' : 'false';
    if (b.suporte_contato !== undefined) v.suporte_contato = String(b.suporte_contato || '').trim().slice(0, 200);
    if (b.whatsapp !== undefined) v.whatsapp = String(b.whatsapp || '').replace(/\D/g, '').slice(0, 20);
    if (b.leandroloc_url !== undefined) {
      const s = String(b.leandroloc_url || '').trim();
      let u = null;
      if (s) {
        try { u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); } catch { throw new HttpError(400, 'Endereço da Gestão Locadora inválido.'); }
        const local = ['localhost', '127.0.0.1'].includes(u.hostname) && !process.env.VERCEL;
        if (u.protocol !== 'https:' && !local) throw new HttpError(400, 'O endereço da Gestão Locadora precisa começar com https://.');
      }
      v.leandroloc_url = u ? u.origin : '';
    }
    await plataforma.salvar(v);
    res.json(await plataforma.lerConfig());
  });

  /* ---------- Textos, cores e imagens do site ---------- */

  r.get('/site-textos', async (req, res) => {
    const salvo = await plataforma.valor('site_textos');
    res.json({ campos: site.CAMPOS, valores: site.mesclarTextos(salvo), personalizados: Object.keys(site.json(salvo)) });
  });
  // Campo vazio ou igual ao padrão volta a usar o padrão
  r.put('/site-textos', async (req, res) => {
    const textos = site.limparTextos(req.body);
    await plataforma.salvar({ site_textos: JSON.stringify(textos) });
    res.json({ personalizados: Object.keys(textos) });
  });

  r.get('/site-visual', async (req, res) => {
    const cores = site.lerCores(await plataforma.valor('site_cores'));
    res.json({
      cores: site.CORES.map(c => ({ ...c, valor: cores[c.chave] })),
      imagens: Object.entries(site.IMAGENS).map(([chave, i]) => ({ chave, ...i })),
      atuais: await site.imagensAtuais(),
    });
  });
  r.put('/site-cores', async (req, res) => {
    const cores = site.limparCores(req.body);
    await plataforma.salvar({ site_cores: JSON.stringify(cores) });
    await asaas.auditar('site_cores', null, cores, req);
    res.json({ ok: true });
  });
  // Envia uma imagem (corpo binário). Só JPG, PNG ou WebP, conferidos pelo conteúdo.
  r.put('/site-imagens/:chave', express.raw({ type: () => true, limit: site.MAX_BYTES }), async (req, res) => {
    const chave = String(req.params.chave);
    if (!Object.hasOwn(site.IMAGENS, chave)) throw new HttpError(404, 'Imagem inválida.');
    const dados = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const mime = site.detectarMime(dados);
    if (!mime) throw new HttpError(400, 'Envie uma imagem JPG, PNG ou WebP.');
    await querySistema(`INSERT INTO site_imagens (chave, mime, dados, atualizado_em) VALUES (?,?,?,?)
      ON CONFLICT (chave) DO UPDATE SET mime = EXCLUDED.mime, dados = EXCLUDED.dados, atualizado_em = EXCLUDED.atualizado_em`, [chave, mime, dados, now()]);
    await asaas.auditar('site_imagem', null, { chave, bytes: dados.length }, req);
    res.json({ ok: true });
  });
  r.delete('/site-imagens/:chave', async (req, res) => {
    await querySistema('DELETE FROM site_imagens WHERE chave = ?', [String(req.params.chave)]);
    await asaas.auditar('site_imagem_padrao', null, { chave: req.params.chave }, req);
    res.json({ ok: true });
  });

  /* ---------- Administradores do painel (usuários da conta do dono com acesso de gestor) ---------- */

  const CAMPOS_ADM = 'id, nome, login, email, ativo, created_at, ultimo_acesso';
  const outrosGestoresAtivos = async (dono, id) =>
    (await oneSistema('SELECT COUNT(*)::int n FROM usuarios WHERE conta_id = ? AND gestor = 1 AND ativo = 1 AND id <> ?', [dono, id])).n;

  r.get('/administradores', async (req, res) => {
    const dono = await contaDono();
    const lista = await querySistema(`SELECT ${CAMPOS_ADM} FROM usuarios WHERE conta_id = ? AND gestor = 1 ORDER BY nome`, [dono]);
    res.json(lista.map(u => ({ ...u, voce: u.id === req.user.id })));
  });

  // Cria um gestor novo ou dá acesso ao painel a um usuário que já existe na conta do dono (mesmo login)
  r.post('/administradores', async (req, res) => {
    const dono = await contaDono();
    const nome = txt(req.body?.nome), login = txt(req.body?.login)?.toLowerCase(), email = txt(req.body?.email)?.toLowerCase() || null;
    const senha = String(req.body?.senha || '');
    if (!login) throw new HttpError(400, 'Informe o login.');
    if (email && !EMAIL.test(email)) throw new HttpError(400, 'Informe um e-mail válido.');
    if (senha && senha.length < 8) throw new HttpError(400, 'A senha deve ter pelo menos 8 caracteres.');
    const existente = await oneSistema('SELECT id, conta_id FROM usuarios WHERE lower(login) = ?', [login]);
    let u;
    if (existente) {
      if (existente.conta_id !== dono) throw new HttpError(400, 'Este login é de um usuário de empresa cliente. Use outro login.');
      u = await oneSistema(`UPDATE usuarios SET gestor = 1, ativo = 1${senha ? ', senha = ?' : ''} WHERE id = ? RETURNING ${CAMPOS_ADM}`,
        senha ? [hashPassword(senha), existente.id] : [existente.id]);
    } else {
      if (!nome) throw new HttpError(400, 'Informe o nome.');
      if (senha.length < 8) throw new HttpError(400, 'A senha deve ter pelo menos 8 caracteres.');
      u = await oneSistema(`INSERT INTO usuarios (conta_id, nome, login, email, senha, grupo_permissao_id, ativo, gestor) VALUES (?,?,?,?,?,?,1,1) RETURNING ${CAMPOS_ADM}`,
        [dono, nome, login, email, hashPassword(senha), await grupoAdministradores(dono)]);
    }
    await asaas.auditar('administrador_criado', null, { id: u.id, login }, req);
    res.status(201).json(u);
  });

  r.put('/administradores/:id', async (req, res) => {
    const id = idParam(req.params.id), dono = await contaDono(), b = req.body || {};
    const atual = await oneSistema('SELECT * FROM usuarios WHERE id = ? AND conta_id = ? AND gestor = 1', [id, dono]);
    if (!atual) throw new HttpError(404, 'Administrador não encontrado.');
    const login = txt(b.login)?.toLowerCase() || atual.login;
    if (login !== atual.login) await loginLivre(login, id);
    const email = b.email === undefined ? atual.email : txt(b.email)?.toLowerCase() ?? null;
    if (email && !EMAIL.test(email)) throw new HttpError(400, 'Informe um e-mail válido.');
    const ativo = b.ativo === undefined ? atual.ativo : (bool(b.ativo) ? 1 : 0);
    if (!ativo && atual.ativo) {
      if (id === req.user.id) throw new HttpError(400, 'Você não pode desativar o seu próprio acesso.');
      if (!await outrosGestoresAtivos(dono, id)) throw new HttpError(400, 'É preciso manter pelo menos um administrador ativo.');
    }
    const params = [txt(b.nome) || atual.nome, login, email, ativo];
    let sqlSenha = '';
    if (b.senha) {
      if (String(b.senha).length < 8) throw new HttpError(400, 'A senha deve ter pelo menos 8 caracteres.');
      params.push(hashPassword(String(b.senha))); sqlSenha = ', senha = ?';
    }
    const u = await oneSistema(`UPDATE usuarios SET nome = ?, login = ?, email = ?, ativo = ? ${sqlSenha} WHERE id = ? RETURNING ${CAMPOS_ADM}`, [...params, id]);
    if (!ativo) await querySistema('DELETE FROM sessoes WHERE usuario_id = ?', [id]);
    res.json(u);
  });

  // Remove o acesso ao painel (o usuário continua existindo na conta do dono)
  r.delete('/administradores/:id', async (req, res) => {
    const id = idParam(req.params.id), dono = await contaDono();
    if (id === req.user.id) throw new HttpError(400, 'Você não pode remover o seu próprio acesso.');
    if (!await oneSistema('SELECT 1 x FROM usuarios WHERE id = ? AND conta_id = ? AND gestor = 1', [id, dono])) throw new HttpError(404, 'Administrador não encontrado.');
    if (!await outrosGestoresAtivos(dono, id)) throw new HttpError(400, 'É preciso manter pelo menos um administrador ativo.');
    await querySistema('UPDATE usuarios SET gestor = 0 WHERE id = ?', [id]);
    await asaas.auditar('administrador_removido', null, { id }, req);
    res.json({ ok: true });
  });

  /* ---------- Pagamentos (Asaas) ---------- */

  // Endereço público deste site (para o webhook)
  function urlSite(req) {
    if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, '');
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    return `${proto}://${host}`;
  }
  async function respostaAsaas(req) {
    const cfg = await asaas.lerConfig();
    return {
      ativo: cfg.ativo, ambiente: cfg.ambiente,
      chave_definida: !!cfg.chave, chave_final: cfg.chave ? cfg.chave.slice(-4) : null,
      chave_ilegivel: !!cfg.chaveCifrada && !cfg.chave,
      webhook_url: urlSite(req) + '/api/asaas/webhook', webhook_token: cfg.webhookToken, webhook_id: cfg.webhookId,
      recebedor: cfg.recebedor, segredo_forte: asaas.segredoForte(), eventos: asaas.EVENTOS_WEBHOOK,
      // E-mail que o Asaas avisa se o webhook falhar (obrigatório no Asaas)
      webhook_email: (await plataforma.valor('asaas_webhook_email')) || req.user.email || '',
    };
  }
  // Ações que mexem com o recebimento exigem a senha de novo
  async function conferirSenha(req) {
    const u = await oneSistema('SELECT senha FROM usuarios WHERE id = ?', [req.user.id]);
    if (!u || !checkPassword(String(req.body?.senha_confirmacao || ''), u.senha)) {
      await asaas.auditar('asaas_senha_incorreta_alerta', null, null, req);
      throw new HttpError(403, 'Senha incorreta. Para alterar o recebimento, confirme a sua senha.');
    }
  }

  r.get('/asaas', async (req, res) => res.json(await respostaAsaas(req)));

  // Salva ambiente, chave (só se enviada) e liga/desliga o pagamento online
  r.put('/asaas', async (req, res) => {
    const atual = await asaas.lerConfig();
    const b = req.body || {};
    const ambiente = b.ambiente === undefined ? atual.ambiente : (b.ambiente === 'producao' ? 'producao' : 'sandbox');
    const chave = txt(b.chave);
    const ligar = b.ativo === undefined ? atual.ativo : bool(b.ativo);
    const mudouAmbiente = ambiente !== atual.ambiente;
    if (!mudouAmbiente && !chave && ligar === atual.ativo) return res.json(await respostaAsaas(req));
    await conferirSenha(req);
    if (ambiente === 'producao' && !asaas.segredoForte()) {
      throw new HttpError(400, 'Antes de usar produção, defina a variável ASAAS_SECRET (32 caracteres aleatórios ou mais) nas variáveis de ambiente e faça um novo deploy.');
    }
    const valores = {};
    if (chave) {
      if (!/^\$aact_(prod|hmlg)_/.test(chave)) throw new HttpError(400, 'A chave de API do Asaas começa com "$aact_prod_" (produção) ou "$aact_hmlg_" (sandbox). Copie a chave inteira.');
      if (ambiente === 'producao' && chave.startsWith('$aact_hmlg_')) throw new HttpError(400, 'Esta chave é do sandbox. Escolha o ambiente "Sandbox" ou use a chave de produção.');
      if (ambiente === 'sandbox' && chave.startsWith('$aact_prod_')) throw new HttpError(400, 'Esta chave é de produção. Escolha o ambiente "Produção" ou use a chave do sandbox.');
      // Confere a chave no Asaas antes de salvar
      await asaas.chamar({ ...atual, ambiente, chave }, 'GET', '/customers?limit=1');
      valores.asaas_chave_cifrada = asaas.cifrar(chave);
    } else if (mudouAmbiente && atual.chave) {
      valores.asaas_chave_cifrada = null; // a chave salva é do outro ambiente: não serve mais
    }
    const temChave = !!chave || (!mudouAmbiente && !!atual.chave);
    if (ligar && !temChave) throw new HttpError(400, 'Informe a chave de API deste ambiente antes de ativar.');
    valores.asaas_ambiente = ambiente;
    valores.asaas_ativo = ligar && temChave ? 'true' : 'false';
    // Trocou de ambiente ou de chave: novo token de webhook (o antigo deixa de valer) e o recebedor é registrado de novo
    if (mudouAmbiente || chave || !atual.webhookToken) {
      valores.asaas_webhook_token_cifrado = asaas.cifrar(asaas.novoTokenWebhook());
      valores.asaas_webhook_id = null;
    }
    if (chave) valores['asaas_recebedor_' + ambiente] = null;
    await asaas.salvarConfig(valores);
    await asaas.auditar('asaas_configuracao', null, { ambiente, ativo: valores.asaas_ativo, chave_nova: chave ? '…' + chave.slice(-4) : null, mudou_ambiente: mudouAmbiente }, req);
    res.json(await respostaAsaas(req));
  });

  r.delete('/asaas/chave', async (req, res) => {
    await conferirSenha(req);
    await asaas.salvarConfig({ asaas_chave_cifrada: null, asaas_ativo: 'false' });
    await asaas.auditar('asaas_chave_removida', null, null, req);
    res.json(await respostaAsaas(req));
  });

  // Testa a chave e verifica se há chave Pix cadastrada na conta
  r.post('/asaas/testar', async (req, res) => {
    const cfg = await asaas.lerConfig();
    if (!cfg.chave) throw new HttpError(400, 'Informe e salve a chave de API primeiro.');
    await asaas.chamar(cfg, 'GET', '/customers?limit=1');
    let chavesPix = null;
    try { const x = await asaas.chamar(cfg, 'GET', '/pix/addressKeys?status=ACTIVE&limit=10'); chavesPix = x.totalCount ?? (x.data || []).length; }
    catch { /* algumas contas não liberam esta consulta */ }
    res.json({ ok: true, ambiente: cfg.ambiente, chaves_pix: chavesPix });
  });

  // Cria (ou atualiza) o webhook do MG-TRACK na conta Asaas (não mexe no webhook do LeandroLoc)
  r.post('/asaas/webhook', async (req, res) => {
    await conferirSenha(req);
    const cfg = await asaas.lerConfig();
    if (!cfg.chave) throw new HttpError(400, 'Informe e salve a chave de API primeiro.');
    const url = urlSite(req) + '/api/asaas/webhook';
    if (!/^https:\/\//.test(url) && !process.env.ASAAS_URL) throw new HttpError(400, `O endereço do webhook precisa ser HTTPS (${url}). Configure pelo site publicado na Vercel.`);
    const token = cfg.webhookToken || asaas.novoTokenWebhook();
    const email = txt(req.body?.email)?.toLowerCase() || await plataforma.valor('asaas_webhook_email') || txt(req.user.email);
    if (!email || !EMAIL.test(email)) throw new HttpError(400, 'Informe um e-mail válido para os avisos do webhook (o Asaas exige).');
    await plataforma.salvar({ asaas_webhook_email: email });
    const corpo = { name: 'MG-TRACK — assinaturas', url, email, enabled: true, interrupted: false,
      apiVersion: 3, authToken: token, sendType: 'SEQUENTIALLY', events: asaas.EVENTOS_WEBHOOK };
    let id = cfg.webhookId, w = null;
    try { w = id ? await asaas.chamar(cfg, 'PUT', `/webhooks/${encodeURIComponent(id)}`, corpo) : null; } catch { w = null; } // removido no Asaas: cria de novo
    if (!w) w = await asaas.chamar(cfg, 'POST', '/webhooks', corpo);
    id = w.id || id;
    await asaas.salvarConfig({ asaas_webhook_id: id, asaas_webhook_token_cifrado: asaas.cifrar(token) });
    await asaas.auditar('asaas_webhook_configurado', null, { ambiente: cfg.ambiente, url, webhook: id }, req);
    res.json(await respostaAsaas(req));
  });

  // Esquece o recebedor registrado (o próximo Pix registra de novo). Use só se o nome da conta Asaas mudou.
  r.delete('/asaas/recebedor', async (req, res) => {
    await conferirSenha(req);
    const cfg = await asaas.lerConfig();
    await asaas.salvarConfig({ ['asaas_recebedor_' + cfg.ambiente]: null });
    await asaas.auditar('asaas_recebedor_reiniciado', null, { ambiente: cfg.ambiente, anterior: cfg.recebedor }, req);
    res.json(await respostaAsaas(req));
  });

  r.get('/faturas', async (req, res) => {
    res.json(await querySistema(`SELECT f.id, f.conta_id, c.nome conta_nome, f.plano_nome, f.meses, f.valor, f.status, f.ambiente, f.asaas_id,
        f.vencimento, f.liberado, f.liberado_ate, f.pago_em, f.created_at
      FROM faturas f JOIN contas c ON c.id = f.conta_id ORDER BY f.id DESC LIMIT 500`));
  });

  r.get('/auditoria', async (req, res) => {
    res.json(await querySistema(`SELECT a.id, a.acao, a.detalhes, a.ip, a.criado_em, u.nome usuario_nome, c.nome conta_nome
      FROM auditoria a LEFT JOIN usuarios u ON u.id = a.usuario_id LEFT JOIN contas c ON c.id = a.conta_id ORDER BY a.id DESC LIMIT 200`));
  });

  /* ---------- Dados operacionais da conta do dono → nova empresa cliente ---------- */
  // Antes do painel separado por login, o dono usava o sistema na própria conta (veículos, pessoas, financeiro...).
  // Como o login de gestor agora só abre o painel, esses dados podem ir para uma empresa cliente nova, com login próprio.
  // Ficam na conta do dono: os usuários com acesso de gestor e (opcional) os rastreadores em estoque usados no painel.
  const TABELAS_CONTA = [...TENANT];
  // Itens que toda conta recebe ao ser criada (não contam como "dados" para o aviso)
  // e itens que o gestor já vê no próprio painel (menu Equipamentos)
  const BASE_CONTA = new Set(['grupos_permissao', 'categorias_pessoa', 'categorias_os', 'logs', 'equipamentos', 'estoques', 'vendas_equipamento', 'comandos_personalizados', 'transferencias']);
  const EQUIP_LIVRE = `status = 'Em estoque' AND NOT EXISTS (SELECT 1 FROM veiculos v WHERE v.conta_id = equipamentos.conta_id AND v.equipamento_id = equipamentos.id)`;

  r.get('/conta-dono/dados', async (req, res) => {
    const dono = await contaDono();
    const contagem = await oneSistema(`SELECT ${TABELAS_CONTA.map(t => `(SELECT COUNT(*) FROM ${t} WHERE conta_id = ?${t === 'usuarios' ? ' AND gestor = 0' : ''})::int AS ${t}`).join(', ')}`,
      TABELAS_CONTA.map(() => dono));
    const tabelas = Object.fromEntries(Object.entries(contagem).filter(([, n]) => n > 0));
    const total = Object.entries(tabelas).filter(([t]) => !BASE_CONTA.has(t)).reduce((s, [, n]) => s + n, 0);
    res.json({ total, tabelas });
  });

  r.post('/conta-dono/mover', async (req, res) => {
    await conferirSenha(req);
    const b = req.body || {};
    const d = limpar(b, { nome: 'text', documento: 'text', responsavel: 'text', email: 'text', telefone: 'text', cidade: 'text' });
    if (!d.nome) throw new HttpError(400, 'Informe o nome da empresa.');
    if (d.documento && !asaas.documentoValido(d.documento)) throw new HttpError(400, 'CPF ou CNPJ inválido.');
    const adm = { nome: txt(b.admin_nome), login: txt(b.admin_email)?.toLowerCase(), senha: String(b.admin_senha || '') };
    if (!adm.nome || !adm.login || !adm.senha) throw new HttpError(400, 'Informe nome, e-mail e senha do administrador da empresa.');
    if (!EMAIL.test(adm.login)) throw new HttpError(400, 'Informe um e-mail válido para o administrador.');
    if (adm.senha.length < 6) throw new HttpError(400, 'A senha deve ter pelo menos 6 caracteres.');
    await loginLivre(adm.login);
    const manterEstoque = bool(b.manter_estoque);
    const dono = await contaDono();

    // Empresa nova sem vencimento e sem limites (o gestor ajusta plano e vencimento depois, em Empresas clientes)
    const conta = await oneSistema(`INSERT INTO contas (nome, documento, responsavel, email, telefone, cidade, ativo, em_teste, origem, observacoes)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 'painel', 'Dados trazidos da conta do dono do MG-TRACK') RETURNING *`,
    [d.nome, d.documento ?? null, d.responsavel ?? null, d.email ?? null, d.telefone ?? null, d.cidade ?? null]);

    // Tudo num único comando: ou todos os dados passam para a empresa nova, ou nenhum
    const params = [];
    const ctes = TABELAS_CONTA.map(t => {
      let extra = '';
      if (t === 'usuarios') extra = ' AND gestor = 0';
      if (manterEstoque && t === 'equipamentos') extra = ` AND NOT (${EQUIP_LIVRE})`;
      if (manterEstoque && t === 'chips') extra = ` AND id NOT IN (SELECT chip_id FROM equipamentos WHERE conta_id = ? AND chip_id IS NOT NULL AND ${EQUIP_LIVRE})`;
      params.push(conta.id, dono);
      if (manterEstoque && t === 'chips') params.push(dono);
      return `m_${t} AS (UPDATE ${t} SET conta_id = ? WHERE conta_id = ?${extra} RETURNING 1)`;
    });
    // Rastreadores mantidos no painel saem do local de estoque (os locais de estoque vão para a empresa)
    if (manterEstoque) { ctes.push(`k_equip AS (UPDATE equipamentos SET estoque_id = NULL WHERE conta_id = ? AND ${EQUIP_LIVRE} RETURNING 1)`); params.push(dono); }
    let movidos;
    try {
      movidos = await oneSistema(`WITH ${ctes.join(',\n')} SELECT ${TABELAS_CONTA.map(t => `(SELECT COUNT(*) FROM m_${t})::int AS ${t}`).join(', ')}`, params);
    } catch (e) {
      await querySistema('DELETE FROM contas WHERE id = ?', [conta.id]).catch(() => {});
      throw e;
    }

    // A conta do dono recebe de novo o grupo de administradores e as categorias de OS padrão; os gestores passam para esse grupo
    const grupoDono = await prepararConta(dono);
    await querySistema('UPDATE usuarios SET grupo_permissao_id = ? WHERE conta_id = ?', [grupoDono, dono]);
    // Administrador da empresa nova no grupo "Administradores" que veio junto (ou num novo, se não havia)
    const grupo = (await grupoAdministradores(conta.id)) || await prepararConta(conta.id);
    await querySistema('INSERT INTO usuarios (conta_id, nome, login, email, senha, grupo_permissao_id, ativo) VALUES (?,?,?,?,?,?,1)',
      [conta.id, adm.nome, adm.login, adm.login, hashPassword(adm.senha), grupo]);

    const resumo = Object.fromEntries(Object.entries(movidos).filter(([, n]) => n > 0));
    await asaas.auditar('dados_do_dono_movidos', conta.id, { empresa: conta.nome, admin: adm.login, manter_estoque: manterEstoque, ...resumo }, req);
    res.status(201).json({ conta: semSegredos(conta), movidos: resumo });
  });

  /* ---------- Equipamentos: transferência para empresas clientes ---------- */
  // Unidade disponível: está na conta do dono, com status "Em estoque" e sem veículo vinculado.
  const DISPONIVEL = `e.conta_id = ? AND e.status = 'Em estoque'
    AND NOT EXISTS (SELECT 1 FROM veiculos v WHERE v.conta_id = e.conta_id AND v.equipamento_id = e.id)`;

  r.get('/equipamentos/estoque', async (req, res) => {
    const dono = await contaDono();
    const unidades = await querySistema(`SELECT e.id, e.imei, e.modelo, e.fabricante, e.numero_serie, e.chip_id, ch.iccid chip_iccid, ch.numero chip_numero,
        es.nome estoque_nome
      FROM equipamentos e LEFT JOIN chips ch ON ch.id = e.chip_id AND ch.conta_id = e.conta_id
      LEFT JOIN estoques es ON es.id = e.estoque_id AND es.conta_id = e.conta_id
      WHERE ${DISPONIVEL} ORDER BY e.modelo NULLS LAST, e.id`, [dono]);
    // Saldo por modelo: disponível para transferir x total cadastrado na conta do dono
    const saldo = await querySistema(`SELECT COALESCE(NULLIF(trim(e.modelo), ''), 'Sem modelo') modelo, COALESCE(NULLIF(trim(e.fabricante), ''), '') fabricante,
        COUNT(*) FILTER (WHERE ${DISPONIVEL.replace(/e\.conta_id = \?/, 'TRUE')})::int disponivel,
        COUNT(*) FILTER (WHERE e.status = 'Instalado')::int instalado,
        COUNT(*)::int total
      FROM equipamentos e WHERE e.conta_id = ?
      GROUP BY COALESCE(NULLIF(trim(e.modelo), ''), 'Sem modelo'), COALESCE(NULLIF(trim(e.fabricante), ''), '')
      ORDER BY 1, 2`, [dono]);
    res.json({ saldo, unidades });
  });

  r.post('/equipamentos/transferir', async (req, res) => {
    const b = req.body || {};
    const destino = idParam(b.conta_id);
    const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(v => parseInt(v, 10)).filter(n => n > 0))];
    if (!ids.length) throw new HttpError(400, 'Selecione pelo menos um equipamento.');
    if (ids.length > 1000) throw new HttpError(400, 'Transfira no máximo 1000 equipamentos por vez.');
    const conta = await oneSistema('SELECT id, nome FROM contas WHERE id = ? AND interna = 0', [destino]);
    if (!conta) throw new HttpError(400, 'Empresa de destino não encontrada.');
    // A unidade chega sempre no estoque geral da empresa (Equipamentos, sem local de estoque definido)
    const estoque = null;
    const levarChip = b.levar_chip === undefined ? true : bool(b.levar_chip);
    const obs = txt(b.observacao)?.slice(0, 500) ?? null;
    const dono = await contaDono();
    const lote = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    // Tudo em um único comando: ou todas as unidades pedidas passam para a empresa, ou nenhuma
    // (se alguma foi instalada, vendida ou transferida por outra pessoa nesse meio tempo).
    const r1 = await oneSistema(`
      WITH pedido AS (SELECT DISTINCT value::int id FROM jsonb_array_elements_text(?::jsonb)),
      sel AS (
        SELECT e.id, e.imei, e.modelo, e.fabricante, e.chip_id FROM equipamentos e JOIN pedido p ON p.id = e.id
        WHERE ${DISPONIVEL} FOR UPDATE OF e
      ),
      completo AS (SELECT (SELECT COUNT(*) FROM sel) = (SELECT COUNT(*) FROM pedido) ok),
      chips_mov AS (
        UPDATE chips SET conta_id = ? FROM completo
        WHERE completo.ok AND ?::boolean AND chips.conta_id = ? AND chips.id IN (SELECT chip_id FROM sel)
          AND NOT EXISTS (SELECT 1 FROM equipamentos o WHERE o.chip_id = chips.id AND o.conta_id = chips.conta_id AND o.id NOT IN (SELECT id FROM sel))
        RETURNING chips.id, chips.iccid
      ),
      eq AS (
        UPDATE equipamentos SET conta_id = ?, estoque_id = ?::int, status = 'Em estoque',
          chip_id = CASE WHEN equipamentos.chip_id IN (SELECT id FROM chips_mov) THEN equipamentos.chip_id ELSE NULL END
        FROM completo WHERE completo.ok AND equipamentos.id IN (SELECT id FROM sel)
        RETURNING equipamentos.id, equipamentos.chip_id
      ),
      hist AS (
        INSERT INTO transferencias_conta (lote, equipamento_id, imei, modelo, fabricante, chip_id, chip_iccid, conta_origem_id, conta_destino_id,
          estoque_destino_id, usuario_id, observacao)
        SELECT ?, sel.id, sel.imei, sel.modelo, sel.fabricante, eq.chip_id, cm.iccid, ?, ?, ?::int, ?, ?
        FROM sel JOIN eq ON eq.id = sel.id LEFT JOIN chips_mov cm ON cm.id = eq.chip_id
        RETURNING id
      )
      SELECT (SELECT ok FROM completo) ok, (SELECT COUNT(*) FROM sel)::int encontrados,
        (SELECT COUNT(*) FROM eq)::int movidos, (SELECT COUNT(*) FROM chips_mov)::int chips, (SELECT COUNT(*) FROM hist)::int registrados`,
    [JSON.stringify(ids), dono, destino, levarChip, dono, destino, estoque, lote, dono, destino, estoque, req.user.id, obs]);
    if (!r1.ok) {
      throw new HttpError(409, `${ids.length - r1.encontrados} equipamento(s) selecionado(s) não estão mais disponíveis no estoque (instalados, com outro status ou já transferidos). Atualize a lista e tente de novo.`);
    }
    await asaas.auditar('equipamentos_transferidos', destino, { empresa: conta.nome, quantidade: r1.movidos, chips: r1.chips, lote }, req);
    res.json({ movidos: r1.movidos, chips: r1.chips, lote, empresa: conta.nome });
  });

  r.get('/equipamentos/transferencias', async (req, res) => {
    const p = [], w = [];
    const conta = parseInt(req.query.conta_id, 10); if (conta) { w.push('t.conta_destino_id = ?'); p.push(conta); }
    res.json(await querySistema(`SELECT t.id, t.lote, t.imei, t.modelo, t.fabricante, t.chip_iccid, t.observacao, t.criado_em,
        c.nome conta_nome, u.nome usuario_nome, s.nome estoque_nome
      FROM transferencias_conta t JOIN contas c ON c.id = t.conta_destino_id LEFT JOIN usuarios u ON u.id = t.usuario_id
      LEFT JOIN estoques s ON s.id = t.estoque_destino_id
      ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY t.id DESC LIMIT 1000`, p));
  });

  return r;
}

module.exports = { makeGestor };
