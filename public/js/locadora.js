// Dashboard de Gestão: alterna entre os dados do MG-TRACK e os da locadora no LeandroLoc (ver src/leandroloc.js)
const dashMgtrack = Pages.dashGestao;
const FONTE_KEY = 'mg.dashFonte';

Pages.dashGestao = async el => {
  let fonte = 'mgtrack';
  try { if (localStorage.getItem(FONTE_KEY) === 'leandroloc') fonte = 'leandroloc'; } catch { /* sem armazenamento */ }
  el.innerHTML = `<div class="fonte-switch" role="group" aria-label="Dados exibidos no dashboard">
      <button type="button" data-fonte="mgtrack"><i class="fa fa-location-crosshairs"></i> MG-TRACK</button>
      <button type="button" data-fonte="leandroloc"><i class="fa fa-motorcycle"></i> LeandroLoc</button></div>
    <div data-dash></div>`;
  async function mostrar() {
    $$('[data-fonte]', el).forEach(b => { const on = b.dataset.fonte === fonte; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    // Caixa nova a cada troca: uma resposta atrasada da outra fonte não aparece na tela
    const caixa = document.createElement('div');
    caixa.dataset.dash = '';
    $('[data-dash]', el).replaceWith(caixa);
    try { await (fonte === 'leandroloc' ? dashLeandroloc(caixa) : dashMgtrack(caixa)); }
    catch (e) { if (caixa.isConnected) caixa.innerHTML = `<div class="alert alert-danger"><i class="fa fa-triangle-exclamation"></i><div>${esc(e.message)}</div></div>`; }
  }
  $$('[data-fonte]', el).forEach(b => b.onclick = () => {
    if (b.dataset.fonte === fonte) return;
    fonte = b.dataset.fonte;
    try { localStorage.setItem(FONTE_KEY, fonte); } catch { /* sem armazenamento */ }
    mostrar();
  });
  await mostrar();
};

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
