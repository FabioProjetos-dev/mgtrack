// Aparência e textos do site público, editados no painel do gestor (adaptado do Gestão Locadora).
//  - Textos: plataforma.site_textos (JSON só com o que difere do padrão). {dias} = dias de teste grátis.
//    Formatos: texto (uma linha) | area (parágrafo) | linhas (um item por linha)
//              cards (ícone | título | texto, um por linha) | faq (pergunta | resposta, uma por linha)
//  - Cores: plataforma.site_cores → /api/site/tema.css (variáveis CSS usadas por css/site.css)
//  - Imagens: tabela site_imagens (logo, hero) → /api/site/imagem/:chave
const { querySistema } = require('./db');

const CAMPOS = [
  { secao: 'Topo da página' },
  { chave: 'hero_etiqueta', rotulo: 'Etiqueta acima do título', tipo: 'texto', padrao: 'Para empresas de rastreamento e gestores de frota' },
  { chave: 'hero_titulo', rotulo: 'Título principal', tipo: 'texto', padrao: 'Toda a sua operação de rastreamento' },
  { chave: 'hero_destaque', rotulo: 'Final do título (em destaque)', tipo: 'texto', padrao: 'em um só sistema.' },
  { chave: 'hero_sub', rotulo: 'Texto abaixo do título', tipo: 'area',
    padrao: 'Veículos no mapa em tempo real, rastreadores, chips, contratos, cobranças, ordens de serviço e atendimento, no computador ou no celular.' },
  { chave: 'hero_botao', rotulo: 'Botão principal', tipo: 'texto', padrao: 'Testar grátis por {dias} dias' },
  { chave: 'hero_garantias', rotulo: 'Garantias abaixo do botão (uma por linha)', tipo: 'linhas',
    padrao: 'Sem cartão de crédito\nSem fidelidade\nPronto para usar em minutos' },

  { secao: 'Seção "O problema"' },
  { chave: 'problema_sobre', rotulo: 'Etiqueta', tipo: 'texto', padrao: 'O problema' },
  { chave: 'problema_titulo', rotulo: 'Título', tipo: 'texto', padrao: 'Rastrear é só o começo da operação' },
  { chave: 'problema_sub', rotulo: 'Subtítulo', tipo: 'area', padrao: 'Quando mapa, estoque, financeiro e técnicos ficam em lugares diferentes, o prejuízo aparece no fim do mês.' },
  { chave: 'problema_cards', rotulo: 'Cartões (ícone | título | texto, um por linha)', tipo: 'cards', padrao: [
    '📡 | Rastreador que some do estoque | Sem controle por técnico e por região, aparelho extraviado e chip pago sem uso viram custo escondido.',
    '💸 | Mensalidade atrasada sem ninguém ver | Cliente inadimplente continua rastreado porque o financeiro não conversa com a operação.',
    '🛠️ | Instalação sem acompanhamento | Ordens de serviço no WhatsApp e no papel: ninguém sabe o que foi instalado, onde e por quem.',
  ].join('\n') },

  { secao: 'Funcionalidades' },
  { chave: 'func_sobre', rotulo: 'Etiqueta', tipo: 'texto', padrao: 'Funcionalidades' },
  { chave: 'func_titulo', rotulo: 'Título', tipo: 'texto', padrao: 'Tudo o que a sua empresa de rastreamento precisa' },
  { chave: 'func_sub', rotulo: 'Subtítulo', tipo: 'area', padrao: 'Da instalação do rastreador à cobrança da mensalidade, sem precisar de vários sistemas.' },
  { chave: 'func_cards', rotulo: 'Cartões (ícone | título | texto, um por linha)', tipo: 'cards', padrao: [
    '🗺️ | Monitoramento | Frota no mapa em tempo real, ignição, velocidade, cercas, alertas e eventos para tratar.',
    '🔒 | Comandos | Bloqueio e desbloqueio remoto, comandos em massa e fila para aparelhos desconectados.',
    '📦 | Equipamentos e chips | Estoque central e por técnico, transferências, vendas, chips e operadoras.',
    '🧰 | Ordens de serviço | Instalação, manutenção e retirada com técnico, agenda e baixa automática no estoque.',
    '💰 | Financeiro | Contratos em comodato ou plataforma, mensalidades, contas a pagar e receber, fluxo de caixa.',
    '🎧 | Atendimento | Atendimentos com protocolo, assistência 24h, sinistros, vistorias e NPS.',
    '📊 | Relatórios | Km, paradas, velocidade, offline, jornada de motorista, inadimplência e faturamento.',
    '📱 | Em qualquer lugar | Funciona no navegador do computador, tablet ou celular. Nada para instalar.',
  ].join('\n') },

  { secao: 'Rastreamento' },
  { chave: 'rast_etiqueta', rotulo: 'Etiqueta', tipo: 'texto', padrao: 'Rastreamento veicular' },
  { chave: 'rast_titulo', rotulo: 'Título', tipo: 'texto', padrao: 'Saiba onde está cada veículo, e de qual cliente' },
  { chave: 'rast_sub', rotulo: 'Texto', tipo: 'area', padrao: 'O MG-TRACK conversa com os rastreadores por um servidor de comunicação próprio, compatível com centenas de modelos.' },
  { chave: 'rast_itens', rotulo: 'Itens (um por linha)', tipo: 'linhas', padrao: [
    'Online, offline até 24h, até 36h e há mais de 36h',
    'Cliente, motorista e equipamento de cada veículo direto no mapa',
    'Eventos de ignição, pânico, bateria violada e cercas',
    'Atualização automática enquanto você usa o sistema',
  ].join('\n') },
  { chave: 'rast_cards', rotulo: 'Cartões ao lado (ícone | título | texto, um por linha)', tipo: 'cards', padrao: [
    '⚡ | Tempo real | Posições a cada poucos segundos no painel de monitoramento.',
    '🚨 | Alertas | Excesso de velocidade, entrada e saída de cerca e alarmes do aparelho.',
    '🧭 | Histórico | Rotas por ignição, paradas e quilometragem por período.',
    '🔧 | Saúde dos aparelhos | Equipamentos travados, sem posição ou com excesso de transmissões.',
  ].join('\n') },

  { secao: 'Planos' },
  { chave: 'planos_titulo', rotulo: 'Título', tipo: 'texto', padrao: 'Escolha o plano do tamanho da sua operação' },
  { chave: 'planos_sub', rotulo: 'Subtítulo', tipo: 'area', padrao: 'Todos os planos têm todos os módulos. Mude de plano quando a frota crescer.' },
  { chave: 'planos_nota', rotulo: 'Nota abaixo dos planos', tipo: 'area',
    padrao: 'Todos os planos começam com {dias} dias grátis com acesso a todas as funções, sem cartão de crédito e sem fidelidade.' },

  { secao: 'Perguntas frequentes' },
  { chave: 'faq_titulo', rotulo: 'Título', tipo: 'texto', padrao: 'Perguntas frequentes' },
  { chave: 'faq_itens', rotulo: 'Perguntas (pergunta | resposta, uma por linha)', tipo: 'faq', padrao: [
    'Preciso instalar alguma coisa? | Não. O sistema funciona no navegador do computador, tablet ou celular. É só criar a conta e entrar.',
    'Como funciona o teste grátis? | Você cria a conta e usa todas as funções do sistema por {dias} dias, sem informar cartão. Depois é só escolher um plano e pagar com Pix para continuar com os seus dados.',
    'Como pago a assinatura? | Pelo Pix, direto no sistema: você escolhe o plano, lê o QR Code no app do banco e o acesso é liberado na hora em que o pagamento é confirmado.',
    'Quais rastreadores são compatíveis? | A comunicação é feita por um servidor Traccar, compatível com os principais protocolos do mercado (GT06, Suntech, Teltonika, Coban e muitos outros). Fale com a gente para confirmar o seu modelo.',
    'Meus dados ficam separados dos de outras empresas? | Sim. Cada empresa acessa somente os próprios dados: clientes, veículos, equipamentos e financeiro não aparecem para mais ninguém.',
    'Posso cancelar quando quiser? | Sim. Não existe fidelidade: se não renovar, o acesso é suspenso no vencimento e os dados ficam guardados por 30 dias.',
  ].join('\n') },

  { secao: 'Chamada final' },
  { chave: 'cta_titulo', rotulo: 'Título', tipo: 'texto', padrao: 'Pronto para organizar a sua operação?' },
  { chave: 'cta_sub', rotulo: 'Texto', tipo: 'area', padrao: 'Crie a sua conta agora e comece a usar hoje mesmo.' },
  { chave: 'cta_botao', rotulo: 'Botão', tipo: 'texto', padrao: 'Começar teste grátis' },
];

const CHAVES = CAMPOS.filter(c => c.chave);
const POR_CHAVE = Object.fromEntries(CHAVES.map(c => [c.chave, c]));
const TAMANHO_MAX = { texto: 200, area: 600, linhas: 2000, cards: 5000, faq: 8000 };

const json = v => { try { const o = JSON.parse(v || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };

// Valores finais: personalizado quando existir, senão o padrão
function mesclarTextos(salvoJson) {
  const s = json(salvoJson), r = {};
  for (const c of CHAVES) r[c.chave] = typeof s[c.chave] === 'string' && s[c.chave].trim() ? s[c.chave] : c.padrao;
  return r;
}
// Só guarda o que difere do padrão (o resto acompanha futuras atualizações)
function limparTextos(body) {
  const r = {};
  for (const [chave, valor] of Object.entries(body || {})) {
    const c = POR_CHAVE[chave];
    if (!c || typeof valor !== 'string') continue;
    const v = valor.replace(/\r\n/g, '\n').trim();
    if (!v || v === c.padrao) continue;
    if (v.length > TAMANHO_MAX[c.tipo]) throw Object.assign(new Error(`O campo "${c.rotulo}" passou do limite de ${TAMANHO_MAX[c.tipo]} caracteres.`), { status: 400 });
    r[chave] = v;
  }
  return r;
}

/* ---------- Cores e imagens ---------- */

const CORES = [
  { chave: 'destaque', variavel: '--destaque', rotulo: 'Cor de destaque (botões, títulos em destaque)', padrao: '#36c6d3' },
  { chave: 'destaque_escuro', variavel: '--destaque-escuro', rotulo: 'Cor de destaque ao passar o mouse', padrao: '#22a6b2' },
  { chave: 'escuro', variavel: '--escuro', rotulo: 'Fundo escuro (topo, seções escuras)', padrao: '#18212b' },
];
const IMAGENS = {
  logo: { rotulo: 'Logo (substitui o "MG-TRACK" do topo)', ajuda: 'PNG com fundo transparente, de preferência horizontal (ex.: 400×100).' },
  hero: { rotulo: 'Imagem principal (topo da página inicial)', ajuda: 'JPG, PNG ou WebP, de preferência 1536×1024. Substitui o mapa ilustrativo.' },
};
const MAX_BYTES = 3 * 1024 * 1024;
const corValida = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim());

function lerCores(salvoJson) {
  const s = json(salvoJson), r = {};
  for (const c of CORES) r[c.chave] = corValida(s[c.chave]) ? s[c.chave].toLowerCase() : c.padrao;
  return r;
}
function limparCores(body) {
  const r = {};
  for (const c of CORES) {
    const v = body?.[c.chave];
    if (v === undefined || v === null || v === '') continue;
    if (!corValida(v)) throw Object.assign(new Error(`Cor inválida em "${c.rotulo}". Use o formato #RRGGBB.`), { status: 400 });
    if (v.toLowerCase() !== c.padrao) r[c.chave] = v.toLowerCase();
  }
  return r;
}

// Confere o tipo pelo conteúdo do arquivo (não pela extensão)
function detectarMime(b) {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 12 && b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

// { logo: '/api/site/imagem/logo?v=...', hero: null }
async function imagensAtuais() {
  const o = Object.fromEntries(Object.keys(IMAGENS).map(k => [k, null]));
  for (const l of await querySistema('SELECT chave, atualizado_em FROM site_imagens')) {
    if (l.chave in o) o[l.chave] = `/api/site/imagem/${l.chave}?v=${encodeURIComponent(String(l.atualizado_em).replace(/\D/g, ''))}`;
  }
  return o;
}

async function temaCss(coresJson) {
  const cores = lerCores(coresJson);
  const img = await imagensAtuais();
  let css = ':root{' + CORES.map(c => `${c.variavel}:${cores[c.chave]}`).join(';') + '}\n';
  if (img.logo) {
    css += `.marca img,.marca .marca-nome{display:none!important}
.marca::before{content:"";display:block;width:190px;height:44px;background:url("${img.logo}") left center/contain no-repeat}\n`;
  }
  return css;
}

module.exports = { CAMPOS, mesclarTextos, limparTextos, json, CORES, IMAGENS, MAX_BYTES, lerCores, limparCores, detectarMime, imagensAtuais, temaCss };
