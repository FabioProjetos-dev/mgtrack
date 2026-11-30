// Financeiro próprio do gestor do MG-TRACK (custos e receitas da gestão da plataforma).
// Mesmas telas e regras do financeiro do gestor do Gestão Locadora (LeandroLoc): contas a receber e a pagar,
// caixa e bancos (extrato, transferências, conta Asaas vinculada), categorias e fornecedores. API em /api/gestor/financeiro/*.

const fApi = (path, opts) => gApi('/financeiro' + path, opts);
const nfMoeda = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const moeda = v => 'R$ ' + nfMoeda.format(Number(v) || 0);
const diasEntre = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
const inicioMesISO = () => todayISO().slice(0, 8) + '01';
const fimMesISO = () => { const d = new Date(); return isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
const fCampo = (form, nome) => form.elements[nome]?.closest('.form-grid > div');
const opcoesDe = (lista, rotulo = 'nome') => lista.map(x => [x.id, x[rotulo]]);

const SITUACOES = {
  aberto: ['Em aberto', 'info'], atrasado: ['Atrasado', 'danger'], pago: ['Pago', 'success'], cancelado: ['Cancelado', ''],
};
const situacaoLbl = (s, verboPassado) => { const [t, c] = SITUACOES[s] || [s, '']; return lbl(s === 'pago' ? verboPassado : t, c); };

const TIPOS_FIN = {
  receber: {
    endpoint: '/receber', titulo: 'Contas a receber', singular: 'conta a receber', parte: 'empresa', rotuloParte: 'Empresa cliente',
    fonteParte: 'empresas', tipoCat: 'receita', verbo: 'Receber', verboPassado: 'Recebido', icone: 'fa-hand-holding-dollar',
  },
  pagar: {
    endpoint: '/pagar', titulo: 'Contas a pagar', singular: 'conta a pagar', parte: 'fornecedor', rotuloParte: 'Fornecedor',
    fonteParte: 'fornecedores', tipoCat: 'despesa', verbo: 'Pagar', verboPassado: 'Pago', icone: 'fa-money-bill-transfer',
  },
};

// Listas dos formulários (categorias, fornecedores, empresas, contas, multa/juros)
async function opcoesFin() { return fApi('/opcoes'); }

/* ───────────── Baixa (recebimento/pagamento) ───────────── */

async function modalBaixa(tipo, titulo, depois) {
  const t = TIPOS_FIN[tipo], op = await opcoesFin(), hj = todayISO();
  const atraso = Math.max(0, diasEntre(titulo.vencimento, hj));
  let jurosSugerido = 0;
  if (tipo === 'receber' && atraso > 0) {
    const multa = (op.config.multa_atraso_pct || 0) / 100, jdia = (op.config.juros_dia_pct || 0) / 100;
    jurosSugerido = Math.round((titulo.valor * multa + titulo.valor * jdia * atraso) * 100) / 100;
  }
  const r = await gForm({
    title: `${t.verbo}: ${titulo.descricao}`, saveText: 'Confirmar ' + t.verbo.toLowerCase(),
    before: `<div class="alert alert-info"><i class="fa fa-circle-info"></i><div>
      ${titulo[t.parte + '_nome'] ? `${t.rotuloParte}: <b>${esc(titulo[t.parte + '_nome'])}</b> · ` : ''}
      Vencimento: <b ${atraso > 0 ? 'style="color:#e7505a"' : ''}>${fmt.date(titulo.vencimento)}</b>${atraso > 0 ? ` (${atraso} dia(s) de atraso)` : ''} ·
      Valor original: <b>${moeda(titulo.valor)}</b></div></div>`,
    values: {
      data_pagamento: hj, forma_pagamento: titulo.forma_pagamento || 'PIX', juros: jurosSugerido || '',
      conta_bancaria_id: titulo.conta_bancaria_id || (op.contas.length === 1 ? op.contas[0].id : ''), gerar_saldo: true,
      vencimento_saldo: titulo.vencimento < hj ? hj : titulo.vencimento,
    },
    fields: [
      { name: 'data_pagamento', label: 'Data do ' + (tipo === 'receber' ? 'recebimento' : 'pagamento'), type: 'date', req: true },
      { name: 'conta_bancaria_id', label: 'Conta / caixa', type: 'select', options: opcoesDe(op.contas), req: true },
      { name: 'forma_pagamento', label: 'Forma de pagamento', type: 'select', options: op.formas.map(f => [f, f]) },
      { name: 'juros', label: 'Juros / multa', type: 'money', help: atraso > 0 && tipo === 'receber' ? `Sugerido pela multa (${op.config.multa_atraso_pct}%) e juros ao dia (${op.config.juros_dia_pct}%)` : '' },
      { name: 'desconto', label: 'Desconto', type: 'money' },
      { name: 'valor_pago', label: 'Valor ' + t.verboPassado.toLowerCase(), type: 'money', req: true },
      { name: 'gerar_saldo', label: 'Se o valor for menor, gerar novo lançamento com o saldo restante', type: 'checkbox', full: true },
      { name: 'vencimento_saldo', label: 'Vencimento do saldo restante', type: 'date' },
      { name: 'observacao_baixa', label: 'Observação', full: true },
    ],
    afterRender: form => {
      const n = nome => Number(form.elements[nome].value) || 0;
      const calc = () => { form.valor_pago.value = Math.max(0, Math.round((titulo.valor + n('juros') - n('desconto')) * 100) / 100).toFixed(2); };
      const mostrarSaldo = () => {
        const parcial = n('valor_pago') < titulo.valor + n('juros') - n('desconto') - 0.009;
        fCampo(form, 'gerar_saldo').hidden = !parcial;
        fCampo(form, 'vencimento_saldo').hidden = !parcial || !form.gerar_saldo.checked;
      };
      form.juros.addEventListener('input', () => { calc(); mostrarSaldo(); });
      form.desconto.addEventListener('input', () => { calc(); mostrarSaldo(); });
      form.valor_pago.addEventListener('input', mostrarSaldo);
      form.gerar_saldo.addEventListener('change', mostrarSaldo);
      calc(); mostrarSaldo();
    },
    onSave: d => fApi(`${t.endpoint}/${titulo.id}/baixar`, { method: 'POST', body: d }),
  });
  if (!r) return;
  toast(r.restante ? `${t.verboPassado} parcialmente. Saldo de ${moeda(r.restante.valor)} lançado.` : `${t.verboPassado} com sucesso.`);
  depois?.();
  if (tipo === 'receber' && await confirmDialog('Deseja imprimir o recibo?', { okText: 'Imprimir recibo' })) {
    imprimirRecibo({ ...titulo, ...r.titulo, empresa_nome: titulo.empresa_nome }, op.config);
  }
}

/* ───────────── Recibo ───────────── */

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
  const inteiro = Math.floor(valor), cent = Math.round((valor - inteiro) * 100);
  const mil = Math.floor(inteiro / 1000), resto = inteiro % 1000, milhao = Math.floor(mil / 1000), milR = mil % 1000;
  const partes = [];
  if (milhao) partes.push(ate999(milhao) + (milhao === 1 ? ' milhão' : ' milhões'));
  if (milR) partes.push(milR === 1 ? 'mil' : ate999(milR) + ' mil');
  if (resto) partes.push(ate999(resto));
  let s = partes.join((resto && resto < 100) || (resto % 100 === 0 && resto) ? ' e ' : ' ');
  if (inteiro) s += inteiro === 1 ? ' real' : ' reais';
  if (cent) s += (inteiro ? ' e ' : '') + ate999(cent) + (cent === 1 ? ' centavo' : ' centavos');
  return s || 'zero real';
}

function imprimirRecibo(t, e = {}) {
  const valor = t.valor_pago;
  const quando = new Date(String(t.data_pagamento).slice(0, 10) + 'T12:00').toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
  const via = n => `<div class="via">
      <div class="topo"><h1>RECIBO</h1><strong>${moeda(valor)}</strong></div>
      <p class="pequeno">${esc(e.empresa_nome || '')}${e.empresa_documento ? ' — ' + esc(e.empresa_documento) : ''}${e.empresa_telefone ? ' — ' + esc(e.empresa_telefone) : ''} · Recibo nº ${t.id} · ${n}ª via</p>
      <p>Recebemos de <strong>${esc(t.empresa_nome || '______________________')}</strong> a importância de <strong>${moeda(valor)}</strong>
        (${valorPorExtenso(valor)}), referente a <strong>${esc(t.descricao)}</strong>, com vencimento em ${fmt.date(t.vencimento)}${t.juros > 0 ? `, incluindo ${moeda(t.juros)} de juros/multa` : ''}${t.desconto > 0 ? `, com desconto de ${moeda(t.desconto)}` : ''}.
        Forma de pagamento: ${esc(t.forma_pagamento || '—')}.</p>
      <p>Para clareza, firmamos o presente.</p>
      <p style="text-align:right">${esc(e.empresa_cidade || '')}${e.empresa_cidade ? ', ' : ''}${quando}</p>
      <div class="assinatura">${esc(e.empresa_nome || 'Assinatura')}</div></div>`;
  const w = window.open('', '_blank', 'width=820,height=900');
  if (!w) return toast('Libere as janelas pop-up deste site para imprimir o recibo.', true);
  w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Recibo nº ${t.id}</title><style>
    body{font-family:Arial,Helvetica,sans-serif;color:#000;margin:24px;font-size:14px;line-height:1.5}
    .via{border:1px solid #000;padding:18px 22px;margin-bottom:24px}.topo{display:flex;justify-content:space-between;align-items:baseline}
    h1{margin:0;font-size:22px}.topo strong{font-size:16px}.pequeno{font-size:11px;margin:0 0 10px}
    .assinatura{margin:46px auto 0;width:60%;border-top:1px solid #000;text-align:center;padding-top:4px}
    @media print{body{margin:0}}</style></head><body>${via(1)}${via(2)}<script>window.onload=()=>{window.print()}<\/script></body></html>`);
  w.document.close();
}

/* ───────────── Formulário de lançamento ───────────── */

async function formLancamento(tipo, registro, depois) {
  const t = TIPOS_FIN[tipo];
  if (registro?.status === 'pago') return toast('Estorne o pagamento antes de editar este lançamento.', true);
  const op = await opcoesFin();
  const cats = op.categorias.filter(c => c.tipo === t.tipoCat);
  const edicao = !!registro;
  const r = await gForm({
    title: edicao ? 'Editar ' + t.singular : 'Nova ' + t.singular, size: 'lg',
    values: registro || { vencimento: todayISO(), qtd_parcelas: 1, intervalo: 'mensal', data_pagamento: todayISO() },
    fields: [
      { name: 'descricao', label: 'Descrição', req: true, full: true },
      { name: t.parte + '_id', label: t.rotuloParte, type: 'select', options: opcoesDe(op[t.fonteParte]) },
      { name: 'categoria_id', label: 'Categoria', type: 'select', options: opcoesDe(cats) },
      { name: 'valor', label: 'Valor', type: 'money', req: true },
      { name: 'vencimento', label: edicao ? 'Vencimento' : '1º vencimento', type: 'date', req: true },
      ...(edicao ? [] : [
        { section: 'Parcelamento / recorrência' },
        { name: 'qtd_parcelas', label: 'Nº de parcelas', type: 'number', attrs: 'min="1" max="360"' },
        { name: 'intervalo', label: 'Intervalo', type: 'select', empty: false, options: [['mensal', 'Mensal'], ['quinzenal', 'Quinzenal'], ['semanal', 'Semanal']] },
        { name: 'valor_e_total', label: 'O valor informado é o total (dividir entre as parcelas)', type: 'checkbox', full: true },
        { section: 'Pagamento' },
        { name: 'ja_pago', label: `Já foi ${t.verboPassado.toLowerCase()} (1ª parcela)`, type: 'checkbox' },
        { name: 'data_pagamento', label: 'Data', type: 'date' },
      ]),
      { name: 'conta_bancaria_id', label: 'Conta / caixa', type: 'select', options: opcoesDe(op.contas) },
      { name: 'forma_pagamento', label: 'Forma de pagamento', type: 'select', options: op.formas.map(f => [f, f]) },
      { name: 'documento', label: 'Nº documento / NF' },
      { name: 'observacoes', label: 'Observações', type: 'textarea', rows: 2 },
    ],
    afterRender: form => {
      if (edicao) return;
      const sinc = () => { fCampo(form, 'data_pagamento').hidden = !form.ja_pago.checked; form.conta_bancaria_id.required = form.ja_pago.checked; };
      form.ja_pago.addEventListener('change', sinc); sinc();
    },
    onSave: d => {
      if (d.ja_pago && !d.conta_bancaria_id) throw new Error('Selecione a conta/caixa para lançamentos já pagos.');
      return edicao ? fApi(`${t.endpoint}/${registro.id}`, { method: 'PUT', body: d }) : fApi(t.endpoint, { method: 'POST', body: d });
    },
  });
  if (r) { toast(Array.isArray(r) && r.length > 1 ? `${r.length} parcelas lançadas.` : 'Lançamento salvo.'); depois(); }
}

/* ───────────── Contas a receber / a pagar ───────────── */

function paginaTitulos(tipo) {
  return async el => {
    const t = TIPOS_FIN[tipo];
    const op = await opcoesFin();
    const cats = op.categorias.filter(c => c.tipo === t.tipoCat);
    const sel = (nome, rotulo, opcoes) => `<select class="input input-sm" data-f="${nome}"><option value="">${esc(rotulo)}</option>${opcoes.map(([v, x]) => `<option value="${esc(v)}">${esc(x)}</option>`).join('')}</select>`;
    el.innerHTML = portlet({ title: t.titulo, icon: t.icone, body: `
      ${gToolbar(`<div class="search-box"><i class="fa fa-magnifying-glass"></i><input class="input input-sm" data-f="busca" placeholder="Descrição, ${t.rotuloParte.toLowerCase()} ou documento"></div>
        <select class="input input-sm" data-f="status"><option value="">Situação: todas</option><option value="aberto" selected>Em aberto</option><option value="atrasado">Atrasados</option>
          <option value="a_vencer">A vencer</option><option value="pago">${t.verboPassado}s</option><option value="cancelado">Cancelados</option></select>
        <select class="input input-sm" data-f="tipo_data"><option value="vencimento">Período por vencimento</option><option value="pagamento">Período por data de ${tipo === 'receber' ? 'recebimento' : 'pagamento'}</option></select>
        <input class="input input-sm" type="date" data-f="inicio" title="De"><input class="input input-sm" type="date" data-f="fim" title="Até">
        ${sel(t.parte + '_id', t.rotuloParte + ': todos', opcoesDe(op[t.fonteParte]))}${sel('categoria_id', 'Categoria: todas', opcoesDe(cats))}
        <button class="btn btn-outline btn-sm" data-mes>Este mês</button><button class="btn btn-outline btn-sm" data-limpar>Limpar</button>
        <span class="grow"></span>
        <button class="btn btn-outline btn-sm" data-csv><i class="fa fa-file-csv"></i> Exportar</button>
        <button class="btn btn-primary btn-sm" data-novo><i class="fa fa-plus"></i> Novo lançamento</button>`)}
      <div class="stats" data-resumo style="margin:12px 0"></div><div data-tabela></div>` });
    const filtros = () => Object.fromEntries($$('[data-f]', el).map(i => [i.dataset.f, i.value]));
    const recarregar = () => carregar();
    const acao = (rotulo, fn) => async l => { try { await fn(l); toast(rotulo); recarregar(); } catch (e) { toast(e.message, true); } };
    const tabela = gTable($('[data-tabela]', el), {
      empty: 'Nenhum lançamento encontrado.',
      cols: [
        { t: 'Vencimento', k: 'vencimento', render: l => fmt.date(l.vencimento), csv: l => fmt.date(l.vencimento) },
        { t: 'Descrição', k: 'descricao', render: l => esc(l.descricao) + (l.documento ? ` <span class="text-muted">· ${esc(l.documento)}</span>` : '') },
        { t: t.rotuloParte, k: t.parte + '_nome' },
        { t: 'Categoria', k: 'categoria_nome' },
        { t: 'Valor', k: 'valor', cls: 'num', total: true, render: l => moeda(l.valor) },
        { t: 'Situação', k: 'situacao', render: l => situacaoLbl(l.situacao, t.verboPassado) + (l.dias_atraso > 0 ? ` <span class="text-muted">${l.dias_atraso}d</span>` : ''), csv: l => l.situacao },
        { t: t.verboPassado + ' em', k: 'data_pagamento', render: l => fmt.date(l.data_pagamento) },
        { t: 'Valor ' + t.verboPassado.toLowerCase(), k: 'valor_pago', cls: 'num', total: true, render: l => l.valor_pago == null ? '' : moeda(l.valor_pago) },
        { t: 'Conta', k: 'conta_nome' },
      ],
      actions: [
        { label: t.verbo, icon: 'fa-check', cls: 'btn-primary', show: l => l.status === 'aberto', run: l => modalBaixa(tipo, l, recarregar) },
        ...(tipo === 'receber' ? [{ label: 'Recibo', icon: 'fa-print', show: l => l.status === 'pago', run: l => imprimirRecibo(l, op.config) }] : []),
        { label: 'Estornar', icon: 'fa-rotate-left', show: l => l.status === 'pago', run: async l => {
          if (!await confirmDialog(`Estornar o ${tipo === 'receber' ? 'recebimento' : 'pagamento'} de "${l.descricao}"? Ele voltará a ficar em aberto.`)) return;
          await acao('Estornado.', x => fApi(`${t.endpoint}/${x.id}/estornar`, { method: 'POST' }))(l);
        } },
        { label: 'Cancelar', icon: 'fa-ban', show: l => l.status === 'aberto', run: async l => {
          if (!await confirmDialog(`Cancelar "${l.descricao}"?`, { okText: 'Cancelar lançamento', danger: true })) return;
          await acao('Cancelado.', x => fApi(`${t.endpoint}/${x.id}/cancelar`, { method: 'POST', body: {} }))(l);
        } },
        { label: 'Reabrir', icon: 'fa-folder-open', show: l => l.status === 'cancelado', run: acao('Reaberto.', l => fApi(`${t.endpoint}/${l.id}/reabrir`, { method: 'POST' })) },
        { label: 'Excluir', icon: 'fa-trash', cls: 'btn-red', run: async l => {
          if (!await confirmDialog(`Excluir definitivamente "${l.descricao}"?`, { okText: 'Excluir', danger: true })) return;
          await acao('Excluído.', x => fApi(`${t.endpoint}/${x.id}`, { method: 'DELETE' }))(l);
        } },
      ],
      onRow: l => formLancamento(tipo, l, recarregar),
    });
    async function carregar() {
      const r = await fApi(t.endpoint + qs(filtros()));
      const s = r.resumo;
      $('[data-resumo]', el).innerHTML = gStat('blue', 'fa-list', moeda(s.total), 'Total listado') + gStat('green', 'fa-check', moeda(s.pago), t.verboPassado)
        + gStat('purple', 'fa-hourglass-half', moeda(s.aberto), 'Em aberto') + gStat('red', 'fa-triangle-exclamation', moeda(s.atrasado), 'Em atraso');
      tabela.update(r.dados);
    }
    let espera = null;
    $$('[data-f]', el).forEach(i => i.addEventListener(i.dataset.f === 'busca' ? 'input' : 'change', () => { clearTimeout(espera); espera = setTimeout(recarregar, 250); }));
    $('[data-mes]', el).onclick = () => { $('[data-f="inicio"]', el).value = inicioMesISO(); $('[data-f="fim"]', el).value = fimMesISO(); $('[data-f="status"]', el).value = ''; recarregar(); };
    $('[data-limpar]', el).onclick = () => { $$('[data-f]', el).forEach(i => { i.value = i.dataset.f === 'tipo_data' ? 'vencimento' : ''; }); recarregar(); };
    $('[data-csv]', el).onclick = () => tabela.csv(t.titulo.toLowerCase().replace(/\s+/g, '-'));
    $('[data-novo]', el).onclick = () => formLancamento(tipo, null, recarregar);
    await carregar();
  };
}

Pages.gfReceber = paginaTitulos('receber');
Pages.gfPagar = paginaTitulos('pagar');

/* ───────────── Caixa e bancos ───────────── */

const TIPOS_CONTA = [['caixa', 'Caixa (dinheiro)'], ['banco', 'Conta bancária'], ['digital', 'Carteira digital'], ['cartao', 'Cartão']];

Pages.gfCaixa = async el => {
  el.innerHTML = `<div class="stats" data-kpis></div>
    ${portlet({ title: 'Caixa e bancos', icon: 'fa-building-columns', body: `
      ${gToolbar(`<span class="grow"></span>
        <button class="btn btn-outline btn-sm" data-transf><i class="fa fa-right-left"></i> Transferência</button>
        <button class="btn btn-outline btn-sm" data-vincular><i class="fa fa-link"></i> Vincular conta Asaas</button>
        <button class="btn btn-primary btn-sm" data-nova><i class="fa fa-plus"></i> Nova conta</button>`)}
      <div class="tabs" style="margin-top:10px"><button class="on" data-aba="extrato">Extrato / movimentação</button><button data-aba="contas">Contas cadastradas</button><button data-aba="transf">Transferências</button></div>
      <div data-painel="extrato">
        ${gToolbar(`<select class="input input-sm" data-xconta><option value="">Todas as contas</option></select>
          <input class="input input-sm" type="date" data-xinicio value="${inicioMesISO()}" title="De"><input class="input input-sm" type="date" data-xfim value="${todayISO()}" title="Até">
          <span class="grow"></span><button class="btn btn-outline btn-sm" data-xcsv><i class="fa fa-file-csv"></i> Exportar extrato</button>`)}
        <div class="stats" data-xresumo style="margin:12px 0"></div><div data-xaviso></div><div data-extrato></div></div>
      <div data-painel="contas" hidden><div data-contas></div></div>
      <div data-painel="transf" hidden><div data-tabtransf></div></div>` })}`;
  $$('[data-aba]', el).forEach(b => b.onclick = () => {
    $$('[data-aba]', el).forEach(x => x.classList.toggle('on', x === b));
    $$('[data-painel]', el).forEach(p => { p.hidden = p.dataset.painel !== b.dataset.aba; });
  });
  let contas = [];
  const tudo = () => Promise.all([carregarContas(), carregarExtrato(), carregarTransf()]);

  const editarConta = async c => {
    const r = await gForm({
      title: c ? 'Editar conta' : 'Nova conta / caixa', values: c || { tipo: 'banco', ativo: 1 },
      before: c?.vinculada ? '<div class="alert alert-info"><i class="fa fa-link"></i><div>Conta vinculada ao Asaas: o saldo e o extrato vêm direto do banco.</div></div>' : '',
      fields: [
        { name: 'nome', label: 'Nome', req: true, ph: 'Ex.: Caixa, Nubank, Itaú' },
        ...(c?.vinculada ? [] : [{ name: 'tipo', label: 'Tipo', type: 'select', empty: false, options: TIPOS_CONTA }]),
        { name: 'banco', label: 'Banco' }, { name: 'agencia', label: 'Agência' }, { name: 'conta', label: 'Conta' },
        ...(c?.vinculada ? [] : [{ name: 'saldo_inicial', label: 'Saldo inicial', type: 'money', help: 'Saldo no dia em que começou a usar o financeiro' }]),
        { name: 'ativo', label: 'Ativa', type: 'checkbox' },
      ],
      onSave: d => c ? fApi('/contas-bancarias/' + c.id, { method: 'PUT', body: d }) : fApi('/contas-bancarias', { method: 'POST', body: d }),
    });
    if (r) { toast('Conta salva.'); tudo(); }
  };

  // Vincula uma conta Asaas: saldo e extrato passam a vir direto do banco (só leitura)
  const vincularAsaas = async conta => {
    const pag = await gApi('/asaas').catch(() => ({}));
    const r = await gForm({
      title: conta ? `Vincular "${conta.nome}" ao Asaas` : 'Vincular conta Asaas', saveText: 'Vincular',
      before: `<div class="alert alert-info"><i class="fa fa-circle-info"></i><div>O financeiro passa a mostrar o <b>saldo real</b> e o <b>extrato</b> da conta Asaas
        (até 12 meses para trás), atualizando sozinho a cada 5 minutos. Ele só <b>lê</b> as informações: não faz pagamentos nem transferências.</div></div>
        <p class="text-muted">No Asaas: <b>Integrações › Chaves de API › Gerar chave</b>. Copie a chave (começa com <code>$aact_prod_</code>) e cole abaixo.
        Ela fica guardada cifrada e nunca é mostrada de novo.</p>`,
      values: { nome: 'Asaas', usar_chave_pagamentos: !!pag.chave_definida },
      fields: [
        ...(conta ? [] : [{ name: 'nome', label: 'Nome da conta no financeiro', req: true, full: true }]),
        ...(pag.chave_definida ? [{ name: 'usar_chave_pagamentos', label: 'Usar a mesma chave salva em Pagamentos (a conta que recebe as assinaturas)', type: 'checkbox', full: true }] : []),
        { name: 'chave', label: 'Chave de API do Asaas', type: 'password', full: true, attrs: 'autocomplete="off" spellcheck="false"' },
      ],
      afterRender: form => {
        if (!form.usar_chave_pagamentos) return;
        const sinc = () => { fCampo(form, 'chave').hidden = form.usar_chave_pagamentos.checked; };
        form.usar_chave_pagamentos.addEventListener('change', sinc); sinc();
      },
      onSave: d => {
        if (!d.usar_chave_pagamentos && !d.chave) throw new Error('Cole a chave de API do Asaas.');
        return fApi('/contas-bancarias/asaas', { method: 'POST', body: { ...d, chave: d.usar_chave_pagamentos ? '' : d.chave, conta_id: conta?.id } });
      },
    });
    if (r) { toast(`Conta vinculada${r.titular ? ' (' + r.titular + ')' : ''}. Saldo no Asaas: ${moeda(r.saldo)}`); tudo(); }
  };

  const tabContas = gTable($('[data-contas]', el), {
    empty: 'Nenhuma conta cadastrada.',
    cols: [
      { t: 'Nome', k: 'nome' },
      { t: 'Tipo', k: 'tipo', render: l => l.vinculada ? lbl('Asaas', 'info') + (l.integracao_ambiente === 'sandbox' ? ' sandbox' : '') : esc((TIPOS_CONTA.find(x => x[0] === l.tipo) || [, l.tipo])[1] || '') },
      { t: 'Banco', k: 'banco' },
      { t: 'Saldo inicial', k: 'saldo_inicial', cls: 'num', render: l => l.vinculada ? '<span class="text-muted">—</span>' : moeda(l.saldo_inicial) },
      { t: 'Saldo atual', k: 'saldo_atual', cls: 'num', total: true, render: l => `<b style="color:${l.saldo_atual < 0 ? '#e7505a' : 'inherit'}">${moeda(l.saldo_atual)}</b>` },
      { t: 'Atualização', k: 'saldo_real_em', render: l => !l.vinculada ? '' : l.sinc_erro
        ? `<span style="color:#e7505a" title="${esc(l.sinc_erro)}"><i class="fa fa-triangle-exclamation"></i> ${esc(l.sinc_erro.slice(0, 60))}</span>`
        : `<span class="text-muted">${fmt.datetime(l.saldo_real_em)}</span>` },
      { t: 'Situação', k: 'ativo', render: l => l.ativo ? lbl('Ativa', 'success') : lbl('Inativa') },
    ],
    actions: [
      { label: 'Editar', icon: 'fa-pen', run: editarConta },
      { label: 'Atualizar', icon: 'fa-rotate', show: l => l.vinculada, run: async l => {
        try { await fApi(`/contas-bancarias/${l.id}/sincronizar`, { method: 'POST' }); toast('Saldo e extrato atualizados.'); tudo(); } catch (e) { toast(e.message, true); }
      } },
      { label: 'Vincular Asaas', icon: 'fa-link', show: l => !l.vinculada, run: l => vincularAsaas(l) },
      { label: 'Desvincular', icon: 'fa-link-slash', cls: 'btn-red', show: l => l.vinculada, run: async l => {
        if (!await confirmDialog(`Desvincular "${l.nome}" do Asaas? A conta continua com o saldo de hoje, mas passa a ser manual e o extrato importado é apagado do sistema (nada muda no banco).`, { okText: 'Desvincular', danger: true })) return;
        try { await fApi(`/contas-bancarias/${l.id}/asaas`, { method: 'DELETE' }); toast('Conta desvinculada.'); tudo(); } catch (e) { toast(e.message, true); }
      } },
      { label: 'Excluir', icon: 'fa-trash', cls: 'btn-red', show: l => !l.vinculada, run: async l => {
        if (!await confirmDialog(`Excluir a conta "${l.nome}"? Lançamentos vinculados ficarão sem conta.`, { okText: 'Excluir', danger: true })) return;
        try { await fApi('/contas-bancarias/' + l.id, { method: 'DELETE' }); toast('Conta excluída.'); tudo(); } catch (e) { toast(e.message, true); }
      } },
    ],
    onRow: editarConta,
  });

  async function carregarContas() {
    contas = await fApi('/contas-bancarias');
    const ativas = contas.filter(c => c.ativo), total = ativas.reduce((s, c) => s + c.saldo_atual, 0);
    $('[data-kpis]', el).innerHTML = gStat(total >= 0 ? 'blue' : 'red', 'fa-sack-dollar', moeda(total), 'Saldo total')
      + ativas.map(c => gStat(c.saldo_atual < 0 ? 'red' : c.vinculada ? 'cyan' : 'purple', c.vinculada ? 'fa-link' : 'fa-building-columns', moeda(c.saldo_atual),
        c.nome + (c.vinculada ? (c.sinc_erro ? ' · erro ao atualizar' : ' · direto do Asaas') : ''))).join('');
    const xc = $('[data-xconta]', el), atual = xc.value;
    xc.innerHTML = '<option value="">Todas as contas</option>' + contas.map(c => `<option value="${c.id}">${esc(c.nome)}</option>`).join('');
    xc.value = atual;
    tabContas.update(contas);
  }

  const tabExtrato = gTable($('[data-extrato]', el), {
    empty: 'Nenhuma movimentação no período.',
    cols: [
      { t: 'Data', k: 'data', render: l => fmt.date(l.data), csv: l => fmt.date(l.data) },
      { t: 'Descrição', k: 'descricao', render: l => l.origem === 'banco'
        ? `<span style="${l.ignorado ? 'opacity:.55' : ''}">${lbl('Asaas', 'info')} ${esc(l.descricao || '')}${l.ignorado ? ' <span class="text-muted">(transferência entre contas — fora do resultado)</span>' : ''}</span>`
        : esc(l.descricao || ''), csv: l => l.descricao || '' },
      { t: 'Empresa/fornecedor', k: 'pessoa' }, { t: 'Categoria', k: 'categoria' }, { t: 'Conta', k: 'conta' },
      { t: 'Entrada', k: 'entrada', cls: 'num', render: l => l.valor > 0 ? `<span style="color:#26a65b">${moeda(l.valor)}</span>` : '', csv: l => l.valor > 0 ? String(l.valor).replace('.', ',') : '' },
      { t: 'Saída', k: 'saida', cls: 'num', render: l => l.valor < 0 ? `<span style="color:#e7505a">${moeda(-l.valor)}</span>` : '', csv: l => l.valor < 0 ? String(-l.valor).replace('.', ',') : '' },
      { t: 'Saldo', k: 'saldo', cls: 'num', render: l => moeda(l.saldo), csv: l => String(l.saldo).replace('.', ',') },
    ],
    actions: [{
      label: '⇄', show: l => l.origem === 'banco', run: async l => {
        const ignorar = !l.ignorado;
        if (!await confirmDialog(ignorar
          ? 'Marcar como transferência entre minhas contas? O valor continua no saldo, mas deixa de contar como receita/despesa.'
          : 'Voltar a contar este movimento como receita/despesa?', { okText: ignorar ? 'Marcar' : 'Voltar a contar' })) return;
        try { await fApi(`/movimentos-bancarios/${l.id}/resultado`, { method: 'POST', body: { ignorar } }); carregarExtrato(); } catch (e) { toast(e.message, true); }
      },
    }],
  });
  async function carregarExtrato() {
    const r = await fApi('/extrato' + qs({ conta_bancaria_id: $('[data-xconta]', el).value, inicio: $('[data-xinicio]', el).value, fim: $('[data-xfim]', el).value }));
    const s = r.resumo;
    $('[data-xresumo]', el).innerHTML = gStat('purple', 'fa-flag', moeda(s.saldo_anterior), `Saldo anterior (${fmt.date(s.inicio)})`)
      + gStat('green', 'fa-arrow-down', moeda(s.entradas), 'Entradas') + gStat('red', 'fa-arrow-up', moeda(s.saidas), 'Saídas')
      + gStat('blue', 'fa-scale-balanced', moeda(s.saldo_final), `Saldo final (${fmt.date(s.fim)})`);
    $('[data-xaviso]', el).innerHTML = s.contas_vinculadas?.length ? `<p class="text-muted">Os lançamentos marcados ${lbl('Asaas', 'info')} vêm direto do extrato do banco.
      Use o botão ⇄ para marcar uma transferência entre suas próprias contas (assim ela não conta como receita/despesa).
      Ao dar baixa num título usando a conta Asaas, ele só fica como pago: o valor não é somado de novo.</p>` : '';
    tabExtrato.update(r.dados);
  }

  const tabTransf = gTable($('[data-tabtransf]', el), {
    empty: 'Nenhuma transferência registrada.',
    cols: [
      { t: 'Data', k: 'data', render: l => fmt.date(l.data) }, { t: 'Origem', k: 'origem_nome' }, { t: 'Destino', k: 'destino_nome' },
      { t: 'Descrição', k: 'descricao' }, { t: 'Valor', k: 'valor', cls: 'num', total: true, render: l => moeda(l.valor) },
    ],
    actions: [{ label: 'Excluir', icon: 'fa-trash', cls: 'btn-red', run: async l => {
      if (!await confirmDialog('Excluir esta transferência?', { okText: 'Excluir', danger: true })) return;
      try { await fApi('/transferencias/' + l.id, { method: 'DELETE' }); toast('Transferência excluída.'); tudo(); } catch (e) { toast(e.message, true); }
    } }],
  });
  async function carregarTransf() { tabTransf.update(await fApi('/transferencias')); }

  const novaTransf = async () => {
    const op = opcoesDe(contas.filter(c => c.ativo));
    const r = await gForm({
      title: 'Transferência entre contas', values: { data: todayISO() },
      fields: [
        { name: 'conta_origem_id', label: 'De (origem)', type: 'select', options: op, req: true },
        { name: 'conta_destino_id', label: 'Para (destino)', type: 'select', options: op, req: true },
        { name: 'valor', label: 'Valor', type: 'money', req: true }, { name: 'data', label: 'Data', type: 'date', req: true },
        { name: 'descricao', label: 'Descrição', full: true, ph: 'Ex.: Depósito do caixa' },
      ],
      onSave: d => fApi('/transferencias', { method: 'POST', body: d }),
    });
    if (r) { toast('Transferência registrada.'); tudo(); }
  };

  ['[data-xconta]', '[data-xinicio]', '[data-xfim]'].forEach(s => { $(s, el).onchange = () => carregarExtrato().catch(e => toast(e.message, true)); });
  $('[data-xcsv]', el).onclick = () => tabExtrato.csv('extrato');
  $('[data-transf]', el).onclick = novaTransf;
  $('[data-vincular]', el).onclick = () => vincularAsaas(null);
  $('[data-nova]', el).onclick = () => editarConta(null);
  await carregarContas();
  await Promise.all([carregarExtrato(), carregarTransf()]);
};

/* ───────────── Categorias ───────────── */

Pages.gfCategorias = async el => {
  el.innerHTML = portlet({ title: 'Categorias do financeiro', icon: 'fa-tags', body: `
    ${gToolbar(`<select class="input input-sm" data-tipo><option value="">Tipo: todos</option><option value="receita">Receitas</option><option value="despesa">Despesas</option></select>
      <span class="grow"></span><button class="btn btn-primary btn-sm" data-nova><i class="fa fa-plus"></i> Nova categoria</button>`)}<div data-tabela></div>` });
  let todas = [];
  const editar = async c => {
    const r = await gForm({
      title: c ? 'Editar categoria' : 'Nova categoria', values: c || { tipo: $('[data-tipo]', el).value || 'despesa' },
      fields: [{ name: 'nome', label: 'Nome', req: true }, { name: 'tipo', label: 'Tipo', type: 'select', empty: false, options: [['receita', 'Receita'], ['despesa', 'Despesa']] }],
      onSave: d => c ? fApi('/categorias/' + c.id, { method: 'PUT', body: d }) : fApi('/categorias', { method: 'POST', body: d }),
    });
    if (r) { toast('Categoria salva.'); carregar(); }
  };
  const tabela = gTable($('[data-tabela]', el), {
    empty: 'Nenhuma categoria.',
    cols: [{ t: 'Nome', k: 'nome' }, { t: 'Tipo', k: 'tipo', render: c => c.tipo === 'receita' ? lbl('Receita', 'success') : lbl('Despesa', 'danger') },
      { t: 'Lançamentos', k: 'lancamentos', cls: 'num' }],
    actions: [
      { label: 'Editar', icon: 'fa-pen', run: editar },
      { label: 'Excluir', icon: 'fa-trash', cls: 'btn-red', run: async c => {
        if (!await confirmDialog(`Excluir a categoria "${c.nome}"?${c.lancamentos ? ` Os ${c.lancamentos} lançamento(s) dela ficarão sem categoria.` : ''}`, { okText: 'Excluir', danger: true })) return;
        try { await fApi('/categorias/' + c.id, { method: 'DELETE' }); toast('Categoria excluída.'); carregar(); } catch (e) { toast(e.message, true); }
      } },
    ],
    onRow: editar,
  });
  const filtrar = () => { const tp = $('[data-tipo]', el).value; tabela.update(todas.filter(c => !tp || c.tipo === tp)); };
  async function carregar() { todas = await fApi('/categorias'); filtrar(); }
  $('[data-tipo]', el).onchange = filtrar;
  $('[data-nova]', el).onclick = () => editar(null);
  await carregar();
};

/* ───────────── Fornecedores ───────────── */

Pages.gfFornecedores = async el => {
  el.innerHTML = portlet({ title: 'Fornecedores', icon: 'fa-store', body: `
    ${gToolbar(`<div class="search-box"><i class="fa fa-magnifying-glass"></i><input class="input input-sm" data-busca placeholder="Nome, documento ou tipo"></div>
      <span class="grow"></span><button class="btn btn-outline btn-sm" data-csv><i class="fa fa-file-csv"></i> Exportar</button>
      <button class="btn btn-primary btn-sm" data-novo><i class="fa fa-plus"></i> Novo fornecedor</button>`)}<div data-tabela></div>` });
  const editar = async f => {
    const r = await gForm({
      title: f ? 'Editar fornecedor' : 'Novo fornecedor', size: 'lg', values: f || { ativo: 1 },
      fields: [
        { name: 'nome', label: 'Nome', req: true }, { name: 'documento', label: 'CPF/CNPJ' },
        { name: 'tipo', label: 'Tipo', ph: 'Ex.: Hospedagem, Chips, Contabilidade' }, { name: 'telefone', label: 'Telefone' },
        { name: 'email', label: 'E-mail', type: 'email' }, { name: 'cidade', label: 'Cidade' },
        { name: 'endereco', label: 'Endereço', full: true }, { name: 'observacoes', label: 'Observações', type: 'textarea', rows: 2 },
        { name: 'ativo', label: 'Ativo', type: 'checkbox' },
      ],
      onSave: d => f ? fApi('/fornecedores/' + f.id, { method: 'PUT', body: d }) : fApi('/fornecedores', { method: 'POST', body: d }),
    });
    if (r) { toast('Fornecedor salvo.'); carregar(); }
  };
  const tabela = gTable($('[data-tabela]', el), {
    empty: 'Nenhum fornecedor cadastrado.',
    cols: [{ t: 'Nome', k: 'nome' }, { t: 'Documento', k: 'documento' }, { t: 'Tipo', k: 'tipo' }, { t: 'Telefone', k: 'telefone' },
      { t: 'E-mail', k: 'email' }, { t: 'Cidade', k: 'cidade' }, { t: 'Contas a pagar', k: 'lancamentos', cls: 'num' },
      { t: 'Situação', k: 'ativo', render: f => f.ativo ? lbl('Ativo', 'success') : lbl('Inativo') }],
    actions: [
      { label: 'Editar', icon: 'fa-pen', run: editar },
      { label: 'Excluir', icon: 'fa-trash', cls: 'btn-red', run: async f => {
        if (!await confirmDialog(`Excluir o fornecedor "${f.nome}"?${f.lancamentos ? ' As contas a pagar dele ficarão sem fornecedor.' : ''}`, { okText: 'Excluir', danger: true })) return;
        try { await fApi('/fornecedores/' + f.id, { method: 'DELETE' }); toast('Fornecedor excluído.'); carregar(); } catch (e) { toast(e.message, true); }
      } },
    ],
    onRow: editar,
  });
  async function carregar() { tabela.update(await fApi('/fornecedores' + qs({ busca: $('[data-busca]', el).value.trim() }))); }
  let espera = null;
  $('[data-busca]', el).oninput = () => { clearTimeout(espera); espera = setTimeout(carregar, 250); };
  $('[data-csv]', el).onclick = () => tabela.csv('fornecedores');
  $('[data-novo]', el).onclick = () => editar(null);
  await carregar();
};
