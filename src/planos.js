// Planos de assinatura do MG-TRACK. Ficam na tabela "planos" e são editados no painel do gestor (Planos).
// Na primeira execução a tabela é preenchida com os planos abaixo (ou com PLANOS_JSON, se definida).
// Cobrança mensal por veículo cadastrado, com um mínimo de veículos cobrados.
// preco_mensal = preço por veículo por mês (o nome da coluna ficou do modelo antigo).
const PADRAO = [
  { nome: 'Essencial', descricao: 'Para quem está começando a operar rastreamento.',
    preco_mensal: 4.9, minimo_veiculos: 30, limite_veiculos: null, limite_usuarios: 3, destaque: false,
    recursos: ['Todos os módulos do sistema', 'Até 3 usuários', 'Suporte por WhatsApp'] },
  { nome: 'Profissional', descricao: 'Para empresas de rastreamento em crescimento.',
    preco_mensal: 3.9, minimo_veiculos: 100, limite_veiculos: null, limite_usuarios: 10, destaque: true,
    recursos: ['Todos os módulos do sistema', 'Até 10 usuários', 'Suporte por WhatsApp'] },
  { nome: 'Empresarial', descricao: 'Para operações grandes.',
    preco_mensal: 2.9, minimo_veiculos: 300, limite_veiculos: null, limite_usuarios: null, destaque: false,
    recursos: ['Todos os módulos do sistema', 'Usuários ilimitados', 'Suporte prioritário'] },
];

const inteiro = v => (v === null || v === undefined || v === '' ? null : Math.max(parseInt(v, 10) || 0, 0) || null);

// Planos para semear a tabela na primeira execução
function iniciais() {
  let fonte = PADRAO;
  if (process.env.PLANOS_JSON) {
    try { fonte = JSON.parse(process.env.PLANOS_JSON); } catch { throw new Error('PLANOS_JSON não é um JSON válido.'); }
    if (!Array.isArray(fonte) || !fonte.length) throw new Error('PLANOS_JSON deve ser uma lista com pelo menos um plano.');
  }
  return fonte.map(p => ({
    nome: String(p.nome || 'Plano'), descricao: String(p.descricao || ''), preco_mensal: Math.round(Number(p.preco_veiculo ?? p.preco_mensal) * 100) / 100 || null,
    minimo_veiculos: inteiro(p.minimo_veiculos),
    limite_veiculos: inteiro(p.limite_veiculos), limite_usuarios: inteiro(p.limite_usuarios), destaque: !!p.destaque,
    recursos: Array.isArray(p.recursos) ? p.recursos.map(String) : [],
  }));
}

// O que vai para o site e para o pagamento
const publico = p => ({
  id: p.id, nome: p.nome, descricao: p.descricao || '', preco_mensal: p.preco_mensal === null ? null : Number(p.preco_mensal),
  preco_veiculo: p.preco_mensal === null ? null : Number(p.preco_mensal), minimo_veiculos: p.minimo_veiculos || 0,
  sob_consulta: !!p.sob_consulta || !(Number(p.preco_mensal) > 0), limite_veiculos: p.limite_veiculos, limite_usuarios: p.limite_usuarios,
  destaque: !!p.destaque, recursos: String(p.recursos || '').split('\n').map(s => s.trim()).filter(Boolean),
});

// Carregado sob demanda (db.js usa iniciais() durante a migração)
const db = () => require('./db');
async function lista() {
  return (await db().querySistema('SELECT * FROM planos WHERE ativo = 1 ORDER BY ordem, preco_mensal NULLS LAST, id')).map(publico);
}
async function buscar(id) {
  const n = parseInt(id, 10);
  const p = n && await db().oneSistema('SELECT * FROM planos WHERE id = ?', [n]);
  return p ? publico(p) : null;
}
// O teste grátis usa o plano mais completo (maior mensalidade mínima: preço por veículo × mínimo), sem limites
async function maisCompleto() {
  const p = await db().oneSistema('SELECT * FROM planos WHERE ativo = 1 AND sob_consulta = 0 AND preco_mensal > 0 ORDER BY preco_mensal * GREATEST(COALESCE(minimo_veiculos, 0), 1) DESC, ordem DESC, id LIMIT 1');
  return p ? publico(p) : null;
}

// Mensalidade: preço por veículo × maior entre os veículos cadastrados e o mínimo (pelo menos 1 veículo)
function veiculosCobrados(qtd, minimo) { return Math.max(parseInt(qtd, 10) || 0, parseInt(minimo, 10) || 0, 1); }
function mensalidade(precoVeiculo, qtd, minimo) { return Math.round(Number(precoVeiculo || 0) * veiculosCobrados(qtd, minimo) * 100) / 100; }

module.exports = { iniciais, lista, buscar, maisCompleto, publico, veiculosCobrados, mensalidade };
