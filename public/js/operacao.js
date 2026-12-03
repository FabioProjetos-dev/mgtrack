// Central de operações (topo do Dashboard de Gestão): dados de /api/dashboard/operacao, atualizados a cada 30 s.
const num1 = v => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const pct = (n, total) => total ? Math.round(n / total * 100) : 0;
const corBarra = p => p >= 80 ? 'g' : p >= 50 ? 'y' : 'r';
const CONN_BADGE = { online: 'success', off24: 'warning', off36: 'laranja', off36p: 'danger' };
const CORES_PIZZA = ['#0ea5e9', '#f59e0b', '#6366f1', '#a855f7', '#14b8a6', '#94a3b8'];
const ALERTA_ALTO = ['Botão de pânico', 'Bateria violada', 'Violação de âncora', 'Alarme do rastreador'];
const ALERTA_MEDIO = ['Excesso de velocidade', 'Equipamento sem sinal', 'Saída de cerca', 'Entrada em cerca'];

// Até 6 fatias com cor própria; acima disso, as menores viram "Outros"
function fatias(lista) {
  const top = lista.length > 6 ? [...lista.slice(0, 5), { nome: 'Outros', n: lista.slice(5).reduce((s, x) => s + x.n, 0) }] : lista;
  return top.map((x, i) => ({ label: x.nome, n: x.n, cor: CORES_PIZZA[i] }));
}

function pizza(titulo, sub, partes, centro, legenda) {
  const total = partes.reduce((s, x) => s + x.n, 0);
  const pt = a => `${(100 + 90 * Math.cos(a)).toFixed(2)},${(100 + 90 * Math.sin(a)).toFixed(2)}`;
  let ang = -Math.PI / 2;
  const desenho = partes.map(s => {
    if (!s.n) return '';
    if (s.n === total) return `<circle cx="100" cy="100" r="90" fill="${s.cor}"/>`;
    const fim = ang + s.n / total * 2 * Math.PI;
    const d = `M100,100 L${pt(ang)} A90,90 0 ${s.n / total > .5 ? 1 : 0} 1 ${pt(fim)} Z`;
    ang = fim;
    return `<path d="${d}" fill="${s.cor}"/>`;
  }).join('') || '<circle cx="100" cy="100" r="90" fill="#e2e8f0"/>';
  const linha = s => {
    const c = `<span class="dot" style="background:${s.cor}"></span><span class="pie-label">${esc(s.label)}</span>
      <span class="pie-val">${s.n} · <strong>${num1(total ? s.n / total * 100 : 0)}%</strong></span>`;
    return s.rota ? `<a class="pie-row" href="#${s.rota}" title="Ver relatório">${c}</a>` : `<div class="pie-row">${c}</div>`;
  };
  return `<div class="portlet"><h2>${esc(titulo)} <small>${esc(sub)}</small></h2>
    <div class="pie-svg"><svg viewBox="0 0 200 200" width="180" height="180" role="img" aria-label="${esc(`${titulo}: ${centro} ${legenda}`)}">${desenho}
      <circle cx="100" cy="100" r="52" fill="#fff"/><text x="100" y="97" text-anchor="middle" font-size="22" font-weight="700" fill="#0f172a">${esc(centro)}</text>
      <text x="100" y="115" text-anchor="middle" font-size="11" fill="#64748b">${esc(legenda)}</text></svg></div>
    ${partes.length ? partes.map(linha).join('') : '<p class="vazio">Sem dados.</p>'}</div>`;
}

async function centralOperacao(el) {
  let d = null, sel = null, q = '', filtro = '', ordem = null, asc = true;
  const LIMITE = 100;
  const colunas = [['imei', 'IMEI'], ['placa', 'Veículo'], ['cliente', 'Cliente'], ['modelo', 'Modelo'], ['operadora', 'Operadora'],
    ['velocidade', 'Velocidade'], ['ignicao', 'Ignição'], ['ultima_conexao', 'Último sinal'], ['conexao', 'Status']];
  el.innerHTML = `<section data-kpis class="stats"></section><section class="pie-grid" data-pizzas><div class="loading">Carregando...</div></section>
    <section class="grid-alertas">
      <div class="portlet"><h2>Alertas técnicos <small data-nalertas></small></h2><div class="alertas" data-alertas></div></div>
      <div class="portlet"><h2>Saúde da rede</h2><p class="sub">Rastreadores online, por operadora do chip</p><div data-operadoras></div>
        <p class="sub" style="margin-top:14px">Rastreadores online, por modelo</p><div data-modelos></div></div>
    </section>
    <section class="portlet"><h2>Rastreadores <small data-nrast></small></h2>
      <div class="toolbar"><input type="search" class="input" data-q placeholder="Buscar por IMEI, placa, cliente, modelo ou operadora..." aria-label="Buscar rastreador" style="flex:1;min-width:200px;width:auto">
        <select class="input" data-filtro aria-label="Filtrar por status" style="width:auto"><option value="">Todos os status</option>${
          Object.entries(CONN_TXT).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></div>
      <div class="table-wrap rolagem"><table class="tbl"><thead><tr>${colunas.map(([k, t]) => `<th class="sortable" data-ord="${k}">${t}</th>`).join('')}</tr></thead>
        <tbody data-rast></tbody></table></div></section>
    <section class="portlet"><h2>Detalhe do rastreador <small data-dtitulo>Nenhum selecionado</small></h2>
      <div data-detalhe><p class="vazio">Selecione um rastreador na tabela para ver os detalhes e enviar comandos.</p></div></section>
    <section class="portlet"><h2>Instalações de hoje <small data-ninst></small></h2><div data-inst></div></section>
    <section class="portlet"><h2>Clientes <small data-mrr></small></h2><div class="table-wrap"><table class="tbl"><thead><tr>
      <th>Cliente</th><th>Modalidade</th><th>Veículos</th><th>Mensalidade</th><th>Pagamento</th><th>Saúde dos equipamentos</th></tr></thead><tbody data-clientes></tbody></table></div></section>
    <section class="portlet"><h2>Ativações x cancelamentos <small>Últimos 8 meses</small></h2>
      <div class="legend-top"><span><i style="background:#0ea5e9"></i>Ativações</span><span><i style="background:#e11d48"></i>Cancelamentos</span></div>
      <div class="bars" data-barras></div>
      <p class="chart-note">* Mês atual, até hoje. Ativações pela data de início do contrato; cancelamentos pela data de fim dos contratos rescindidos ou encerrados.</p></section>`;

  cabecalho('Saúde dos rastreadores, instalações e clientes · ' + new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }),
    '<span class="live">Monitorando</span><button class="btn btn-ghost" data-exportar>Exportar rastreadores</button><button class="btn btn-primary" data-chamado>+ Novo chamado</button>');
  $('[data-exportar]').onclick = () => {
    if (!d) return;
    const texto = { ignicao: r => r.ignicao ? 'Ligada' : 'Desligada', ultima_conexao: r => fmt.datetime(r.ultima_conexao), conexao: r => CONN_TXT[r.conexao] };
    downloadCSV('rastreadores', colunas.map(([k, label]) => ({ label, text: texto[k] || (r => r[k]) })), lista());
  };
  $('[data-chamado]').onclick = () => openForm('atendimentos', null, {}, refreshHeader);

  const lista = () => {
    const qq = q.trim().toLowerCase();
    const l = d.rastreadores.filter(r => (!filtro || r.conexao === filtro)
      && (!qq || [r.imei, r.placa, r.cliente, r.modelo, r.operadora].some(x => String(x || '').toLowerCase().includes(qq))));
    if (ordem) l.sort((a, b) => {
      const x = a[ordem] ?? '', y = b[ordem] ?? '';
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'pt-BR')) * (asc ? 1 : -1);
    });
    return l;
  };
  const barra = g => {
    const p = pct(g.on, g.total);
    return `<div class="hbar"><div class="row"><span>${esc(g.nome)} <span class="text-muted">(${g.total} equip.)</span></span><strong>${p}%</strong></div>
      <div class="track"><div class="fill ${corBarra(p)}" style="width:${p}%"></div></div></div>`;
  };
  const agrupar = campo => {
    const m = new Map();
    for (const r of d.rastreadores) {
      if (!r.imei) continue;
      const nome = r[campo] || 'Não informado', g = m.get(nome) || { nome, total: 0, on: 0 };
      g.total++;
      if (r.conexao === 'online') g.on++;
      m.set(nome, g);
    }
    return [...m.values()].sort((a, b) => b.total - a.total).slice(0, 6).map(barra).join('') || '<p class="vazio">Nenhum rastreador instalado.</p>';
  };
  const status = r => `<span class="label ${CONN_BADGE[r.conexao]}">${CONN_TXT[r.conexao]}</span>`;
  const velocidade = r => r.conexao === 'online' ? `${num1(r.velocidade || 0)} km/h` : '—';

  function tabela() {
    const l = lista();
    $('[data-nrast]', el).textContent = `${l.length} de ${d.rastreadores.length} veículos${l.length > LIMITE ? ` · mostrando os ${LIMITE} primeiros` : ''}`;
    $('[data-rast]', el).innerHTML = l.slice(0, LIMITE).map(r => `<tr data-id="${r.id}" class="${r.id === sel ? 'sel' : ''}">
      <td class="mono">${esc(r.imei || '—')}</td><td><strong>${esc(r.placa)}</strong></td><td>${esc(r.cliente || '—')}</td><td>${esc(r.modelo || '—')}</td><td>${esc(r.operadora || '—')}</td>
      <td>${velocidade(r)}</td><td>${r.ignicao ? 'Ligada' : 'Desligada'}</td><td>${ago(r.ultima_conexao)}</td><td>${status(r)}</td></tr>`).join('')
      || '<tr><td colspan="9" class="empty">Nenhum rastreador encontrado.</td></tr>';
  }

  function detalhe() {
    const r = d.rastreadores.find(x => x.id === sel);
    if (!r) return;
    $('[data-dtitulo]', el).textContent = [r.placa, r.modelo].filter(Boolean).join(' · ');
    const item = (l, v) => `<div class="detail-item"><div class="l">${l}</div><div class="v">${v}</div></div>`;
    $('[data-detalhe]', el).innerHTML = `<div class="detail-grid">
      ${item('IMEI', `<span class="mono">${esc(r.imei || '—')}</span>`)}${item('Cliente', esc(r.cliente || '—'))}
      ${item('Operadora', esc(r.operadora || '—'))}${item('Cidade do cliente', esc(r.cidade || '—'))}
      ${item('Ignição', (r.ignicao ? 'Ligada' : 'Desligada') + (r.bloqueado ? ' <span class="label danger">Bloqueado</span>' : ''))}${item('Status', status(r))}
      ${item('Última posição', fmt.datetime(r.ultima_posicao) || '—')}${item('Último sinal', fmt.datetime(r.ultima_conexao) || '—')}</div>
      <div class="detail-acoes"><button class="btn btn-primary" data-cmd="Solicitar posição" data-v="${r.id}">Solicitar posição</button>
      ${r.lat != null && r.lng != null ? `<a class="btn btn-outline" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${r.lat},${r.lng}">Ver no mapa</a>` : ''}
      <button class="btn btn-outline" data-os>Criar ordem de serviço</button></div>`;
    $('[data-os]', el).onclick = () => openForm('ordens_servico', null, { veiculo_id: r.id }, carregar);
  }

  function desenhar() {
    const rs = d.rastreadores, n = k => rs.filter(r => r.conexao === k).length;
    const instalados = rs.filter(r => r.imei), online = instalados.filter(r => r.conexao === 'online').length;
    const clientes = d.modalidades.reduce((s, x) => s + x.n, 0), estoque = d.estoque.reduce((s, x) => s + x.n, 0);
    const resumo = lista => lista.slice(0, 3).map(x => `${x.nome}: ${x.n}`).join(' · ');
    $('[data-kpis]', el).innerHTML = [
      ['blue', 'Veículos', rs.length, `${instalados.length} com rastreador instalado`, '/veiculo/list/'],
      ['green', 'Clientes ativos', clientes, resumo(d.modalidades) || 'Nenhum cliente ativo', '/pessoa/'],
      ['red', 'Inadimplentes', d.inadimplentes, d.inadimplentes ? `${d.inadimplentes} cliente(s) com pagamento em atraso` : 'Nenhum cliente em atraso', '/financeiro/rel-inadimplentes'],
      ['green', 'Equipamentos online', online, `de ${instalados.length} · ${pct(online, instalados.length)}% da base`, '/relatorio/rel-online/'],
      ['yellow', 'Estoque total de rastreadores', estoque, resumo(d.estoque) || 'Estoque vazio', '/equipamento/estoque/'],
    ].map(([cls, t, v, sub, rota]) => `<a class="stat ${cls}" href="#${rota}"><div class="desc">${t}</div><div class="num">${v}</div><div class="more">${esc(sub)}</div></a>`).join('');

    $('[data-pizzas]', el).innerHTML =
      pizza('Veículos', 'Tempo sem comunicação', Object.entries(CONN).map(([k, c]) => ({ label: c.label, n: n(k), cor: c.color, rota: c.route })), rs.length, 'veículos')
      + pizza('Clientes ativos', 'Por modalidade', fatias(d.modalidades), clientes, 'clientes')
      + pizza('Inadimplentes', 'Situação do pagamento', [{ label: 'Em dia', n: clientes - d.inadimplentes, cor: '#22c55e' },
        { label: 'Inadimplentes', n: d.inadimplentes, cor: '#dc2626', rota: '/financeiro/rel-inadimplentes' }], d.inadimplentes, 'inadimplentes')
      + pizza('Equipamentos online', 'Online x offline', [{ label: 'Online', n: online, cor: '#22c55e' }, { label: 'Offline', n: instalados.length - online, cor: '#94a3b8' }], online, `de ${instalados.length}`)
      + pizza('Estoque de rastreadores', 'Por modelo', fatias(d.estoque), estoque, 'em estoque');

    $('[data-nalertas]', el).textContent = `${d.total_alertas} aberto(s)${d.total_alertas > d.alertas.length ? ` · ${d.alertas.length} mais recentes` : ''}`;
    $('[data-alertas]', el).innerHTML = d.alertas.map(a => `<div class="alerta ${ALERTA_ALTO.includes(a.tipo) ? 'high' : ALERTA_MEDIO.includes(a.tipo) ? 'med' : 'low'}">
      <div class="t">${esc(a.tipo)}</div><div class="d">${esc([a.placa, a.cliente, a.descricao].filter(Boolean).join(' · '))}</div><div class="time">${ago(a.data)}</div>
      <div class="acts"><button class="btn btn-sm btn-primary" data-tratar="${a.id}">Tratar</button></div></div>`).join('') || '<p class="vazio">Nenhum alerta aberto.</p>';
    $('[data-operadoras]', el).innerHTML = agrupar('operadora');
    $('[data-modelos]', el).innerHTML = agrupar('modelo');

    const feitas = d.instalacoes.filter(i => i.status === 'Finalizado').length;
    $('[data-ninst]', el).textContent = d.instalacoes.length ? `${feitas} de ${d.instalacoes.length} concluídas` : '';
    $('[data-inst]', el).innerHTML = d.instalacoes.map(i => `<div class="inst"><div><strong>${esc(String(i.data_agendamento).slice(11, 16))} · ${esc(i.categoria || 'Ordem de serviço')}</strong>
      <div class="d">${esc([i.cliente, i.placa].filter(Boolean).join(' · ') || 'Sem cliente')}</div><div class="d">Técnico: ${esc(i.tecnico || 'não definido')}</div></div>
      <div>${statusLabel(i.status)}</div></div>`).join('') || '<p class="vazio">Nenhuma ordem de serviço agendada para hoje.</p>';

    $('[data-mrr]', el).textContent = `Total mensal: ${fmt.money(d.mensal_total)}${clientes > d.clientes.length ? ` · ${d.clientes.length} maiores clientes` : ''}`;
    $('[data-clientes]', el).innerHTML = d.clientes.map(c => {
      const p = pct(c.online, c.total);
      return `<tr><td><strong>${esc(c.nome)}</strong></td><td>${esc(c.modalidade || '—')}</td><td>${c.total}</td><td>${c.valor ? `${fmt.money(c.valor)}/mês` : '—'}</td>
        <td>${c.dias > 0 ? `<span class="label danger">Atrasado · ${c.dias} dia(s)</span>` : '<span class="label success">Em dia</span>'}</td>
        <td>${c.total ? `<span class="mini-track"><span class="fill ${corBarra(p)}" style="width:${p}%"></span></span>${p}% online` : '—'}</td></tr>`;
    }).join('') || '<tr><td colspan="6" class="empty">Nenhum cliente ativo.</td></tr>';

    const { months, ativacoes: at, cancelamentos: ca } = d.contratos, max = Math.max(1, ...at, ...ca);
    $('[data-barras]', el).innerHTML = months.map((m, i) => `<div class="bar-col"><div class="pair">
      <div class="bar a" style="height:${at[i] / max * 100}%" title="Ativações: ${at[i]}"></div><div class="bar c" style="height:${ca[i] / max * 100}%" title="Cancelamentos: ${ca[i]}"></div></div>
      <div class="bar-label">${fmt.monthLabel(m).slice(0, 3)}${i === months.length - 1 ? '*' : ''}</div><div class="chart-note">${at[i]} / ${ca[i]}</div></div>`).join('');
    tabela();
    detalhe();
  }

  async function carregar() {
    const novo = await api('/dashboard/operacao');
    if (!el.isConnected) return;
    d = novo;
    desenhar();
  }

  $('[data-q]', el).oninput = e => { q = e.target.value; if (d) tabela(); };
  $('[data-filtro]', el).onchange = e => { filtro = e.target.value; if (d) tabela(); };
  el.addEventListener('click', async e => {
    const th = e.target.closest('[data-ord]');
    if (th && d) { asc = ordem === th.dataset.ord ? !asc : true; ordem = th.dataset.ord; return tabela(); }
    const tr = e.target.closest('[data-rast] tr[data-id]');
    if (tr) { sel = +tr.dataset.id; tabela(); return detalhe(); }
    const t = e.target.closest('[data-tratar]');
    if (!t) return;
    const texto = await promptDialog('Tratar alerta', 'Descreva a tratativa');
    if (texto === null) return;
    try { await api(`/action/eventos/${t.dataset.tratar}/tratar`, { method: 'POST', body: { input: texto } }); toast('Alerta tratado.'); await carregar(); refreshHeader(); }
    catch (err) { toast(err.message, true); }
  });
  const iv = setInterval(() => {
    if (!el.isConnected) clearInterval(iv);
    else if (!document.hidden) carregar().catch(() => { /* tenta de novo em 30 s */ });
  }, 30000);
  onLeave(() => clearInterval(iv));
  try { await carregar(); }
  catch (e) { if (el.isConnected) el.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; }
}
