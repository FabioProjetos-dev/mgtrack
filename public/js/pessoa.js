// Cadastro de pessoa (formulário por categoria), ficha com menu lateral, cobrança, painel do consultor e documentos do pedido.

/* ---------- Cadastro ---------- */
async function telaPessoa(el, id, { categoria } = {}) {
  el.innerHTML = '<div class="loading">Carregando...</div>';
  const ent = App.meta.pessoas;
  let row = {};
  if (id) row = await api(`/e/pessoas/${id}`);
  else {
    for (const f of ent.fields) row[f.name] = f.def ?? null;
    if (categoria) row.categoria_id = (await api('/pessoas/categorias')).find(c => c.comportamento === categoria)?.id ?? null;
  }
  if (id) $('[data-title]').textContent = `Editar — ${row.nome}`;
  el.innerHTML = portlet({ title: id ? row.nome : 'Nova pessoa', body: `<div data-form></div>
    ${id ? '' : `<label class="check acesso"><input type="checkbox" data-acesso checked> Criar acesso ao portal do cliente (login = CPF/CNPJ, com senha provisória)</label>`}
    <div class="form-rodape"><button class="btn btn-outline" data-voltar>Voltar</button><span class="grow"></span>
      <button class="btn btn-outline" data-salvar="lista">Salvar e voltar</button><button class="btn btn-primary" data-salvar="ficha"><i class="fa fa-check"></i> Salvar e exibir detalhes</button></div>` });
  const { form, coletar } = await montarFormulario($('[data-form]', el), ent, row, { id });
  // O portal é do cliente: para equipe, prestador e fornecedor a opção some
  const cats = id ? [] : await api('/pessoas/categorias'), acesso = $('[data-acesso]', el), selCat = $('[name="categoria_id"]', form);
  const mostrarAcesso = () => { const c = cats.find(x => String(x.id) === selCat?.value)?.comportamento || 'Cliente'; acesso.closest('label').hidden = c !== 'Cliente'; };
  if (acesso) { selCat?.addEventListener('change', mostrarAcesso); mostrarAcesso(); }
  form.addEventListener('submit', e => { e.preventDefault(); $('[data-salvar="ficha"]', el).click(); });
  $('[data-voltar]', el).onclick = () => go(id ? `/pessoa/detalhes/${id}` : '/pessoa/');
  $$('[data-salvar]', el).forEach(b => { b.onclick = async () => {
    const bts = $$('[data-salvar]', el); bts.forEach(x => { x.disabled = true; });
    try {
      const data = await coletar(id ? { pessoa_id: id } : {});
      if (!id) data.criar_acesso = acesso.checked && !acesso.closest('label').hidden ? 1 : 0;
      const r = await api(`/e/pessoas${id ? '/' + id : ''}`, { method: id ? 'PUT' : 'POST', body: data });
      invalidateOptions('pessoas'); toast(id ? 'Pessoa atualizada.' : 'Pessoa cadastrada.');
      go(b.dataset.salvar === 'ficha' ? `/pessoa/detalhes/${r.id}` : '/pessoa/');
      mostrarExtra(r._extra);
    } catch (e) { toast(e.message, true); bts.forEach(x => { x.disabled = false; }); }
  }; });
}
Pages.pessoaForm = el => telaPessoa(el, null);
Pages.pessoaNova = (el, categoria) => telaPessoa(el, null, { categoria });
Pages.pessoaEditar = (el, id) => telaPessoa(el, +id);

/* ---------- Ficha ---------- */
const ABAS_FICHA = [
  { k: 'dados', t: 'Dados cadastrais', i: 'fa-id-card' },
  { k: 'veiculos', t: 'Veículos', i: 'fa-car', e: 'veiculos' },
  { k: 'usuarios', t: 'Usuários', i: 'fa-user-lock', e: 'acessos_cliente' },
  { k: 'pedidos', t: 'Pedidos', i: 'fa-file-signature', e: 'pedidos' },
  { k: 'linha-do-tempo', t: 'Linha do tempo', i: 'fa-timeline', e: 'linha_tempo' },
  { k: 'motoristas', t: 'Motoristas', i: 'fa-id-badge', e: 'motoristas' },
  { k: 'cartoes', t: 'Cartão de crédito', i: 'fa-credit-card', e: 'cartoes_credito' },
  { k: 'arquivos', t: 'Arquivos', i: 'fa-folder-open', e: 'arquivos' },
  { k: 'financeiro', t: 'Financeiro', i: 'fa-dollar-sign', e: 'contas_receber' },
  { k: 'ordens', t: 'Ordem de serviço', i: 'fa-screwdriver-wrench', e: 'ordens_servico' },
];
Pages.pessoaFicha = async (el, idTxt, abaK) => {
  const id = +idTxt, aba = ABAS_FICHA.find(a => a.k === abaK) || ABAS_FICHA[0];
  el.innerHTML = '<div class="loading">Carregando ficha...</div>';
  const [p, resumo] = await Promise.all([api(`/e/pessoas/${id}`), api(`/pessoas/${id}/resumo`)]);
  $('[data-title]').textContent = `Detalhes do cliente — ${p.nome}`;
  cabecalho([p.categoria_id__label, p.cpf_cnpj, p.telefone].filter(Boolean).join(' · '), '<a class="btn btn-outline" href="#/pessoa/"><i class="fa fa-arrow-left"></i> Voltar</a>');
  el.innerHTML = `<div class="ficha"><nav class="ficha-menu" aria-label="Ficha da pessoa">${ABAS_FICHA.map(a => `<a href="#/pessoa/detalhes/${id}/${a.k}" class="${a === aba ? 'on' : ''}" ${a === aba ? 'aria-current="page"' : ''}>
      <i class="fa ${a.i}"></i><span>${a.t}</span>${a.e && resumo['q_' + a.e] ? `<b>${resumo['q_' + a.e]}</b>` : ''}</a>`).join('')}</nav><div class="ficha-corpo">
      ${resumo.vencido > 0 ? `<div class="alert alert-danger"><i class="fa fa-triangle-exclamation"></i><div class="grow">Contas vencidas: <b>${fmt.money(resumo.vencido)}</b></div><a href="#/pessoa/detalhes/${id}/financeiro">Ver financeiro</a></div>` : ''}<div data-aba></div></div></div>`;
  $('.ficha-menu .on', el).scrollIntoView({ block: 'nearest', inline: 'center' });
  const box = $('[data-aba]', el);
  if (aba.k === 'dados') return fichaDados(box, p);
  const rota = { e: aba.e, t: aba.t, f: { pessoa_id: id } };
  if (aba.k === 'veiculos') rota.botoes = '<button class="btn btn-outline" data-os-inst><i class="fa fa-screwdriver-wrench"></i> Criar OS</button>';
  if (aba.k === 'usuarios') rota.botoes = '<a class="btn btn-outline" href="/cliente.html" target="_blank" rel="noopener"><i class="fa fa-up-right-from-square"></i> Portal do cliente</a>';
  renderCrud(box, rota);
  $('[data-os-inst]', box)?.addEventListener('click', () => openForm('ordens_servico', null, { pessoa_id: id, telefone: p.telefone, endereco: [p.endereco, p.numero, p.bairro, p.cidade].filter(Boolean).join(', ') }));
};

// Os painéis seguem as mesmas abas do cadastro; campo que não vale para a categoria só aparece se tiver valor
async function fichaDados(box, p) {
  const cats = await api('/pessoas/categorias'), comp = cats.find(c => c.id === p.categoria_id)?.comportamento || 'Cliente';
  const grupos = []; let g = null;
  for (const f of App.meta.pessoas.fields) {
    if (f.hidden || f.type === 'secret') continue;
    if (f.tab) { g = { t: f.tab, c: [] }; grupos.push(g); }
    const vale = (!f.so || f.so.includes(comp)) && (!f.menos || !f.menos.includes(comp)), v = p[f.name];
    if (vale || (v != null && v !== '' && v !== 0)) g.c.push(f);
  }
  const fone = v => { const d = String(v || '').replace(/\D/g, ''); return d.length >= 10 ? ` <a href="https://wa.me/${d.length <= 11 ? '55' + d : d}" target="_blank" rel="noopener" title="Abrir no WhatsApp" aria-label="WhatsApp"><i class="fa-brands fa-whatsapp" style="color:#16a34a"></i></a>` : ''; };
  const listaHTML = f => { const l = lerLista(p[f.name]); return l.length ? `<div class="table-wrap"><table class="tbl"><thead><tr>${f.cols.map(c => `<th>${esc(c[1])}</th>`).join('')}</tr></thead><tbody>${l.map(x => `<tr>${f.cols.map(([n, , t]) => `<td>${t === 'bool' ? (x[n] ? 'Sim' : '') : esc(x[n] ?? '')}${n === 'numero' && x.whatsapp ? fone(x[n]) : ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<span class="text-muted">—</span>'; };
  box.innerHTML = `<div class="toolbar"><a class="btn btn-primary" href="#/pessoa/update/${p.id}"><i class="fa fa-pen"></i> Editar informações</a>
      <button class="btn btn-outline" data-list><i class="fa fa-list-check"></i> Cadastrar no ListSystem</button><span class="grow"></span><button class="btn btn-outline" onclick="window.print()"><i class="fa fa-print"></i> Imprimir</button>
      <button class="btn btn-red" data-excluir><i class="fa fa-trash"></i> Excluir</button></div>
    ${grupos.filter(x => x.c.length).map(x => portlet({ title: x.t, body: `<dl class="dados">${x.c.map(f => `<div class="${['lista', 'textarea'].includes(f.type) ? 'full' : ''}"><dt>${esc(f.label)}</dt>
      <dd>${f.type === 'lista' ? listaHTML(f) : f.type === 'textarea' ? esc(p[f.name] || '—').replace(/\n/g, '<br>') : (cellHTML(f, p) || '<span class="text-muted">—</span>') + (f.type === 'tel' ? fone(p[f.name]) : '')}</dd></div>`).join('')}</dl>` })).join('')}`;
  $('[data-list]', box).onclick = () => openForm('listsystem', null, { pessoa_id: p.id, nome: p.nome, cpf_cnpj: p.cpf_cnpj, data_inclusao: todayISO() });
  $('[data-excluir]', box).onclick = async () => {
    if (!await confirmDialog(`Excluir ${p.nome}? Arquivos, usuários do portal, cartões e linha do tempo também são excluídos.`, { okText: 'Excluir', danger: true })) return;
    try { await api(`/e/pessoas/${p.id}`, { method: 'DELETE' }); invalidateOptions('pessoas'); toast('Pessoa excluída.'); go('/pessoa/'); } catch (e) { toast(e.message, true); }
  };
}

/* ---------- Cobrança ---------- */
Pages.cobranca = async el => {
  let l = [], q = '';
  el.innerHTML = portlet({ title: 'Contas vencidas em cobrança', body: `<p class="sub text-muted">Entram aqui os clientes com "Enviar conta vencida para cobrança" marcado na aba Ações do cadastro.</p>
    <div class="toolbar"><div class="search-box"><i class="fa fa-search"></i><input class="input input-sm" data-q placeholder="Cliente ou descrição" aria-label="Procurar"></div><b data-tot></b><span class="grow"></span><button class="btn btn-outline btn-sm" data-csv><i class="fa fa-file-csv"></i> Exportar</button></div>
    <div class="table-wrap"><table class="tbl"><thead><tr><th>Cliente</th><th>Descrição</th><th class="num">Valor</th><th>Vencimento</th><th class="num">Atraso</th><th>Última tratativa</th><th>Última observação</th><th class="num">Qtd. obs.</th><th></th></tr></thead><tbody data-body></tbody></table></div>` });
  const filtrar = () => l.filter(x => !q || `${x.cliente} ${x.descricao}`.toLowerCase().includes(q));
  const render = () => {
    const v = filtrar();
    $('[data-tot]', el).textContent = `${v.length} conta(s) · ${fmt.money(v.reduce((s, x) => s + x.valor, 0))}`;
    $('[data-body]', el).innerHTML = v.map(x => `<tr><td><a href="#/pessoa/detalhes/${x.pessoa_id}/financeiro">${esc(x.cliente)}</a><br><small class="text-muted">${esc(x.telefone || '')}</small></td><td>${esc(x.descricao)}</td><td class="num">${fmt.money(x.valor)}</td><td>${fmt.date(x.vencimento)}</td>
      <td class="num">${x.dias} dia(s)</td><td>${fmt.datetime(x.ultima)}</td><td>${esc(String(x.obs || '').slice(0, 90))}</td><td class="num">${x.qtd}</td>
      <td class="actions"><button class="btn btn-sm btn-primary" data-trat="${x.id}">Registrar contato</button> <button class="btn btn-sm btn-outline" data-baixar="${x.id}">Baixar</button></td></tr>`).join('') || '<tr><td colspan="9" class="empty">Nenhuma conta em cobrança</td></tr>';
  };
  const load = async () => { l = await api('/cobranca/vencidas'); render(); };
  $('[data-q]', el).oninput = e => { q = e.target.value.trim().toLowerCase(); render(); };
  $('[data-csv]', el).onclick = () => downloadCSV('Cobrança', [['cliente', 'Cliente'], ['telefone', 'Telefone'], ['descricao', 'Descrição'], ['valor', 'Valor'], ['vencimento', 'Vencimento'], ['dias', 'Dias de atraso'], ['obs', 'Última observação']]
    .map(([k, label]) => ({ label, text: r => k === 'vencimento' ? fmt.date(r[k]) : typeof r[k] === 'number' ? String(r[k]).replace('.', ',') : r[k] ?? '' })), filtrar());
  el.addEventListener('click', async e => {
    const t = e.target.closest('[data-trat]'), b = e.target.closest('[data-baixar]');
    if (t) { const x = l.find(y => y.id === +t.dataset.trat); openForm('linha_tempo', null, { pessoa_id: x.pessoa_id, conta_receber_id: x.id, tipo: 'Cobrança', titulo: 'Contato de cobrança' }, load); }
    if (b && await confirmDialog('Registrar o recebimento desta conta com a data de hoje?')) { try { toast((await api(`/action/contas_receber/${b.dataset.baixar}/baixar`, { method: 'POST', body: {} })).message); load(); } catch (err) { toast(err.message, true); } }
  });
  await load();
};

/* ---------- Dashboard Consultor ---------- */
Pages.dashConsultor = async el => {
  const cons = await options('consultores', true), st = { consultor: cons[0]?.id || '', mes: '', por: 'vencimento' };
  if (!cons.length) { el.innerHTML = portlet({ title: 'Dashboard Consultor', body: '<p class="placeholder">Cadastre uma pessoa com a categoria Consultor ou Vendedor.</p>' }); return; }
  const load = async () => {
    const d = await api('/consultor/painel' + qs(st)); st.mes = d.mes;
    const card = (cor, rot, v, sub = '') => `<div class="stat ${cor}"><div class="desc">${rot}</div><div class="num">${v}</div><div class="more">${sub}</div></div>`;
    el.innerHTML = `<div class="toolbar"><select class="input input-sm" data-k="consultor" aria-label="Consultor">${cons.map(c => `<option value="${c.id}" ${String(c.id) === String(st.consultor) ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>
      <select class="input input-sm" data-k="mes" aria-label="Mês">${monthOptions(13, d.mes)}</select><select class="input input-sm" data-k="por" aria-label="Filtrar por"><option value="vencimento">Por data de vencimento</option><option value="pagamento" ${st.por === 'pagamento' ? 'selected' : ''}>Por data de pagamento</option></select></div>
      <div class="stats stats-valor">${card('blue', 'Vendas', fmt.money(d.vendas.s), `${d.vendas.n} pedido(s) no mês`)}${card('green', 'Comissão', fmt.money(d.total), `${fmt.money(d.paga)} já recebida do cliente`)}${card('yellow', 'Comissão em aberto', fmt.money(d.aberto))}${card('red', 'Comissão vencida', fmt.money(d.vencida), 'Cliente em atraso')}</div>
      ${portlet({ title: 'Comissões', body: `<div class="table-wrap"><table class="tbl"><thead><tr><th>Descrição</th><th>Cliente</th><th class="num">Valor</th><th class="num">Comissão</th><th>Parcela</th><th>Status</th><th>Vencimento</th></tr></thead><tbody>
        ${d.linhas.map(x => `<tr><td>${esc(x.descricao)}</td><td>${esc(x.cliente || '')}</td><td class="num">${fmt.money(x.valor)}</td><td class="num">${fmt.money(x.comissao)}</td><td>${esc(x.parcela || '')}</td><td>${statusLabel(x.status)}</td><td>${fmt.date(x.vencimento)}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Nenhuma comissão no período</td></tr>'}</tbody></table></div>` })}`;
    $$('[data-k]', el).forEach(s => { s.onchange = () => { st[s.dataset.k] = s.value; load().catch(e => toast(e.message, true)); }; });
  };
  await load();
};

/* ---------- Contrato e termos do pedido ---------- */
Telas.documentosPedido = async id => {
  try {
    const d = await api(`/pedidos/${id}/documentos`);
    if (!d.docs.length) return toast('Escolha um modelo de contrato no pedido ou cadastre um termo em Contratos.', true);
    const m = modal({ title: `Documentos do pedido ${d.numero || ''}`, size: 'lg', body: `<select class="input" data-doc aria-label="Documento">${d.docs.map((x, i) => `<option value="${i}">${esc(x.titulo)}</option>`).join('')}</select><div class="documento" data-texto></div>`,
      foot: '<button class="btn btn-outline" data-close>Fechar</button><button class="btn btn-primary" data-imp><i class="fa fa-print"></i> Imprimir</button>' });
    const html = t => esc(t).split('\f').map(x => `<section>${x}</section>`).join('');
    const ver = () => { $('[data-texto]', m.el).innerHTML = html(d.docs[$('[data-doc]', m.el).value].texto || 'Documento sem texto.'); };
    $('[data-doc]', m.el).onchange = ver; ver();
    $('[data-imp]', m.el).onclick = () => {
      const x = d.docs[$('[data-doc]', m.el).value], w = window.open('', '_blank');
      if (!w) return toast('Libere as janelas pop-up para imprimir.', true);
      w.document.write(`<!doctype html><meta charset="utf-8"><title>${esc(x.titulo)}</title><style>body{font:14px/1.6 Georgia,serif;margin:2cm}section{white-space:pre-wrap}section+section{break-before:page}</style>${html(x.texto)}`);
      w.document.close(); w.focus(); w.print();
    };
  } catch (e) { toast(e.message, true); }
};
