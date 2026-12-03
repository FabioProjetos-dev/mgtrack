// Modelo do contrato (mesma lógica do LeandroLoc, adaptada ao contrato de rastreamento).
// O texto usa marcações simples:
//   # Título            ## Seção            **negrito**
//   {{contratante.nome}}  valor do contrato (sempre escapado)
//   {{#campo}}...{{/campo}}  só aparece se o campo tiver valor
//   {{^campo}}...{{/campo}}  só aparece se o campo estiver vazio
// A área de assinaturas é montada pelo sistema em {{assinaturas}}.
// As variáveis antigas dos modelos ({{RAZAO_SOCIAL_CLIENTE}}, {{CNPJ_EMPRESA}}...) continuam valendo.

const MODELO_PADRAO = `# CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE RASTREAMENTO VEICULAR Nº {{contrato.numero}}

Pelo presente instrumento particular, as partes abaixo qualificadas celebram este Contrato de Prestação de Serviços de Rastreamento Veicular, que se regerá pelas cláusulas e condições a seguir.

## Das partes

**CONTRATADA:** {{contratada.nome}}{{#contratada.documento}}, inscrita sob o nº {{contratada.documento}}{{/contratada.documento}}{{#contratada.endereco}}, com sede em {{contratada.endereco}}{{/contratada.endereco}}{{#contratada.telefone}}, telefone {{contratada.telefone}}{{/contratada.telefone}}{{#contratada.email}}, e-mail {{contratada.email}}{{/contratada.email}}.

**CONTRATANTE:** {{contratante.nome}}{{#contratante.cpf}}, CPF/CNPJ {{contratante.cpf}}{{/contratante.cpf}}{{#contratante.rg}}, RG {{contratante.rg}}{{/contratante.rg}}{{#contratante.endereco}}, residente ou sediado em {{contratante.endereco}}{{/contratante.endereco}}{{#contratante.telefone}}, telefone {{contratante.telefone}}{{/contratante.telefone}}{{#contratante.email}}, e-mail {{contratante.email}}{{/contratante.email}}.

## Cláusula {{clausula}} — Do objeto

O objeto deste contrato é a prestação, pela CONTRATADA, do serviço de rastreamento e monitoramento {{#contrato.servico}}"{{contrato.servico}}" {{/contrato.servico}}dos veículos abaixo, com a instalação do equipamento rastreador{{#contrato.modalidade}} na modalidade {{contrato.modalidade}}{{/contrato.modalidade}} e o acesso à plataforma de acompanhamento.

{{tabela_veiculos}}

## Cláusula {{clausula}} — Do prazo

{{#contrato.indeterminado}}O contrato é por **prazo indeterminado**, com início em {{contrato.data_inicio}}. Qualquer das partes poderá encerrá-lo a qualquer tempo, mediante aviso prévio por escrito, com o pagamento dos valores devidos até a data do encerramento e a devolução dos equipamentos em comodato.{{/contrato.indeterminado}}{{^contrato.indeterminado}}O contrato terá vigência de **{{contrato.data_inicio}} a {{contrato.data_fim}}**, podendo ser renovado por acordo entre as partes.{{/contrato.indeterminado}}

## Cláusula {{clausula}} — Do valor e do pagamento

O CONTRATANTE pagará à CONTRATADA **{{contrato.valor}}** ({{contrato.valor_extenso}}) por {{contrato.periodo}}, com pagamento {{contrato.cobranca}} e primeiro vencimento em {{contrato.primeiro_vencimento}}.{{^contrato.indeterminado}} O contrato soma {{contrato.parcelas}} parcela(s), no total de {{contrato.total}}.{{/contrato.indeterminado}}{{#contrato.taxa_instalacao}} A taxa de instalação e adesão é de **{{contrato.taxa_instalacao}}** ({{contrato.taxa_instalacao_extenso}}), paga uma única vez.{{/contrato.taxa_instalacao}}

Parágrafo único. O atraso no pagamento sujeita o CONTRATANTE à multa de {{contrato.multa_atraso}}% e a juros de {{contrato.juros_dia}}% ao dia sobre o valor em atraso, e autoriza a CONTRATADA a suspender o serviço até a regularização.

## Cláusula {{clausula}} — Dos equipamentos

Os equipamentos instalados {{#contrato.comodato}}são cedidos em comodato e continuam sendo de propriedade da CONTRATADA, devendo ser devolvidos ao final do contrato em perfeito estado, ressalvado o desgaste natural{{/contrato.comodato}}{{^contrato.comodato}}seguem as condições combinadas entre as partes{{/contrato.comodato}}. O CONTRATANTE não poderá retirar, desligar, violar ou transferir o equipamento sem autorização da CONTRATADA.

## Cláusula {{clausula}} — Das obrigações da contratada

São obrigações da CONTRATADA:
a) manter a plataforma de rastreamento disponível, ressalvadas as interrupções para manutenção e as falhas de terceiros (operadoras de telefonia e sinal de GPS);
b) prestar suporte técnico nos canais informados ao CONTRATANTE;
c) realizar a manutenção dos equipamentos com defeito de fabricação ou de funcionamento.

## Cláusula {{clausula}} — Das obrigações do contratante

São obrigações do CONTRATANTE:
a) efetuar os pagamentos nas datas de vencimento;
b) manter seus dados cadastrais atualizados;
c) apresentar o veículo para instalação, manutenção ou retirada do equipamento nas datas combinadas;
d) comunicar imediatamente à CONTRATADA o roubo, furto ou sinistro do veículo e a venda ou troca do veículo rastreado.

## Cláusula {{clausula}} — Da limitação de responsabilidade

O serviço de rastreamento é meio auxiliar de localização e não constitui seguro. A CONTRATADA não se responsabiliza por roubo, furto, danos ao veículo ou a terceiros, nem garante a recuperação do veículo.

## Cláusula {{clausula}} — Da rescisão

O descumprimento de qualquer cláusula deste contrato, inclusive o atraso no pagamento, autoriza a parte prejudicada a rescindi-lo, sem prejuízo da cobrança dos valores devidos e da devolução dos equipamentos em comodato.

{{#clausulas_adicionais}}## Cláusulas adicionais

{{clausulas_adicionais}}

{{/clausulas_adicionais}}{{#contrato.observacoes}}## Observações

{{contrato.observacoes}}

{{/contrato.observacoes}}## Do foro

Fica eleito o foro da comarca de {{contratada.cidade}} para dirimir quaisquer dúvidas oriundas deste contrato.

As partes declaram que leram e concordam com todas as cláusulas deste contrato e o assinam, reconhecendo como válidas tanto a assinatura à mão quanto a assinatura eletrônica, como prova de autoria e de concordância com o seu conteúdo.

{{contratada.cidade}}, {{contrato.data_extenso}}.

{{assinaturas}}`;

// Lista mostrada na tela de edição do modelo
const VARIAVEIS = [
  ['contrato.numero', 'Número do contrato'],
  ['contrato.data_inicio', 'Data de início'],
  ['contrato.data_fim', 'Data de término (vazio se indeterminado)'],
  ['contrato.indeterminado', 'Marca de prazo indeterminado (use em {{#...}})'],
  ['contrato.valor', 'Valor por período'],
  ['contrato.valor_extenso', 'Valor por extenso'],
  ['contrato.periodo', 'Período de cobrança (mês, ano...)'],
  ['contrato.cobranca', 'Forma de cobrança (mensal, anual...)'],
  ['contrato.primeiro_vencimento', 'Primeiro vencimento'],
  ['contrato.parcelas', 'Quantidade de parcelas'],
  ['contrato.total', 'Valor total do contrato'],
  ['contrato.taxa_instalacao', 'Taxa de instalação/adesão'],
  ['contrato.taxa_instalacao_extenso', 'Taxa de instalação por extenso'],
  ['contrato.servico', 'Serviço contratado'],
  ['contrato.modalidade', 'Modalidade (Comodato, Plataforma)'],
  ['contrato.comodato', 'Marca de comodato (use em {{#...}})'],
  ['contrato.qtd_veiculos', 'Quantidade de veículos'],
  ['contrato.multa_atraso', 'Multa por atraso (%)'],
  ['contrato.juros_dia', 'Juros ao dia (%)'],
  ['contrato.observacoes', 'Observações do contrato'],
  ['contrato.data_extenso', 'Data de início por extenso'],
  ['contratada.nome', 'Nome da sua empresa'],
  ['contratada.documento', 'CNPJ/CPF da sua empresa'],
  ['contratada.endereco', 'Endereço da sua empresa'],
  ['contratada.telefone', 'Telefone da sua empresa'],
  ['contratada.email', 'E-mail da sua empresa'],
  ['contratada.site', 'Site da sua empresa'],
  ['contratada.cidade', 'Cidade (foro)'],
  ['contratante.nome', 'Nome / razão social do cliente'],
  ['contratante.cpf', 'CPF/CNPJ do cliente'],
  ['contratante.rg', 'RG do cliente'],
  ['contratante.endereco', 'Endereço completo do cliente'],
  ['contratante.telefone', 'Telefone do cliente'],
  ['contratante.email', 'E-mail do cliente'],
  ['veiculo.placa', 'Placa (primeiro veículo)'],
  ['veiculo.descricao', 'Marca e modelo (primeiro veículo)'],
  ['veiculo.chassi', 'Chassi (primeiro veículo)'],
  ['veiculo.renavam', 'RENAVAM (primeiro veículo)'],
  ['tabela_veiculos', 'Tabela com todos os veículos do contrato'],
  ['clausulas_adicionais', 'Cláusulas adicionais (tela Modelos de contrato)'],
  ['assinaturas', 'Área de assinaturas'],
  ['clausula', 'Número da cláusula (1ª, 2ª... conta sozinho)'],
];

// Campos que o contrato precisa ter. Em cada grupo basta um deles.
const OBRIGATORIAS = [
  ['contrato.numero', 'PEDIDO_NUMERO'], ['contrato.data_inicio'], ['contrato.valor', 'VALOR_SERVICO'], ['contratada.nome', 'RAZAO_SOCIAL_EMPRESA'],
  ['contratante.nome', 'RAZAO_SOCIAL_CLIENTE'], ['contratante.cpf', 'CPF_CNPJ_CLIENTE'], ['assinaturas'],
];

const temVar = (texto, nome) => new RegExp('\\{\\{\\s*' + nome.replace(/\./g, '\\.') + '\\s*\\}\\}').test(String(texto || ''));
// Devolve a lista dos campos obrigatórios que sumiram do texto
const faltandoObrigatorias = texto => OBRIGATORIAS.filter(g => !g.some(n => temVar(texto, n))).map(g => '{{' + g[0] + '}}');

// Periodicidade: meses ou dias por período
const PERIODOS = {
  Mensal: { meses: 1, nome: 'mês', cobranca: 'mensal' }, Bimestral: { meses: 2, nome: 'bimestre', cobranca: 'bimestral' },
  Trimestral: { meses: 3, nome: 'trimestre', cobranca: 'trimestral' }, Semestral: { meses: 6, nome: 'semestre', cobranca: 'semestral' },
  Anual: { meses: 12, nome: 'ano', cobranca: 'anual' }, Quinzenal: { dias: 14, nome: 'quinzena', cobranca: 'quinzenal' },
  Semanal: { dias: 7, nome: 'semana', cobranca: 'semanal' },
};
const periodo = p => PERIODOS[p] || PERIODOS.Mensal;
function somarDias(iso, n) {
  const d = new Date(String(iso).slice(0, 10) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// Soma n períodos mantendo o dia (31/01 + 1 mês = 28 ou 29/02)
function somarPeriodo(iso, per, n) {
  const p = periodo(per);
  if (p.dias) return somarDias(iso, p.dias * n);
  const [a, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  const meses = p.meses * n, ultimo = new Date(Date.UTC(a, m - 1 + meses + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + meses, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const moeda = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = s => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : '');
const dataExtenso = s => (s ? new Date(String(s).slice(0, 10) + 'T12:00:00Z')
  .toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
// Datas do banco vêm no horário de Brasília (sem fuso)
const dataHora = d => (d ? `${dataBR(d)} ${String(d).slice(11, 16)}` : '');

function valorPorExtenso(valor) {
  const un = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze',
    'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
  const dz = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  const ct = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];
  const ate999 = n => {
    if (n === 0) return '';
    if (n === 100) return 'cem';
    const c = Math.floor(n / 100), r = n % 100, partes = [];
    if (c) partes.push(ct[c]);
    if (r < 20) { if (r) partes.push(un[r]); } else partes.push(dz[Math.floor(r / 10)] + (r % 10 ? ' e ' + un[r % 10] : ''));
    return partes.join(' e ');
  };
  valor = Number(valor) || 0;
  const inteiro = Math.floor(valor), cent = Math.round((valor - inteiro) * 100);
  const mil = Math.floor(inteiro / 1000), resto = inteiro % 1000, milhao = Math.floor(mil / 1000), milR = mil % 1000;
  const partes = [];
  if (milhao) partes.push(ate999(milhao) + (milhao === 1 ? ' milhão' : ' milhões'));
  if (milR) partes.push(milR === 1 ? 'mil' : ate999(milR) + ' mil');
  if (resto) partes.push(ate999(resto));
  let txt = partes.join((resto && resto < 100) || (resto % 100 === 0 && resto) ? ' e ' : ' ');
  if (inteiro) txt += inteiro === 1 ? ' real' : ' reais';
  if (cent) txt += (inteiro ? ' e ' : '') + ate999(cent) + (cent === 1 ? ' centavo' : ' centavos');
  return txt || 'zero real';
}

/* Valores do modelo a partir do contrato, cliente, veículos e dados da empresa */
function montarDados({ contrato: c, cliente: cl, veiculos = [], empresa: e, config: cfg = {}, servico, primeiroVencimento, hoje = '' }) {
  const pct = v => String(v ?? 0).replace('.', ',');
  const indeterminado = !!c.prazo_indeterminado, p = periodo(c.periodicidade), v1 = veiculos[0] || {};
  const qtd = Number(c.qtd_parcelas) || 0;
  const dados = {
    contrato: {
      numero: c.numero || c.id,
      data_inicio: dataBR(c.data_inicio),
      data_fim: indeterminado ? '' : dataBR(c.data_fim),
      indeterminado: indeterminado ? 'sim' : '',
      valor: moeda(c.valor_mensal),
      valor_extenso: valorPorExtenso(c.valor_mensal),
      periodo: p.nome, cobranca: p.cobranca,
      primeiro_vencimento: dataBR(primeiroVencimento || c.primeiro_vencimento || c.data_inicio),
      parcelas: qtd || '',
      total: moeda(Number(c.valor_mensal) * qtd),
      taxa_instalacao: Number(c.taxa_instalacao) > 0 ? moeda(c.taxa_instalacao) : '',
      taxa_instalacao_extenso: Number(c.taxa_instalacao) > 0 ? valorPorExtenso(c.taxa_instalacao) : '',
      servico: servico?.nome || '',
      modalidade: c.modalidade || '',
      comodato: c.modalidade === 'Comodato' ? 'sim' : '',
      qtd_veiculos: veiculos.length || c.qtd_veiculos || '',
      multa_atraso: pct(cfg.multa_atraso ?? 2),
      juros_dia: pct(cfg.juros_dia ?? 0.033),
      observacoes: c.observacoes || '',
      data_extenso: dataExtenso(c.data_inicio),
    },
    contratada: {
      nome: e.razao_social || e.nome || '',
      documento: e.cnpj || e.documento || '',
      endereco: e.endereco || '',
      telefone: e.telefone || '',
      email: e.email || '',
      site: e.site || '',
      cidade: cfg.cidade_foro || e.cidade || '________________',
    },
    contratante: {
      nome: cl.nome || '',
      cpf: cl.cpf_cnpj || '',
      rg: cl.rg || '',
      endereco: [[cl.endereco, cl.numero].filter(Boolean).join(', '), cl.complemento, cl.bairro, cl.cidade, cl.uf].filter(Boolean).join(', ') + (cl.cep ? ' — CEP ' + cl.cep : ''),
      telefone: cl.telefone || '',
      email: cl.email || '',
    },
    veiculo: { placa: v1.placa || '', descricao: [v1.marca, v1.modelo].filter(Boolean).join(' '), chassi: v1.chassi || '', renavam: v1.renavam || '' },
    veiculos,
    clausulas_adicionais: cfg.clausulas || '',
  };
  // Variáveis antigas dos modelos de contrato (as mesmas dos documentos do pedido)
  Object.assign(dados, {
    QUEBRA_DE_PAGINA: '', DATA_HOJE: dataBR(hoje), PEDIDO_NUMERO: dados.contrato.numero,
    DESCRICAO_SERVICO: dados.contrato.servico, SERVICO: dados.contrato.servico, DURACAO_CONTRATO: qtd ? `${qtd} ${p.nome === 'mês' ? 'meses' : 'parcelas'}` : 'prazo indeterminado',
    OBS_CONTRATO: dados.contrato.observacoes, VALOR_SERVICO: dados.contrato.valor, VALOR_TOTAL: dados.contrato.total, EQUIPAMENTO: '', VALOR_FIPE: '',
    RAZAO_SOCIAL_CLIENTE: dados.contratante.nome, NOME_FANTASIA_CLIENTE: cl.nome_fantasia || '', CPF_CNPJ_CLIENTE: dados.contratante.cpf, RG_CLIENTE: dados.contratante.rg,
    DATA_NASCIMENTO_CLIENTE: dataBR(cl.data_nascimento), ENDERECO_CLIENTE: dados.contratante.endereco, CIDADE_CLIENTE: cl.cidade || '', ESTADO_CLIENTE: cl.uf || '',
    EMAIL_CLIENTE: dados.contratante.email, CONTATO_CLIENTE: dados.contratante.telefone, ASSINATURA_CLIENTE: '', ASSINATURA_EMPRESA: '',
    VEICULO: dados.veiculo.descricao, VEICULO_DESCRICAO: dados.veiculo.descricao, VEICULO_PLACA: dados.veiculo.placa, VEICULO_CHASSI: dados.veiculo.chassi, VEICULO_RENAVAM: dados.veiculo.renavam,
    RAZAO_SOCIAL_EMPRESA: dados.contratada.nome, NOME_FANTASIA_EMPRESA: e.nome_fantasia || '', ENDERECO_EMPRESA: dados.contratada.endereco, CNPJ_EMPRESA: dados.contratada.documento,
    SITE_EMPRESA: dados.contratada.site, EMAIL_EMPRESA: dados.contratada.email,
  });
  return dados;
}

const valorDe = (dados, caminho) => caminho.split('.').reduce((o, k) => (o == null ? undefined : o[k]), dados);
const temValor = v => v !== undefined && v !== null && String(v).trim() !== '';

function tabelaVeiculos(vs) {
  if (!vs.length) return '<p><em>Veículos: conforme relação de veículos do CONTRATANTE cadastrada na plataforma.</em></p>';
  const cel = s => `<td>${esc(s)}</td>`;
  return `<table class="doc-tabela"><tr><th>Placa</th><th>Marca/Modelo</th><th>Ano</th><th>Cor</th><th>Chassi</th><th>RENAVAM</th></tr>
    ${vs.map(v => `<tr>${cel(v.placa)}${cel([v.marca, v.modelo].filter(Boolean).join(' '))}${cel(v.ano || '')}${cel(v.cor || '')}${cel(v.chassi || '')}${cel(v.renavam || '')}</tr>`).join('')}</table>`;
}

/*
  Gera o HTML do contrato (sem a área de assinaturas, que entra no marcador).
  O texto do modelo é escapado antes de tudo: ninguém consegue colocar HTML pelo modelo.
*/
const MARCA_ASSINATURAS = '<!--assinaturas-->';
const QUEBRA = '<div class="quebra-pagina"></div>';

function renderizarCorpo(modelo, dados) {
  let t = esc(String(modelo || MODELO_PADRAO).replace(/\r\n?/g, '\n'));
  // Blocos condicionais (repete até não sobrar nenhum, para permitir blocos dentro de blocos)
  const bloco = /\{\{([#^])([\w.]+)\}\}([\s\S]*?)\{\{\/\2\}\}/;
  for (let i = 0; i < 200 && bloco.test(t); i++) {
    t = t.replace(bloco, (_, tipo, nome, dentro) => (tipo === '#') === temValor(valorDe(dados, nome)) ? dentro : '');
  }
  // Numera as cláusulas na ordem em que aparecem (depois de tirar os blocos ocultos)
  let n = 0;
  t = t.replace(/\{\{\s*clausula\s*\}\}/g, () => `${++n}ª`);
  const especiais = { tabela_veiculos: tabelaVeiculos(dados.veiculos || []), tabela_veiculo: tabelaVeiculos(dados.veiculos || []), assinaturas: MARCA_ASSINATURAS, QUEBRA_DE_PAGINA: QUEBRA };
  const sub = s => s.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, nome) => {
    if (especiais[nome] !== undefined) return especiais[nome];
    const v = valorDe(dados, nome);
    return v === undefined || typeof v === 'object' ? '' : esc(v);
  });
  const negrito = s => s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  const blocos = t.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean);
  let html = blocos.map(b => {
    if (/^#\s/.test(b)) return `<h1>${negrito(sub(b.replace(/^#\s+/, '')))}</h1>`;
    if (/^##\s/.test(b)) return `<h2>${negrito(sub(b.replace(/^##\s+/, '')))}</h2>`;
    const s = sub(b);
    if (/^\s*(<table|<p><em>|<!--assinaturas-->|<div class="quebra-pagina">)/.test(s) && !/\n/.test(b)) return s;
    return `<p>${negrito(s).replace(/\n/g, '<br>')}</p>`;
  }).join('\n');
  if (!html.includes(MARCA_ASSINATURAS)) html += '\n' + MARCA_ASSINATURAS;
  return html;
}

/*
  Área de assinaturas. A do cliente é preenchida quando ele assina pelo celular;
  a da empresa vem da assinatura padrão cadastrada.
*/
function blocoAssinaturas({ dados, empresa, cliente, manual }) {
  // Versão para baixar e assinar à mão ou pelo gov.br: só as linhas, com testemunhas
  if (manual) {
    const linha = (papel, nome, doc) => `<div class="assin-caixa"><div class="assin-area"></div>
      <div class="assin-linha"><strong>${esc(papel)}</strong>${nome ? '<br>' + esc(nome) : ''}${doc ? '<br>' + esc(doc) : ''}</div></div>`;
    return `<div class="assinaturas-eletronicas">
        ${linha('CONTRATADA', dados.contratada.nome, dados.contratada.documento)}
        ${linha('CONTRATANTE', dados.contratante.nome, dados.contratante.cpf ? 'CPF/CNPJ ' + dados.contratante.cpf : '')}
      </div>
      <div class="assinaturas-eletronicas">${linha('TESTEMUNHA 1', 'Nome:', 'CPF:')}${linha('TESTEMUNHA 2', 'Nome:', 'CPF:')}</div>`;
  }
  const caixa = (papel, nome, doc, a, representante) => `<div class="assin-caixa">
      <div class="assin-area">${a?.imagem ? `<img src="${esc(a.imagem)}" alt="Assinatura de ${esc(representante || nome)}">` : '<span class="assin-vazia">Aguardando assinatura</span>'}</div>
      <div class="assin-linha"><strong>${esc(papel)}</strong><br>${esc(nome)}${doc ? '<br>' + esc(doc) : ''}${representante ? '<br>por ' + esc(representante) : ''}
      ${a?.em ? `<br><span class="assin-registro">Assinado eletronicamente em ${esc(dataHora(a.em))}${a.ip ? ' · IP ' + esc(a.ip) : ''}</span>` : ''}</div>
    </div>`;
  return `<div class="assinaturas-eletronicas">
    ${caixa('CONTRATADA', dados.contratada.nome, dados.contratada.documento, empresa, empresa?.imagem ? empresa.nome : '')}
    ${caixa('CONTRATANTE', dados.contratante.nome, dados.contratante.cpf ? 'CPF/CNPJ ' + dados.contratante.cpf : '', cliente)}
  </div>`;
}

const montarDocumento = (corpo, assinaturas, rodape = '') => `<div class="doc-impressao doc-contrato">${corpo.replace(MARCA_ASSINATURAS, assinaturas)}${rodape}</div>`;

module.exports = {
  MODELO_PADRAO, VARIAVEIS, OBRIGATORIAS, PERIODOS, faltandoObrigatorias, montarDados, renderizarCorpo, blocoAssinaturas, montarDocumento,
  valorPorExtenso, dataHora, somarPeriodo, somarDias, esc,
};
