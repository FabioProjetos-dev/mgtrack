// Configurações da plataforma (tabela "plataforma"), editadas no painel do gestor.
// Enquanto não forem salvas no painel, valem as variáveis de ambiente (ver .env.example).
const { querySistema, oneSistema, today } = require('./db');
const termosPadrao = require('./termos');

async function ler() {
  const p = {};
  for (const l of await querySistema('SELECT chave, valor FROM plataforma')) p[l.chave] = l.valor;
  return p;
}
async function salvar(valores) {
  for (const [chave, valor] of Object.entries(valores)) {
    if (valor === null || valor === undefined) await querySistema('DELETE FROM plataforma WHERE chave = ?', [chave]);
    else await querySistema('INSERT INTO plataforma (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor', [chave, String(valor)]);
  }
}
const valor = async chave => (await oneSistema('SELECT valor FROM plataforma WHERE chave = ?', [chave]))?.valor ?? null;

function config(p) {
  const dias = parseInt(p.dias_teste ?? process.env.DIAS_TESTE ?? '7', 10);
  return {
    suporte_contato: p.suporte_contato ?? process.env.SUPORTE_CONTATO ?? '',
    whatsapp: String(p.whatsapp ?? process.env.WHATSAPP_SUPORTE ?? '').replace(/\D/g, ''),
    cadastro_aberto: (p.cadastro_aberto ?? process.env.CADASTRO_ABERTO) !== 'false',
    leandroloc_url: p.leandroloc_url ?? '',
    dias_teste: Math.min(Math.max(dias || 7, 1), 90),
  };
}
const lerConfig = async () => config(await ler());

// Termo de Uso vigente: o texto salvo no painel ou o padrão de src/termos.js
function termos(p) {
  return {
    texto: p.termos_texto || termosPadrao.TEXTO,
    versao: parseInt(p.termos_versao || termosPadrao.VERSAO, 10),
    atualizado_em: p.termos_atualizado_em || termosPadrao.ATUALIZADO_EM,
  };
}
const lerTermos = async () => termos(await ler());

async function salvarTermos(texto, novaVersao) {
  const atual = await lerTermos();
  await salvar({ termos_texto: texto, termos_atualizado_em: today(), termos_versao: novaVersao ? atual.versao + 1 : atual.versao });
  return lerTermos();
}

module.exports = { ler, salvar, valor, config, lerConfig, termos, lerTermos, salvarTermos };
