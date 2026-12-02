// Interruptor MG-TRACK | LeandroLoc (ver src/leandroloc.js):
//  - empresa: Dashboard de Gestão ↔ painel da locadora
//  - gestor: Empresas clientes do MG-TRACK ↔ empresas clientes do LeandroLoc (só leitura)
function comInterruptor(chaveLocal, telaMgtrack, telaLeandroloc) {
  return async el => {
    let fonte = 'mgtrack';
    try { if (localStorage.getItem(chaveLocal) === 'leandroloc') fonte = 'leandroloc'; } catch { /* sem armazenamento */ }
    el.innerHTML = `<div class="fonte-switch" role="group" aria-label="Dados exibidos">
        <button type="button" data-fonte="mgtrack"><i class="fa fa-location-crosshairs"></i> MG-TRACK</button>
        <button type="button" data-fonte="leandroloc"><i class="fa fa-motorcycle"></i> LeandroLoc</button></div>
      <div data-dash></div>`;
    async function mostrar() {
      $$('[data-fonte]', el).forEach(b => { const on = b.dataset.fonte === fonte; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      // Caixa nova a cada troca: uma resposta atrasada da outra fonte não aparece na tela
      const caixa = document.createElement('div');
      caixa.dataset.dash = '';
      $('[data-dash]', el).replaceWith(caixa);
      try { await (fonte === 'leandroloc' ? telaLeandroloc(caixa) : telaMgtrack(caixa)); }
      catch (e) { if (caixa.isConnected) caixa.innerHTML = `<div class="alert alert-danger"><i class="fa fa-triangle-exclamation"></i><div>${esc(e.message)}</div></div>`; }
    }
    $$('[data-fonte]', el).forEach(b => b.onclick = () => {
      if (b.dataset.fonte === fonte) return;
      fonte = b.dataset.fonte;
      try { localStorage.setItem(chaveLocal, fonte); } catch { /* sem armazenamento */ }
      mostrar();
    });
    await mostrar();
  };
}
Pages.dashGestao = comInterruptor('mg.dashFonte', Pages.dashGestao, dashLeandroloc);
Pages.gEmpresas = comInterruptor('mg.gestorFonte', Pages.gEmpresas, gestorLeandroloc);

async function dashLeandroloc(el) {
  el.innerHTML = '<div class="loading">Carregando dados do LeandroLoc...</div>';
  const r = await api('/leandroloc/painel');
  if (!r.conectado) return formConectarLeandroloc(el);

  const rodape = `<p class="text-muted" style="margin-top:14px"><i class="fa fa-link"></i> Conectado à empresa <b>${esc(r.empresa || '')}</b> no LeandroLoc.
    <a href="javascript:void 0" data-desconectar>Desconectar</a></p>`;
  const ligarDesconectar = () => { $('[data-desconectar]', el).onclick = async () => {
    if (!await confirmDialog('Desconectar do LeandroLoc? Os dados da locadora deixam de aparecer aqui e os km deixam de ser enviados para lá.', { okText: 'Desconectar', danger: true })) return;
    try { await api('/leandroloc/conectar', { method: 'DELETE' }); toast('Integração removida.'); await dashLeandroloc(el); } catch (e) { toast(e.message, true); }
  }; };
  if (r.erro) {
    el.innerHTML = `<div class="alert alert-danger"><i class="fa fa-triangle-exclamation"></i><div class="grow">${esc(r.erro)}</div>
      <button class="btn btn-outline btn-sm" data-denovo>Tentar de novo</button></div>${rodape}`;
    $('[data-denovo]', el).onclick = () => dashLeandroloc(el).catch(e => toast(e.message, true));
    return ligarDesconectar();
  }

  const d = r.dados, f = d.financeiro, fr = d.frota, ct = d.contratos;
  const base = (r.url || '') + '/app.html#/';
  const card = (cls, icon, valor, desc, rota, detalhe = '') => `<a class="stat ${cls}" href="${esc(base + rota)}" target="_blank" rel="noopener"><i class="fa ${icon} bg-icon"></i>
    <div class="num">${esc(valor)}</div><div class="desc">${esc(desc)}</div><div class="more"><span>${esc(detalhe || 'Abrir no LeandroLoc')}</span><i class="fa fa-arrow-up-right-from-square"></i></div></a>`;
  const resultado = f.recebido_mes - f.pago_mes;
  const lista = (itens, quem) => `<div class="widget-list"><table class="tbl"><thead><tr><th>Vencimento</th><th>Descrição</th><th class="num">Valor</th></tr></thead><tbody>${
    itens.map(x => `<tr><td>${fmt.date(x.vencimento)}${x.atrasado ? ' <span class="label danger">Atrasado</span>' : ''}</td>
      <td>${esc(x[quem] || '')}<br><small class="text-muted">${esc(x.descricao || '')}</small></td><td class="num">${fmt.money(x.valor)}</td></tr>`).join('')
    || '<tr><td colspan="3" class="empty">Nada pendente.</td></tr>'}</tbody></table></div>`;
  const cnh = d.cnh_vencendo || [];

  el.innerHTML = `
    ${cnh.length ? `<div class="alert alert-warn"><i class="fa fa-id-card"></i><div>CNH vencida ou vencendo em 30 dias: ${cnh.map(c => `${esc(c.nome)} (${fmt.date(c.cnh_validade)})`).join(', ')}</div></div>` : ''}
    <div class="stats">
      ${card('blue', 'fa-motorcycle', fr.total, 'Frota ativa', 'veiculos', `Ocupação: ${fmt.number(fr.ocupacao)}%`)}
      ${card('green', 'fa-key', fr.locado, 'Locados', 'veiculos', `${fr.disponivel} disponível(is)`)}
      ${card('yellow', 'fa-screwdriver-wrench', fr.manutencao, 'Em manutenção', 'manutencoes')}
      ${card('purple', 'fa-file-signature', ct.ativos, 'Contratos ativos', 'contratos', ct.vencendo ? `${ct.vencendo} terminando em 7 dias` : '')}
    </div>
    <div class="stats stats-valor">
      ${card('cyan', 'fa-wallet', fmt.money(f.saldo), 'Saldo em caixa e bancos', 'caixa')}
      ${card('green', 'fa-arrow-down', fmt.money(f.recebido_mes), 'Recebido no mês', 'receber', `A receber: ${fmt.money(f.a_receber_mes)}`)}
      ${card('dark', 'fa-arrow-up', fmt.money(f.pago_mes), 'Pago no mês', 'pagar', `A pagar: ${fmt.money(f.a_pagar_mes)}`)}
      ${card(resultado >= 0 ? 'blue' : 'red', 'fa-scale-balanced', fmt.money(resultado), 'Resultado do mês', 'relatorios')}
      ${card(f.inadimplencia > 0 ? 'red' : 'green', 'fa-triangle-exclamation', fmt.money(f.inadimplencia), 'Inadimplência', 'receber/atrasado', `${f.clientes_inadimplentes} cliente(s) em atraso`)}
      ${card('purple', 'fa-calendar-check', fmt.money(ct.receita_mensal_prevista), 'Receita mensal prevista', 'contratos')}
    </div>
    ${portlet({ title: 'Receitas e despesas (últimos 12 meses)', icon: 'fa-chart-column', body: '<div class="chart-box"><canvas data-mensal></canvas></div>' })}
    <div class="grid-2 row-gap">
      ${portlet({ title: 'A receber (atrasados e próximos 7 dias)', icon: 'fa-hand-holding-dollar', body: lista(d.proximos_receber, 'cliente_nome') })}
      ${portlet({ title: 'A pagar (atrasados e próximos 7 dias)', icon: 'fa-money-bill-transfer', body: lista(d.proximos_pagar, 'fornecedor_nome') })}
    </div>
    ${portlet({ title: 'Veículos com mais problemas (12 meses)', icon: 'fa-wrench', body: `<table class="tbl"><thead><tr><th>Veículo</th><th class="num">Problemas</th><th class="num">Manutenções</th><th class="num">Custo</th></tr></thead><tbody>${
      d.top_veiculos.map(v => `<tr><td>${esc(v.placa)} <small class="text-muted">${esc(v.modelo)}</small></td><td class="num">${v.problemas}</td><td class="num">${v.qtd}</td><td class="num">${fmt.money(v.custo)}</td></tr>`).join('')
      || '<tr><td colspan="4" class="empty">Nenhuma manutenção registrada.</td></tr>'}</tbody></table>` })}
    ${rodape}`;
  ligarDesconectar();
  if (!el.isConnected) return;
  chart($('[data-mensal]', el), { type: 'bar',
    data: { labels: d.mensal.map(m => fmt.monthLabel(m.mes)), datasets: [
      { label: 'Receitas', data: d.mensal.map(m => m.receitas), backgroundColor: '#3598DC', borderRadius: 3, maxBarThickness: 22 },
      { label: 'Despesas', data: d.mensal.map(m => m.despesas), backgroundColor: '#E7505A', borderRadius: 3, maxBarThickness: 22 }] },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${fmt.money(c.parsed.y)}` } } },
      scales: { y: { beginAtZero: true, ticks: { callback: v => 'R$ ' + Number(v).toLocaleString('pt-BR', { notation: 'compact' }) } }, x: { grid: { display: false } } } } });
}

function formConectarLeandroloc(el) {
  el.innerHTML = portlet({ title: 'Conectar ao LeandroLoc', icon: 'fa-link', body: `<form data-form style="max-width:640px">
    <p>Veja aqui a frota locada, os contratos e o financeiro da sua locadora, e envie os km dos veículos para o LeandroLoc.</p>
    <ol style="line-height:1.8;padding-left:20px">
      <li>No LeandroLoc, entre como administrador e abra <b>Configurações → Rastreamento — MG-TRACK</b>.</li>
      <li>Clique em <b>Gerar chave</b>, copie e cole abaixo.</li>
      <li>Os veículos são ligados pela <b>placa</b>: use a mesma nos dois sistemas.</li></ol>
    <label class="lb">Chave de integração <span class="req">*</span></label>
    <input class="input" type="password" name="chave" autocomplete="off" placeholder="glmg_..." required>
    <small class="text-muted">Todos os usuários desta conta do MG-TRACK passam a ver o painel da locadora, inclusive os valores.</small>
    <p style="margin-top:16px"><button class="btn btn-primary"><i class="fa fa-link"></i> Conectar</button></p></form>` });
  $('[data-form]', el).onsubmit = async e => {
    e.preventDefault();
    const btn = $('button', e.target);
    btn.disabled = true;
    try {
      const r = await api('/leandroloc/conectar', { method: 'POST', body: { chave: e.target.chave.value } });
      toast(`Conectado à empresa ${r.empresa}.`);
      await dashLeandroloc(el);
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  };
}

/* ───────────── Gestor: empresas clientes da plataforma LeandroLoc ───────────── */

async function gestorLeandroloc(el) {
  el.innerHTML = '<div class="loading">Carregando dados do LeandroLoc...</div>';
  const r = await gApi('/leandroloc/painel');
  if (!r.conectado) return formConectarGestor(el, r.url);
  const rodape = `<p class="text-muted" style="margin-top:14px"><i class="fa fa-link"></i> Dados da plataforma LeandroLoc, só para leitura.
    ${r.url ? `<a href="${esc(r.url)}/app.html" target="_blank" rel="noopener">Abrir o painel do LeandroLoc</a> ·` : ''} <a href="javascript:void 0" data-desconectar>Desconectar</a></p>`;
  const ligarDesconectar = () => { $('[data-desconectar]', el).onclick = async () => {
    if (!await confirmDialog('Desconectar da plataforma LeandroLoc? As integrações das empresas não mudam.', { okText: 'Desconectar', danger: true })) return;
    try { await gApi('/leandroloc/conectar', { method: 'DELETE' }); toast('Integração removida.'); await gestorLeandroloc(el); } catch (e) { toast(e.message, true); }
  }; };
  if (r.erro) {
    el.innerHTML = `<div class="alert alert-danger"><i class="fa fa-triangle-exclamation"></i><div class="grow">${esc(r.erro)}</div>
      <button class="btn btn-outline btn-sm" data-denovo>Tentar de novo</button></div>${rodape}`;
    $('[data-denovo]', el).onclick = () => gestorLeandroloc(el).catch(e => toast(e.message, true));
    return ligarDesconectar();
  }
  const s = r.resumo;
  el.innerHTML = `<div class="stats">${
    gStat('green', 'fa-building-circle-check', s.ativas, `Empresas ativas (${s.total} no total)`)
    + gStat('blue', 'fa-sack-dollar', fmt.money(s.receita_mensal), 'Receita mensal recorrente')
    + gStat('cyan', 'fa-gift', s.em_teste, 'Em teste grátis')
    + gStat(s.vencendo ? 'yellow' : 'dark', 'fa-hourglass-half', s.vencendo, 'Vencem em 7 dias')
    + gStat(s.vencidas ? 'red' : 'dark', 'fa-calendar-xmark', s.vencidas, 'Vencidas')
    + gStat('dark', 'fa-ban', s.bloqueadas, 'Bloqueadas')
    + gStat('purple', 'fa-users', s.usuarios, 'Usuários ativos')}</div>
    ${portlet({ title: 'Empresas clientes do LeandroLoc', icon: 'fa-building', body: `
      ${gToolbar(`<div class="search-box"><i class="fa fa-search"></i><input class="input input-sm" data-q placeholder="Nome, responsável, CNPJ, e-mail"></div>
        <select class="input input-sm" data-sit><option value="">Situação: todas</option>${['Ativa', 'Em teste', 'Teste encerrado', 'Vence em breve', 'Vencida', 'Bloqueada'].map(x => `<option>${x}</option>`).join('')}</select>`)}
      <div data-tabela></div>` })}${rodape}`;
  const tabela = gTable($('[data-tabela]', el), {
    cols: [
      { t: 'Empresa', k: 'nome', render: c => `<b>${esc(c.nome)}</b>${c.origem === 'site' ? ' ' + lbl('Site', 'info') : ''}<br><small class="text-muted">${esc([c.responsavel, c.telefone, c.email].filter(Boolean).join(' · '))}</small>` },
      { t: 'Plano', k: 'plano' },
      { t: 'Cliente desde', k: 'criado_em', render: c => fmt.date(c.criado_em) },
      { t: 'Mensalidade', k: 'valor_mensal', cls: 'num', total: true, render: c => fmt.money(c.valor_mensal) },
      { t: 'Vencimento', k: 'vencimento', render: c => fmt.date(c.vencimento) },
      { t: 'Situação', k: 'ativo', render: situacaoConta },
      { t: 'Usuários', k: 'qtd_usuarios', cls: 'num', render: c => comLimite(c.qtd_usuarios, c.limite_usuarios) },
      { t: 'Veículos', k: 'qtd_veiculos', cls: 'num', render: c => comLimite(c.qtd_veiculos, c.limite_veiculos) },
      { t: 'Contratos ativos', k: 'contratos_ativos', cls: 'num' },
      { t: 'Último acesso', k: 'ultimo_acesso', render: c => c.ultimo_acesso ? esc(new Date(c.ultimo_acesso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })) : '<span class="text-muted">nunca</span>' },
    ],
    empty: 'Nenhuma empresa encontrada.',
  });
  const filtrar = () => {
    const q = $('[data-q]', el).value.trim().toLowerCase(), sit = $('[data-sit]', el).value;
    tabela.update(r.empresas.filter(c => (!q || `${c.nome} ${c.responsavel || ''} ${c.documento || ''} ${c.email || ''}`.toLowerCase().includes(q))
      && (!sit || textoPuro(situacaoConta(c)) === sit)));
  };
  $('[data-q]', el).oninput = filtrar;
  $('[data-sit]', el).onchange = filtrar;
  filtrar();
  ligarDesconectar();
}

function formConectarGestor(el, url) {
  el.innerHTML = portlet({ title: 'Conectar à plataforma LeandroLoc', icon: 'fa-link', body: `<form data-form style="max-width:640px">
    <p>Veja aqui os indicadores e as empresas clientes do LeandroLoc, só para leitura.</p>
    ${url ? '' : '<div class="alert alert-warn"><i class="fa fa-triangle-exclamation"></i><div>Antes, informe o <b>Endereço do LeandroLoc</b> em <a href="#/gestor/config/">Configurações</a>.</div></div>'}
    <ol style="line-height:1.8;padding-left:20px">
      <li>No LeandroLoc, entre com o login do dono da plataforma e abra <b>Configurações → Painel do gestor do MG-TRACK</b>.</li>
      <li>Clique em <b>Gerar chave</b>, copie e cole abaixo.</li></ol>
    <label class="lb">Chave do gestor <span class="req">*</span></label>
    <input class="input" type="password" name="chave" autocomplete="off" placeholder="glpl_..." required>
    <p style="margin-top:16px"><button class="btn btn-primary"><i class="fa fa-link"></i> Conectar</button></p></form>` });
  $('[data-form]', el).onsubmit = async e => {
    e.preventDefault();
    const btn = $('button', e.target);
    btn.disabled = true;
    try {
      await gApi('/leandroloc/conectar', { method: 'POST', body: { chave: e.target.chave.value } });
      toast('Conectado ao LeandroLoc.');
      await gestorLeandroloc(el);
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  };
}
