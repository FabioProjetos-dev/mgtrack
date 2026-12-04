// Camada de banco: PostgreSQL (Neon / Supabase via DATABASE_URL) ou PGlite local (desenvolvimento).
const crypto = require('crypto');
const path = require('path');
const { E, CATEGORIAS_PADRAO } = require('./schema');

const TZ = 'America/Sao_Paulo';
// Expressões SQL de "agora" no fuso de Brasília (o servidor da Vercel roda em UTC)
const NOW = `(now() AT TIME ZONE '${TZ}')::timestamp(0)`;
const TODAY = `(now() AT TIME ZONE '${TZ}')::date`;

// Datas sempre como texto "YYYY-MM-DD" / "YYYY-MM-DD HH:MM:SS"; números como number.
const asText = v => v;
const asInt = v => (v === null ? null : parseInt(v, 10));
const asFloat = v => (v === null ? null : parseFloat(v));
const PARSERS = { 1082: asText, 1114: asText, 1184: asText, 1083: asText, 20: asInt, 1700: asFloat };

let driver = null;
function getDriver() {
  if (driver) return driver;
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (url) {
    const { Pool, types } = require('pg');
    for (const [oid, fn] of Object.entries(PARSERS)) types.setTypeParser(+oid, fn);
    const local = /localhost|127\.0\.0\.1/.test(url);
    // Os parâmetros ssl* da URL (ex.: sslmode=require do Neon/Supabase) sobrescrevem a opção "ssl" do driver
    // e fazem ele exigir validação completa do certificado — o que falha no pooler do Supabase.
    // Removemos e definimos o SSL explicitamente (conexão continua criptografada).
    let connectionString = url;
    try {
      const u = new URL(url);
      for (const k of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat']) u.searchParams.delete(k);
      connectionString = u.toString();
    } catch { /* mantém a URL original */ }
    const pool = new Pool({ connectionString, max: process.env.VERCEL ? 3 : 10, ssl: local ? false : { rejectUnauthorized: false } });
    pool.on('error', e => console.error('[pg pool]', e.message));
    driver = { kind: 'postgres', query: (sql, p) => pool.query(sql, p) };
  } else if (process.env.VERCEL) {
    const err = new Error('Banco de dados não configurado: conecte o Neon/Supabase ao projeto na Vercel (variável DATABASE_URL) e faça um novo deploy.');
    err.status = 503;
    throw err;
  } else {
    // Sem DATABASE_URL: Postgres embutido (PGlite) gravando em ./data/pg — apenas para desenvolvimento local.
    const dir = process.env.PGLITE_DIR || path.join(__dirname, '..', 'data', 'pg');
    let dbp;
    const get = () => (dbp ||= import('@electric-sql/pglite').then(({ PGlite }) => new PGlite(dir === 'memory' ? undefined : dir)));
    // Os conversores precisam ir em cada consulta (passados no construtor, o PGlite 0.3 os ignora)
    driver = { kind: 'pglite', query: async (sql, p) => (await get()).query(sql, p, { parsers: PARSERS }) };
  }
  return driver;
}

// Converte placeholders "?" em "$1, $2..." (nenhuma SQL do sistema usa "?" literal)
function toPg(sql) { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); }

/* ── Isolamento entre contas (cada empresa que compra acesso tem seus próprios dados)
   Toda requisição autenticada roda dentro de contexto.run({ conta }) (ver app.js). Nesse contexto:
   - LEITURAS: cada tabela de dados citada na SQL é trocada por uma CTE com o mesmo nome filtrada pela conta
     (WITH veiculos AS NOT MATERIALIZED (SELECT * FROM public.veiculos WHERE conta_id = ?) ...). Assim
     dashboards, relatórios e o CRUD só enxergam os dados da conta, sem precisar repetir o filtro em cada consulta.
   - ESCRITAS (INSERT/UPDATE/DELETE) numa tabela de dados precisam citar conta_id explicitamente; senão a
     consulta é bloqueada (falha fechada em vez de gravar/alterar dados de outra conta).
   Fora do contexto (login, cadastro, webhook, integração dos rastreadores) as consultas são de sistema. */
const { AsyncLocalStorage } = require('async_hooks');
const contexto = new AsyncLocalStorage();
const contaAtual = () => contexto.getStore()?.conta ?? null;
const comConta = (conta, fn) => contexto.run({ conta }, fn);
const comoSistema = fn => contexto.run({ conta: null }, fn);

// Tabelas com dados de cada conta: todas as entidades do esquema + viagens + conteúdo dos arquivos
// Contratos (src/contratos.js): cópia assinada, links de assinatura pelo celular e configuração (assinatura padrão da empresa, cláusulas)
const TABELAS_CONTRATO = {
  contrato_assinaturas: `id SERIAL PRIMARY KEY, conta_id INTEGER NOT NULL, contrato_id INTEGER NOT NULL UNIQUE, imagem_cliente TEXT NOT NULL, imagem_empresa TEXT,
    nome_empresa TEXT, documento_html TEXT NOT NULL, documento_hash TEXT NOT NULL, ip TEXT, navegador TEXT, assinado_em TIMESTAMP(0) DEFAULT ${NOW}`,
  // Do token guardamos só o hash: quem lê o banco não consegue montar o link
  assinatura_links: `id SERIAL PRIMARY KEY, conta_id INTEGER NOT NULL, contrato_id INTEGER, tipo TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
    expira_em TIMESTAMP(0) NOT NULL, usado_em TIMESTAMP(0), usuario_id INTEGER, criado_em TIMESTAMP(0) DEFAULT ${NOW}`,
  contrato_config: `conta_id INTEGER PRIMARY KEY, assinatura_imagem TEXT, assinatura_nome TEXT, assinatura_em TIMESTAMP(0), assinatura_nome_pendente TEXT,
    clausulas TEXT, multa_atraso NUMERIC(6,3), juros_dia NUMERIC(6,3), cidade_foro TEXT`,
};
// Extrato importado da conta Asaas vinculada a um banco do financeiro (src/conta-asaas.js); cada lançamento uma vez só
const TABELAS_FINANCEIRO = {
  movimentos_banco: `id SERIAL PRIMARY KEY, conta_id INTEGER NOT NULL, banco_id INTEGER NOT NULL, externo_id TEXT NOT NULL, data DATE NOT NULL,
    valor NUMERIC(14,2) NOT NULL, saldo NUMERIC(14,2), tipo TEXT, descricao TEXT, pagamento_id TEXT, criado_em TIMESTAMP(0) DEFAULT ${NOW},
    UNIQUE (banco_id, externo_id)`,
};
const TENANT = new Set([...Object.keys(E), 'viagens', 'arquivos_dados', ...Object.keys(TABELAS_CONTRATO), ...Object.keys(TABELAS_FINANCEIRO)]);
const TENANT_RE = new RegExp(`\\b(${[...TENANT].join('|')})\\b`, 'g');
let schemaName = 'public';

function escopo(sql, params, conta) {
  const escrita = /^\s*(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?(\w+)/i.exec(sql);
  if (escrita) {
    if (TENANT.has(escrita[1]) && !/\bconta_id\b/.test(sql)) {
      const err = new Error('Gravação sem filtro de conta bloqueada por segurança.'); err.sql = sql.slice(0, 200); throw err;
    }
    return [sql, params];
  }
  const usadas = [...new Set(sql.match(TENANT_RE) || [])];
  if (!usadas.length) return [sql, params];
  const ctes = usadas.map(t => `${t} AS NOT MATERIALIZED (SELECT * FROM "${schemaName}".${t} WHERE conta_id = ?)`).join(', ');
  const m = /^\s*WITH\s+(RECURSIVE\s+)?/i.exec(sql);
  const final = m ? `WITH ${m[1] || ''}${ctes}, ${sql.slice(m[0].length)}` : `WITH ${ctes} ${sql}`;
  return [final, [...usadas.map(() => conta), ...params]];
}

async function query(sql, params = []) {
  const conta = contaAtual();
  if (conta) [sql, params] = escopo(sql, params, conta);
  return (await getDriver().query(toPg(sql), params)).rows;
}
// Consultas de sistema (sessões, contas, faturas, plataforma), fora do isolamento — usar só com ids confiáveis
async function querySistema(sql, params = []) { return (await getDriver().query(toPg(sql), params)).rows; }
const one = async (sql, params) => (await query(sql, params))[0];
const oneSistema = async (sql, params) => (await querySistema(sql, params))[0];

// ── Migração automática a partir do esquema
const sqlType = t => ({ number: 'DOUBLE PRECISION', money: 'DOUBLE PRECISION', bool: 'INTEGER', ref: 'INTEGER', file: 'INTEGER', date: 'DATE', datetime: 'TIMESTAMP(0)' }[t] || 'TEXT');
// Tabelas de sistema (sem conta_id), criadas antes das tabelas de dados
const SYSTEM_TABLES = {
  sessoes: 'token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, expira TIMESTAMP(0) NOT NULL',
  // Sessões do portal do cliente (separadas das sessões do sistema)
  sessoes_cliente: 'token TEXT PRIMARY KEY, acesso_id INTEGER NOT NULL, expira TIMESTAMP(0) NOT NULL',
  // Logo de cada empresa (menu lateral), enviado em Minha Conta
  contas_logo: 'conta_id INTEGER PRIMARY KEY, mime TEXT NOT NULL, dados BYTEA NOT NULL, atualizado_em TIMESTAMP(0)',
  // Cada empresa que usa o sistema. interna = 1: conta do dono do MG-TRACK (nunca vence nem paga)
  contas: `id SERIAL PRIMARY KEY, nome TEXT NOT NULL, documento TEXT, responsavel TEXT, email TEXT, telefone TEXT, cidade TEXT,
    plano_id INTEGER, plano_nome TEXT, valor_mensal DOUBLE PRECISION, vencimento DATE, em_teste INTEGER NOT NULL DEFAULT 0,
    ativo INTEGER NOT NULL DEFAULT 1, interna INTEGER NOT NULL DEFAULT 0, origem TEXT, limite_veiculos INTEGER, limite_usuarios INTEGER,
    asaas_cliente_id TEXT, asaas_cliente_ambiente TEXT, termos_versao INTEGER, termos_aceite_em TIMESTAMP(0), termos_ip TEXT,
    created_at TIMESTAMP(0) DEFAULT ${NOW}`,
  // Cobranças Pix (Asaas) das assinaturas
  faturas: `id SERIAL PRIMARY KEY, conta_id INTEGER NOT NULL, plano_id INTEGER, plano_nome TEXT, meses INTEGER NOT NULL DEFAULT 1,
    valor NUMERIC(12,2) NOT NULL, asaas_id TEXT UNIQUE, ambiente TEXT NOT NULL DEFAULT 'sandbox', status TEXT NOT NULL DEFAULT 'PENDING',
    vencimento DATE, pix_payload TEXT, pix_recebedor TEXT, pix_expira TEXT, liberado INTEGER NOT NULL DEFAULT 0, liberado_ate DATE,
    pago_em TIMESTAMP(0), verificado_em TIMESTAMP(0), criado_por INTEGER, descricao TEXT, created_at TIMESTAMP(0) DEFAULT ${NOW}`,
  asaas_eventos: `id TEXT PRIMARY KEY, evento TEXT, pagamento TEXT, recebido_em TIMESTAMP(0) DEFAULT ${NOW}`,
  // Valores de configuração da plataforma (ex.: nome do recebedor do Pix conferido)
  plataforma: 'chave TEXT PRIMARY KEY, valor TEXT',
  // Registro de ações sensíveis (pagamentos e painel do gestor)
  auditoria: `id SERIAL PRIMARY KEY, conta_id INTEGER, usuario_id INTEGER, acao TEXT NOT NULL, detalhes TEXT, ip TEXT, criado_em TIMESTAMP(0) DEFAULT ${NOW}`,
  // Equipamentos (rastreadores) passados da conta do dono para uma empresa cliente (venda/cessão pelo painel do gestor)
  transferencias_conta: `id SERIAL PRIMARY KEY, lote TEXT NOT NULL, equipamento_id INTEGER NOT NULL, imei TEXT, modelo TEXT, fabricante TEXT,
    chip_id INTEGER, chip_iccid TEXT, conta_origem_id INTEGER NOT NULL, conta_destino_id INTEGER NOT NULL, estoque_destino_id INTEGER,
    usuario_id INTEGER, observacao TEXT, criado_em TIMESTAMP(0) DEFAULT ${NOW}`,
  // Financeiro próprio do gestor (custos e receitas da gestão da plataforma) — ver src/financeiro-gestor.js
  gf_categorias: 'id SERIAL PRIMARY KEY, nome TEXT NOT NULL, tipo TEXT NOT NULL, UNIQUE (nome, tipo)',
  gf_fornecedores: `id SERIAL PRIMARY KEY, nome TEXT NOT NULL, documento TEXT, tipo TEXT, telefone TEXT, email TEXT, endereco TEXT, cidade TEXT,
    observacoes TEXT, ativo INTEGER NOT NULL DEFAULT 1, criado_em TIMESTAMP(0) DEFAULT ${NOW}`,
  gf_contas_bancarias: `id SERIAL PRIMARY KEY, nome TEXT NOT NULL, tipo TEXT NOT NULL DEFAULT 'banco', banco TEXT, agencia TEXT, conta TEXT,
    saldo_inicial NUMERIC(14,2) NOT NULL DEFAULT 0, ativo INTEGER NOT NULL DEFAULT 1, integracao TEXT, integracao_ambiente TEXT, integracao_chave TEXT,
    integracao_titular TEXT, saldo_real NUMERIC(14,2), saldo_real_em TIMESTAMP(0), sinc_em TIMESTAMP(0), sinc_desde DATE, sinc_ate DATE, sinc_erro TEXT,
    criado_em TIMESTAMP(0) DEFAULT ${NOW}`,
  gf_receber: `id SERIAL PRIMARY KEY, descricao TEXT NOT NULL, empresa_id INTEGER, categoria_id INTEGER, conta_bancaria_id INTEGER,
    parcela INTEGER, total_parcelas INTEGER, valor NUMERIC(14,2) NOT NULL, vencimento DATE NOT NULL, data_pagamento DATE, valor_pago NUMERIC(14,2),
    juros NUMERIC(14,2) NOT NULL DEFAULT 0, desconto NUMERIC(14,2) NOT NULL DEFAULT 0, forma_pagamento TEXT, status TEXT NOT NULL DEFAULT 'aberto',
    documento TEXT, observacoes TEXT, criado_em TIMESTAMP(0) DEFAULT ${NOW}`,
  gf_pagar: `id SERIAL PRIMARY KEY, descricao TEXT NOT NULL, fornecedor_id INTEGER, categoria_id INTEGER, conta_bancaria_id INTEGER,
    parcela INTEGER, total_parcelas INTEGER, valor NUMERIC(14,2) NOT NULL, vencimento DATE NOT NULL, data_pagamento DATE, valor_pago NUMERIC(14,2),
    juros NUMERIC(14,2) NOT NULL DEFAULT 0, desconto NUMERIC(14,2) NOT NULL DEFAULT 0, forma_pagamento TEXT, status TEXT NOT NULL DEFAULT 'aberto',
    documento TEXT, observacoes TEXT, criado_em TIMESTAMP(0) DEFAULT ${NOW}`,
  gf_transferencias: `id SERIAL PRIMARY KEY, conta_origem_id INTEGER NOT NULL, conta_destino_id INTEGER NOT NULL, valor NUMERIC(14,2) NOT NULL,
    data DATE NOT NULL, descricao TEXT, criado_em TIMESTAMP(0) DEFAULT ${NOW}`,
  // Extrato importado da conta Asaas vinculada (cada lançamento uma vez só)
  gf_movimentos_bancarios: `id SERIAL PRIMARY KEY, conta_bancaria_id INTEGER NOT NULL, externo_id TEXT NOT NULL, data DATE NOT NULL,
    valor NUMERIC(14,2) NOT NULL, saldo NUMERIC(14,2), tipo TEXT, descricao TEXT, pagamento_id TEXT, ignorar_resultado INTEGER NOT NULL DEFAULT 0,
    criado_em TIMESTAMP(0) DEFAULT ${NOW}, UNIQUE (conta_bancaria_id, externo_id)`,
  // Planos de assinatura (editados no painel do gestor; aparecem no site)
  planos: `id SERIAL PRIMARY KEY, nome TEXT NOT NULL, descricao TEXT, preco_mensal NUMERIC(12,2), sob_consulta INTEGER NOT NULL DEFAULT 0,
    limite_veiculos INTEGER, limite_usuarios INTEGER, recursos TEXT, destaque INTEGER NOT NULL DEFAULT 0, ordem INTEGER NOT NULL DEFAULT 0,
    ativo INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMP(0) DEFAULT ${NOW}`,
  // Registro de aceite do Termo de Uso (prova do consentimento)
  termos_aceites: `id SERIAL PRIMARY KEY, usuario_id INTEGER, conta_id INTEGER, nome TEXT, email TEXT, versao INTEGER NOT NULL, ip TEXT, navegador TEXT,
    aceito_em TIMESTAMP(0) DEFAULT ${NOW}`,
  // Conta ligada a uma empresa do LeandroLoc (ver src/leandroloc.js)
  leandroloc_config: `conta_id INTEGER PRIMARY KEY, chave_cifrada TEXT NOT NULL, chave_hash TEXT NOT NULL UNIQUE, empresa_nome TEXT,
    conectado_em TIMESTAMP(0) DEFAULT ${NOW}`,
  // Logo e imagem principal do site público
  site_imagens: `chave TEXT PRIMARY KEY, mime TEXT NOT NULL, dados BYTEA NOT NULL, atualizado_em TIMESTAMP(0) DEFAULT ${NOW}`,
};
// Colunas fora do esquema de telas (não aparecem nos formulários do CRUD)
const EXTRA_COLS = {
  // Cobrança por veículo: valor_veiculo × maior entre (veículos cadastrados) e minimo_veiculos
  contas: { observacoes: 'TEXT', valor_veiculo: 'NUMERIC(12,2)', minimo_veiculos: 'INTEGER' },
  planos: { minimo_veiculos: 'INTEGER' },
  faturas: { qtd_veiculos: 'INTEGER', valor_veiculo: 'NUMERIC(12,2)' },
  // Distância total do rastreador calculada pelo Traccar (km), de qual IMEI veio e quando — enviada ao LeandroLoc
  veiculos: { km_gps: 'DOUBLE PRECISION', km_gps_imei: 'TEXT', km_gps_em: 'TIMESTAMP(0)' },
  // gestor = 1: acessa o painel do gestor (só usuários da conta do dono)
  usuarios: { gestor: 'INTEGER NOT NULL DEFAULT 0', termos_versao: 'INTEGER', ultimo_acesso: 'TIMESTAMP(0)' },
  // Conta Asaas vinculada ao banco (src/conta-asaas.js): chave cifrada, saldo lido do Asaas e ponto da última sincronização
  bancos: { integracao: 'TEXT', integracao_ambiente: 'TEXT', integracao_chave: 'TEXT', integracao_titular: 'TEXT', saldo_real: 'NUMERIC(14,2)',
    saldo_real_em: 'TIMESTAMP(0)', sinc_em: 'TIMESTAMP(0)', sinc_desde: 'DATE', sinc_ate: 'DATE', sinc_erro: 'TEXT' },
};
const VIAGENS = `id SERIAL PRIMARY KEY, conta_id INTEGER NOT NULL, veiculo_id INTEGER, motorista_id INTEGER, inicio TIMESTAMP(0), fim TIMESTAMP(0), origem TEXT, destino TEXT,
  km DOUBLE PRECISION, vel_max DOUBLE PRECISION, vel_media DOUBLE PRECISION, paradas INTEGER, tempo_parado_min INTEGER, litros DOUBLE PRECISION`;

// Conta do dono do sistema (criada na primeira execução; recebe os dados que já existiam)
async function contaDono() {
  const c = await oneSistema('SELECT id FROM contas WHERE interna = 1 ORDER BY id LIMIT 1');
  if (c) return c.id;
  return (await oneSistema(`INSERT INTO contas (nome, interna, origem) VALUES ('MG-TRACK', 1, 'sistema') RETURNING id`)).id;
}

async function migrate() {
  schemaName = (await oneSistema('SELECT current_schema() s')).s || 'public';
  const cols = await querySistema(`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema()`);
  const have = {};
  for (const c of cols) (have[c.table_name] ||= new Set()).add(c.column_name);
  for (const [t, def] of Object.entries(SYSTEM_TABLES)) if (!have[t]) await querySistema(`CREATE TABLE IF NOT EXISTS ${t} (${def})`);
  if (!have.faturas) await querySistema('CREATE INDEX IF NOT EXISTS ix_faturas_conta ON faturas(conta_id, id DESC)');
  if (!have.termos_aceites) await querySistema('CREATE INDEX IF NOT EXISTS ix_termos_aceites_conta ON termos_aceites(conta_id)');
  for (const [table, ent] of Object.entries(E)) {
    if (!have[table]) {
      await querySistema(`CREATE TABLE IF NOT EXISTS ${table} (id SERIAL PRIMARY KEY, conta_id INTEGER NOT NULL, ${ent.fields.map(f => `"${f.name}" ${sqlType(f.type)}`).join(', ')},
        created_at TIMESTAMP(0) DEFAULT ${NOW}, updated_at TIMESTAMP(0) DEFAULT ${NOW})`);
      await querySistema(`CREATE INDEX IF NOT EXISTS ix_${table}_conta ON ${table}(conta_id)`);
      for (const f of ent.fields) if (f.type === 'ref') await querySistema(`CREATE INDEX IF NOT EXISTS ix_${table}_${f.name} ON ${table}("${f.name}")`);
    } else {
      const novos = ent.fields.filter(f => !have[table].has(f.name));
      if (novos.length) await querySistema(`ALTER TABLE ${table} ${novos.map(f => `ADD COLUMN IF NOT EXISTS "${f.name}" ${sqlType(f.type)}`).join(', ')}`);
      for (const f of novos) if (f.type === 'ref') await querySistema(`CREATE INDEX IF NOT EXISTS ix_${table}_${f.name} ON ${table}("${f.name}")`);
    }
  }
  if (!have.arquivos_dados) await querySistema('CREATE TABLE IF NOT EXISTS arquivos_dados (arquivo_id INTEGER PRIMARY KEY, conta_id INTEGER NOT NULL, dados BYTEA NOT NULL)');
  if (!have.viagens) await querySistema(`CREATE TABLE IF NOT EXISTS viagens (${VIAGENS})`);
  for (const [t, def] of Object.entries(TABELAS_CONTRATO)) if (!have[t]) {
    await querySistema(`CREATE TABLE IF NOT EXISTS ${t} (${def})`);
    if (t !== 'contrato_config') await querySistema(`CREATE INDEX IF NOT EXISTS ix_${t}_conta ON ${t}(conta_id, contrato_id)`);
  }
  for (const [t, def] of Object.entries(TABELAS_FINANCEIRO)) if (!have[t]) {
    await querySistema(`CREATE TABLE IF NOT EXISTS ${t} (${def})`);
    await querySistema(`CREATE INDEX IF NOT EXISTS ix_${t}_conta ON ${t}(conta_id, banco_id, data)`);
  }
  if (!have.equipamentos) await querySistema('CREATE UNIQUE INDEX IF NOT EXISTS ux_equipamentos_imei ON equipamentos(imei)');
  // O login é único em todo o sistema (o login identifica a conta da empresa)
  try { await querySistema('CREATE UNIQUE INDEX IF NOT EXISTS ux_usuarios_login ON usuarios (lower(login))'); }
  catch (e) { console.warn('[banco] há logins repetidos; índice único não criado:', e.message); }
  // Banco anterior ao modelo multiempresa: os dados existentes passam a ser da conta do dono
  const semConta = [...TENANT].filter(t => have[t] && !have[t].has('conta_id'));
  if (semConta.length) {
    const dono = await contaDono();
    for (const t of semConta) {
      await querySistema(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS conta_id INTEGER`);
      await querySistema(`UPDATE ${t} SET conta_id = ? WHERE conta_id IS NULL`, [dono]);
      await querySistema(`ALTER TABLE ${t} ALTER COLUMN conta_id SET NOT NULL`);
      await querySistema(`CREATE INDEX IF NOT EXISTS ix_${t}_conta ON ${t}(conta_id)`);
    }
    console.log(`Dados existentes vinculados à conta do dono (${semConta.length} tabelas).`);
  }
  // Depois do conta_id (o gestor inicial é procurado na conta do dono)
  for (const [t, colunas] of Object.entries(EXTRA_COLS)) {
    for (const [c, tipo] of Object.entries(colunas)) {
      if (have[t]?.has(c)) continue;
      await querySistema(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS ${c} ${tipo}`);
      // Banco que já tinha usuários: o administrador da conta do dono passa a ser gestor
      if (t === 'usuarios' && c === 'gestor' && have.usuarios) await tornarGestorInicial();
    }
  }
  if (!have.planos) await semearPlanos();
}

async function tornarGestorInicial() {
  const dono = await contaDono();
  const u = await oneSistema(`SELECT id FROM usuarios WHERE conta_id = ? AND ativo = 1 ORDER BY (lower(login) = lower(?)) DESC, id LIMIT 1`,
    [dono, process.env.ADMIN_LOGIN || 'admin']);
  if (u) await querySistema('UPDATE usuarios SET gestor = 1 WHERE id = ?', [u.id]);
}

// Planos iniciais (src/planos.js ou PLANOS_JSON); depois são editados no painel do gestor
async function semearPlanos() {
  const { iniciais } = require('./planos');
  let ordem = 0;
  for (const p of iniciais()) {
    await querySistema(`INSERT INTO planos (nome, descricao, preco_mensal, minimo_veiculos, limite_veiculos, limite_usuarios, recursos, destaque, ordem, ativo)
      VALUES (?,?,?,?,?,?,?,?,?,1)`, [p.nome, p.descricao, p.preco_mensal, p.minimo_veiculos, p.limite_veiculos, p.limite_usuarios, p.recursos.join('\n'), p.destaque ? 1 : 0, ++ordem]);
  }
}

// Dados padrão de uma conta nova (grupo de administradores e categorias de OS conforme mg-track-sistema.md §4)
async function prepararConta(contaId) {
  const grupo = await oneSistema(`INSERT INTO grupos_permissao (conta_id, nome, descricao, permissoes) VALUES (?, 'Administradores', 'Acesso total', 'Todos') RETURNING id`, [contaId]);
  for (const [nome, cor] of [['Buscar equipamento', '#8E44AD'], ['Instalação com bloqueio', '#3598DC'], ['Instalação simples', '#36C6D3'], ['Manutenção', '#F1C40F'], ['Retirada', '#E7505A']])
    await querySistema('INSERT INTO categorias_os (conta_id, nome, cor) VALUES (?, ?, ?)', [contaId, nome, cor]);
  await semearCategorias(contaId);
  return grupo.id;
}
// Categorias de pessoa do sistema de referência: cria as que faltam e define o comportamento das que já existem com o mesmo nome
async function semearCategorias(contaId) {
  for (const [nome, comp] of CATEGORIAS_PADRAO) {
    const r = await querySistema('UPDATE categorias_pessoa SET comportamento = COALESCE(comportamento, ?) WHERE conta_id = ? AND upper(trim(nome)) = ? RETURNING id', [comp, contaId, nome]);
    if (!r.length) await querySistema('INSERT INTO categorias_pessoa (conta_id, nome, comportamento) VALUES (?, ?, ?)', [contaId, nome, comp]);
  }
}

// Dados iniciais mínimos: somente o administrador (o banco começa zerado).
async function bootstrap() {
  // Recuperação de acesso: com ADMIN_RESET=1, redefine a senha do administrador para ADMIN_PASSWORD
  // (remova ADMIN_RESET depois de entrar, senão a senha volta a ser redefinida a cada inicialização).
  if (process.env.ADMIN_RESET === '1' && process.env.ADMIN_PASSWORD) {
    const login = process.env.ADMIN_LOGIN || 'admin';
    const u = await one('SELECT id, senha FROM usuarios WHERE login = ?', [login]);
    // Só redefine se a senha atual for diferente (cada instância serverless executa isto ao iniciar;
    // sem essa checagem as sessões abertas seriam derrubadas a cada nova instância)
    if (u && !checkPassword(process.env.ADMIN_PASSWORD, u.senha)) {
      await query('UPDATE usuarios SET senha = ?, ativo = 1, gestor = 1 WHERE id = ?', [hashPassword(process.env.ADMIN_PASSWORD), u.id]);
      await query('DELETE FROM sessoes WHERE usuario_id = ?', [u.id]);
      console.log(`Senha do usuário "${login}" redefinida via ADMIN_RESET.`);
    }
  }
  if ((await one('SELECT COUNT(*) n FROM usuarios')).n > 0) return;
  const dono = await contaDono();
  const grupo = await prepararConta(dono);
  await query(`INSERT INTO usuarios (conta_id, nome, login, email, senha, grupo_permissao_id, ativo, gestor) VALUES (?, 'Administrador', ?, NULL, ?, ?, 1, 1)`,
    [dono, process.env.ADMIN_LOGIN || 'admin', hashPassword(process.env.ADMIN_PASSWORD || 'admin123'), grupo]);
  console.log('Banco inicializado. Usuário administrador criado.');
}

let readyP = null;
// Roda fora de qualquer contexto de conta (as consultas de migração são de sistema)
const ready = () => (readyP ||= comoSistema(() => migrate().then(bootstrap)).catch(e => { readyP = null; throw e; }));

async function reset() {
  const tables = [...Object.keys(E), 'viagens', 'arquivos_dados', ...Object.keys(TABELAS_CONTRATO), ...Object.keys(SYSTEM_TABLES)];
  await query(`DROP TABLE IF EXISTS ${tables.join(', ')} CASCADE`);
  readyP = null;
  await ready();
}

// Senhas: scrypt com salt
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `scrypt$${salt}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function checkPassword(pw, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, salt, hash] = stored.split('$');
  const a = Buffer.from(hash, 'hex'), b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Datas no fuso de Brasília
const pad = n => String(n).padStart(2, '0');
const BRT_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
// Converte um instante (Date, ISO com fuso ou epoch) para "YYYY-MM-DD HH:MM:SS" no horário de Brasília
function toBrt(d) {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return null;
  const p = Object.fromEntries(BRT_FMT.formatToParts(dt).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}
const now = () => toBrt(new Date());
const today = () => now().slice(0, 10);
// Date "local" representando o horário de Brasília (para aritmética de calendário)
function nowDate() { const s = now(); return new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16), +s.slice(17, 19)); }
function fmtDate(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function fmtDateTime(d) { return `${fmtDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; }

module.exports = { query, one, querySistema, oneSistema, contexto, contaAtual, comConta, comoSistema, prepararConta, semearCategorias, contaDono, TENANT,
  ready, reset, getDriver, hashPassword, checkPassword, now, toBrt, today, nowDate, fmtDate, fmtDateTime, NOW, TODAY, TZ };
