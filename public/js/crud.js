// Telas de cadastro genéricas geradas a partir do esquema (/api/meta).
function fieldOf(ent, name) { return ent.fields.find(f => f.name === name); }

const lerLista = v => { try { const l = typeof v === 'string' ? JSON.parse(v) : v; return Array.isArray(l) ? l : []; } catch { return []; } };
const tamanhoArquivo = n => n == null ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${nf.format(n / 1048576)} MB`;
const linkArquivo = (id, nome) => `<a href="/api/arquivos/${+id}/conteudo" target="_blank" rel="noopener"><i class="fa fa-paperclip"></i> ${esc(nome || 'Abrir arquivo')}</a>`;

function cellHTML(f, row) {
  const v = row[f.name];
  switch (f.type) {
    case 'ref': return esc(row[f.name + '__label'] ?? '');
    case 'file': return v ? linkArquivo(v, row[f.name + '__label']) : '';
    case 'lista': { const n = lerLista(v).length; return n ? `${n} linha(s)` : ''; }
    case 'money': return fmt.money(v);
    case 'number': return f.name === 'tamanho' ? tamanhoArquivo(v) : fmt.number(v);
    case 'date': return fmt.date(v);
    case 'datetime': return fmt.datetime(v);
    case 'bool': return fmt.bool(v);
    case 'color': return v ? `<span class="swatch" style="background:${esc(v)}"></span> <span class="mono">${esc(v)}</span>` : '';
    case 'select': return ['status', 'resultado', 'prioridade', 'assinatura'].includes(f.name) ? statusLabel(v) : esc(v);
    case 'textarea': { const s = String(v ?? ''); return esc(s.length > 80 ? s.slice(0, 80) + '…' : s); }
    default: return esc(v);
  }
}
function cellText(f, row) {
  const v = row[f.name];
  if (f.type === 'ref' || f.type === 'file') return row[f.name + '__label'] ?? '';
  if (f.type === 'lista') return lerLista(v).map(l => f.cols.map(([n]) => l[n]).filter(x => x !== undefined).join(' ')).join(' | ');
  if (f.type === 'bool') return v ? 'Sim' : 'Não';
  if (f.type === 'date') return fmt.date(v);
  if (f.type === 'datetime') return fmt.datetime(v);
  if (f.type === 'money' || f.type === 'number') return v == null ? '' : String(v).replace('.', ',');
  return v ?? '';
}
const isNum = f => ['money', 'number'].includes(f.type);

// Telas próprias chamadas por ações das linhas (schema: tela)
const Telas = {};
// Registros com tela própria de cadastro em vez da janela
const abrirCadastro = { pessoas: id => go(id ? `/pessoa/update/${id}` : '/pessoa/create/') };

// route: { e, t, f (filtro fixo), esconder (colunas fora da lista), pessoa (comportamentos: "Novo" abre o cadastro de pessoa), botoes (HTML extra) }
function renderCrud(el, route) {
  const ent = App.meta[route.e];
  const fixed = route.f || {};
  // Filtro com lista de valores (ex.: status Resolvido ou Fechado): vai como "a|b" e não preenche o formulário
  const presets = Object.fromEntries(Object.entries(fixed).filter(([, v]) => !Array.isArray(v)));
  const filtroFixo = Object.fromEntries(Object.entries(fixed).map(([k, v]) => [k, Array.isArray(v) ? v.join('|') : v]));
  const st = { q: '', page: 1, limit: 25, sort: '', dir: 'desc', de: '', ate: '', status: '', filtros: {} };
  const statusField = fieldOf(ent, 'status');
  const showStatusFilter = statusField && statusField.type === 'select' && !('status' in fixed);
  const actions = ent.actions || [], acoesLote = actions.filter(a => a.lote);
  const podeEditar = !ent.readonly && !ent.semEditar, podeExcluir = !ent.readonly && !ent.semExcluir;
  const marcar = podeExcluir || acoesLote.length > 0;
  const sel = new Set();

  // Colunas: as da lista + as que o usuário escolher (guardado neste navegador)
  const chaveCols = `mg.cols.${ent.key}`;
  const todas = ent.fields.filter(f => !['password', 'secret', 'lista'].includes(f.type) && !(f.name in presets) && !(route.esconder || []).includes(f.name));
  let visiveis = null;
  try { visiveis = JSON.parse(localStorage.getItem(chaveCols)); } catch { /* ignora */ }
  if (!Array.isArray(visiveis)) visiveis = ent.list;
  const counts = (ent.counts || []).map(c => ({ name: c.name, label: c.label, type: c.money ? 'money' : 'number', calc: true }));
  let cols = [];
  const calcCols = () => { cols = [...visiveis.map(n => todas.find(f => f.name === n)).filter(Boolean), ...counts]; if (!cols.length) cols = todas.slice(0, 4); };
  calcCols();
  const filtros = todas.filter(f => (f.type === 'ref' || f.type === 'select' || f.type === 'bool') && f.name !== 'status' && !f.hidden).slice(0, 14);

  el.innerHTML = portlet({
    title: route.t, icon: 'fa-table-list',
    body: `<div class="toolbar">
      ${ent.readonly || (ent.semCriar && !ent.upload) ? '' : `<button class="btn btn-primary" data-new><i class="fa ${ent.upload ? 'fa-upload' : 'fa-plus'}"></i> Adicionar</button>`}
      ${ent.lote && !Object.keys(fixed).length ? '<button class="btn btn-outline" data-importar><i class="fa fa-file-import"></i> Cadastro em lote</button>' : ''}${route.botoes || ''}
      <div class="search-box"><i class="fa fa-search"></i><input class="input input-sm" data-q placeholder="Procurar..." aria-label="Procurar"></div>
      ${showStatusFilter ? `<select class="input input-sm" data-status aria-label="Status"><option value="">Status: todos</option>${statusField.options.map(o => `<option>${esc(o)}</option>`).join('')}</select>` : ''}
      ${ent.dateField ? `<input type="date" class="input input-sm" data-de title="De"> <input type="date" class="input input-sm" data-ate title="Até">` : ''}
      ${filtros.length ? '<button class="btn btn-outline btn-sm" data-filtros aria-expanded="false"><i class="fa fa-filter"></i> Filtros <b data-nf></b></button>' : ''}
      <span class="grow"></span>
      <div class="ms" data-cols></div>
      <button class="btn btn-outline btn-sm" data-reload title="Atualizar" aria-label="Atualizar"><i class="fa fa-rotate"></i></button>
      <button class="btn btn-outline btn-sm" data-copiar title="Copiar a página" aria-label="Copiar a página"><i class="fa fa-copy"></i></button>
      <button class="btn btn-outline btn-sm" data-csv title="Exporta todos os registros do filtro"><i class="fa fa-file-csv"></i> Tudo em CSV</button>
      <button class="btn btn-outline btn-sm" onclick="window.print()" title="Imprimir ou salvar em PDF" aria-label="Imprimir"><i class="fa fa-print"></i></button>
    </div>
    <div class="filtros form-grid" data-painel hidden>${filtros.map(f => `<div><label class="lb">${esc(f.label)}</label>${f.type === 'bool'
      ? `<select class="input" data-filtro="${f.name}"><option value="">Todos</option><option value="1">Sim</option><option value="0">Não</option></select>`
      : f.type === 'ref' ? `<select class="input" data-filtro="${f.name}" data-ref="${esc(refDe(f))}"><option value="">Todos</option></select>`
        : `<select class="input" data-filtro="${f.name}"><option value="">Todos</option>${f.options.map(o => `<option>${esc(o)}</option>`).join('')}</select>`}</div>`).join('')}
      <div class="full"><button class="btn btn-outline btn-sm" data-limpar>Limpar filtros</button></div></div>
    <div class="selecao" data-selecao hidden><b data-nsel></b>
      ${acoesLote.map(a => `<button class="btn btn-sm btn-primary" data-lote="${a.key}"><i class="fa ${a.icon}"></i> ${esc(a.label)}</button>`).join('')}
      ${podeExcluir ? '<button class="btn btn-sm btn-red" data-lote-excluir><i class="fa fa-trash"></i> Excluir</button>' : ''}</div>
    <div class="table-wrap"><table class="tbl"><thead data-head></thead><tbody data-body></tbody></table></div>
    <div class="pager" data-pager></div>`,
  });
  const cabeca = () => {
    $('[data-head]', el).innerHTML = `<tr>${marcar ? '<th class="marca"><input type="checkbox" data-todos aria-label="Selecionar todos"></th>' : ''}
      ${cols.map(f => `<th class="${f.calc ? '' : 'sortable'} ${isNum(f) ? 'num' : ''}" ${f.calc ? '' : `data-sort="${f.name}"`}>${esc(f.label)}${f.calc ? '' : ' <i class="fa fa-sort text-muted" style="font-size:10px"></i>'}</th>`).join('')}<th></th></tr>`;
    if (!$('[data-body]', el).children.length) $('[data-body]', el).innerHTML = `<tr><td colspan="${cols.length + 2}" class="loading">Carregando...</td></tr>`;
  };
  cabeca();

  const params = (extra = {}) => ({ ...st.filtros, ...filtroFixo, q: st.q, page: st.page, limit: st.limit, sort: st.sort, dir: st.dir, de: st.de, ate: st.ate, status: filtroFixo.status ?? st.status, ...extra });
  let linhas = [];
  const contar = () => {
    $('[data-selecao]', el).hidden = !sel.size; $('[data-nsel]', el).textContent = `${sel.size} selecionado(s)`;
    const t = $('[data-todos]', el); if (t) t.checked = linhas.length > 0 && linhas.every(r => sel.has(r.id));
  };

  async function load() {
    try {
      const data = await api(`/e/${ent.key}${qs(params())}`);
      const body = $('[data-body]', el);
      if (!body) return;
      linhas = data.rows;
      for (const id of [...sel]) if (!linhas.some(r => r.id === id)) sel.delete(id);
      body.innerHTML = data.rows.length ? data.rows.map(r => `<tr data-id="${r.id}">
          ${marcar ? `<td class="marca"><input type="checkbox" data-marca aria-label="Selecionar" ${sel.has(r.id) ? 'checked' : ''}></td>` : ''}
          ${cols.map(f => `<td class="${isNum(f) ? 'num' : ''}">${cellHTML(f, r)}</td>`).join('')}
          <td class="actions">
            ${ent.key === 'pessoas' || (route.pessoa && r.pessoa_id) ? `<a class="btn btn-sm btn-outline" href="#/pessoa/detalhes/${ent.key === 'pessoas' ? r.id : r.pessoa_id}" title="Ficha"><i class="fa fa-address-card"></i> Ficha</a>` : ''}
            ${ent.upload ? `<a class="btn btn-sm btn-outline" href="/api/arquivos/${r.id}/conteudo" target="_blank" rel="noopener" title="Abrir"><i class="fa fa-download"></i></a>` : ''}
            ${actions.map(a => `<button class="btn btn-sm btn-outline" data-act="${a.key}" title="${esc(a.label)}" aria-label="${esc(a.label)}"><i class="fa ${a.icon}"></i></button>`).join(' ')}
            ${podeEditar ? `<button class="btn btn-sm btn-blue" data-edit title="Editar" aria-label="Editar"><i class="fa fa-pen"></i></button>` : `<button class="btn btn-sm btn-outline" data-view title="Ver" aria-label="Ver"><i class="fa fa-eye"></i></button>`}
            ${podeExcluir ? `<button class="btn btn-sm btn-red" data-del title="Excluir" aria-label="Excluir"><i class="fa fa-trash"></i></button>` : ''}
          </td></tr>`).join('')
        : `<tr><td colspan="${cols.length + 2}" class="empty"><i class="fa fa-inbox"></i> Nenhum registro encontrado</td></tr>`;
      const pages = Math.max(1, Math.ceil(data.total / st.limit));
      const from = data.total ? (st.page - 1) * st.limit + 1 : 0;
      let btns = '';
      const lo = Math.max(1, st.page - 2), hi = Math.min(pages, lo + 4);
      for (let p = lo; p <= hi; p++) btns += `<button data-pg="${p}" class="${p === st.page ? 'on' : ''}">${p}</button>`;
      $('[data-pager]', el).innerHTML = `<span>Mostrando ${from} a ${Math.min(st.page * st.limit, data.total)} de ${data.total} registros
        <select class="input input-sm" data-limit style="margin-left:8px" aria-label="Registros por página">${[10, 25, 50, 100, 150, 300].map(n => `<option ${n === st.limit ? 'selected' : ''}>${n}</option>`).join('')}</select></span>
        <span class="pages"><button data-pg="1" ${st.page <= 1 ? 'disabled' : ''} aria-label="Primeira">«</button><button data-pg="${st.page - 1}" ${st.page <= 1 ? 'disabled' : ''} aria-label="Anterior">‹</button>${btns}<button data-pg="${st.page + 1}" ${st.page >= pages ? 'disabled' : ''} aria-label="Próxima">›</button><button data-pg="${pages}" ${st.page >= pages ? 'disabled' : ''} aria-label="Última">»</button></span>`;
      contar();
    } catch (e) { toast(e.message, true); }
  }

  const novo = () => {
    if (route.pessoa) return go('/pessoa/create/categoria/' + encodeURIComponent(route.pessoa[0]));
    if (ent.upload) return enviarArquivo(presets, load);
    if (abrirCadastro[ent.key]) return abrirCadastro[ent.key]();
    openForm(ent.key, null, presets, load);
  };
  const editar = id => {
    const r = linhas.find(x => x.id === id);
    if (route.pessoa && r?.pessoa_id) return go(`/pessoa/update/${r.pessoa_id}`);
    if (abrirCadastro[ent.key]) return abrirCadastro[ent.key](id);
    openForm(ent.key, id, presets, load);
  };
  const recarregar = () => { st.page = 1; load(); };

  let timer;
  $('[data-q]', el).addEventListener('input', e => { clearTimeout(timer); timer = setTimeout(() => { st.q = e.target.value; recarregar(); }, 300); });
  $('[data-status]', el)?.addEventListener('change', e => { st.status = e.target.value; recarregar(); });
  $('[data-de]', el)?.addEventListener('change', e => { st.de = e.target.value; recarregar(); });
  $('[data-ate]', el)?.addEventListener('change', e => { st.ate = e.target.value; recarregar(); });
  $('[data-reload]', el).onclick = load;
  $('[data-new]', el)?.addEventListener('click', novo);
  $('[data-importar]', el)?.addEventListener('click', () => importarPlanilha(ent, load));
  $('[data-csv]', el).onclick = async () => {
    try {
      const data = await api(`/e/${ent.key}${qs(params({ limit: 'all', page: 1 }))}`);
      const all = [...ent.fields.filter(f => !['password', 'secret'].includes(f.type)), ...counts];
      downloadCSV(route.t, all.map(f => ({ label: f.label, text: r => cellText(f, r) })), data.rows);
    } catch (e) { toast(e.message, true); }
  };
  $('[data-copiar]', el).onclick = async () => {
    const txt = [cols.map(f => f.label), ...linhas.map(r => cols.map(f => String(cellText(f, r)).replace(/\s+/g, ' ')))].map(l => l.join('\t')).join('\n');
    try { await navigator.clipboard.writeText(txt); toast(`${linhas.length} linha(s) copiada(s).`); } catch { toast('O navegador não permitiu copiar.', true); }
  };
  multiSelect($('[data-cols]', el), { label: 'Colunas', items: todas.map(f => ({ id: f.name, label: f.label })), selected: cols.filter(c => !c.calc).map(c => c.name), onChange: v => {
    visiveis = todas.map(f => f.name).filter(n => v.includes(n));
    // Mantém primeiro a ordem original da lista
    visiveis = [...ent.list.filter(n => visiveis.includes(n)), ...visiveis.filter(n => !ent.list.includes(n))];
    try { localStorage.setItem(chaveCols, JSON.stringify(visiveis)); } catch { /* ignora */ }
    calcCols(); cabeca(); load();
  } });
  $('[data-filtros]', el)?.addEventListener('click', e => {
    const p = $('[data-painel]', el); p.hidden = !p.hidden; e.currentTarget.setAttribute('aria-expanded', String(!p.hidden));
    for (const s of $$('[data-ref]', p)) if (s.options.length === 1) options(s.dataset.ref).then(l => s.insertAdjacentHTML('beforeend', l.map(o => `<option value="${o.id}">${esc(o.label ?? '#' + o.id)}</option>`).join(''))).catch(() => {});
  });
  $('[data-limpar]', el)?.addEventListener('click', () => { st.filtros = {}; $$('[data-filtro]', el).forEach(s => { s.value = ''; }); $('[data-nf]', el).textContent = ''; recarregar(); });

  el.addEventListener('click', async e => {
    if (e.target.closest('[data-lote-excluir]')) {
      if (!await confirmDialog(`Excluir ${sel.size} registro(s)? Esta ação não pode ser desfeita.`, { okText: 'Excluir', danger: true })) return;
      return lote('excluir', 'excluído(s)');
    }
    const bl = e.target.closest('[data-lote]');
    if (bl) { const a = acoesLote.find(x => x.key === bl.dataset.lote); if (await confirmDialog(`${a.label}: ${sel.size} registro(s)?`)) lote(`acao/${a.key}`, 'processado(s)'); return; }
    const th = e.target.closest('th[data-sort]');
    if (th) { st.dir = st.sort === th.dataset.sort && st.dir === 'asc' ? 'desc' : 'asc'; st.sort = th.dataset.sort; load(); return; }
    const pg = e.target.closest('[data-pg]');
    if (pg && !pg.disabled) { st.page = +pg.dataset.pg; load(); return; }
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const id = +tr.dataset.id;
    if (e.target.closest('[data-edit]') || e.target.closest('[data-view]')) editar(id);
    else if (e.target.closest('[data-del]')) {
      if (!await confirmDialog('Deseja realmente excluir este registro?', { okText: 'Excluir', danger: true })) return;
      try { await api(`/e/${ent.key}/${id}`, { method: 'DELETE' }); invalidateOptions(ent.key); toast('Registro excluído.'); load(); } catch (err) { toast(err.message, true); }
    } else {
      const a = e.target.closest('[data-act]');
      if (!a) return;
      const def = actions.find(x => x.key === a.dataset.act);
      if (def.tela) return Telas[def.tela](id, load);
      if (def.confirma && !await confirmDialog(def.confirma, { danger: true })) return;
      let input;
      if (def.prompt) { input = await promptDialog(def.label, def.prompt); if (input === null) return; }
      try { const r = await api(`/action/${ent.key}/${id}/${def.key}`, { method: 'POST', body: { input } }); toast(r.message); load(); } catch (err) { toast(err.message, true); }
    }
  });
  async function lote(caminho, verbo) {
    try {
      const todos = [...sel], r = { feitos: 0, erros: [] };
      for (let i = 0; i < todos.length; i += 50) { const p = await api(`/lote/${ent.key}/${caminho}`, { method: 'POST', body: { ids: todos.slice(i, i + 50) } }); r.feitos += p.feitos; r.erros.push(...p.erros); }
      invalidateOptions(ent.key); sel.clear();
      if (r.erros.length) modal({ title: `${r.feitos} ${verbo}, ${r.erros.length} com erro`, size: 'sm', body: `<ul>${r.erros.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` });
      else toast(`${r.feitos} registro(s) ${verbo}.`);
    } catch (e) { toast(e.message, true); }
    load();
  }
  el.addEventListener('change', e => {
    if (e.target.matches('[data-limit]')) { st.limit = +e.target.value; recarregar(); }
    else if (e.target.matches('[data-filtro]')) {
      const { filtro } = e.target.dataset; if (e.target.value) st.filtros[filtro] = e.target.value; else delete st.filtros[filtro];
      $('[data-nf]', el).textContent = Object.keys(st.filtros).length || ''; recarregar();
    } else if (e.target.matches('[data-todos]')) { for (const r of linhas) e.target.checked ? sel.add(r.id) : sel.delete(r.id); $$('[data-marca]', el).forEach(c => { c.checked = e.target.checked; }); contar(); }
    else if (e.target.matches('[data-marca]')) { const id = +e.target.closest('tr').dataset.id; e.target.checked ? sel.add(id) : sel.delete(id); contar(); }
  });
  el.addEventListener('dblclick', e => { if (e.target.closest('button, a, input')) return; const tr = e.target.closest('tr[data-id]'); if (tr) editar(+tr.dataset.id); });
  if (route.refresh) { const iv = setInterval(load, route.refresh); onLeave(() => clearInterval(iv)); }
  load();
}

const refDe = f => f.comportamento ? `${f.ref}?comportamento=${encodeURIComponent(f.comportamento)}` : f.ref;

function inputHTML(f, v, readonly, row = {}) {
  const dis = readonly ? 'disabled' : '';
  const name = `name="${f.name}" aria-label="${esc(f.label)}"${f.ph ? ` placeholder="${esc(f.ph)}"` : ''}`;
  switch (f.type) {
    case 'textarea': return `<textarea class="input" ${name} ${dis} ${f.variaveis ? 'rows="14"' : ''}>${esc(v)}</textarea>${f.variaveis && !readonly ? `<div class="variaveis" data-vars="${f.name}"><button type="button" class="btn btn-sm btn-outline" data-ver-vars>Inserir variável</button></div>` : ''}`;
    case 'select': return `<select class="input" ${name} ${dis}><option value=""></option>${f.options.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    case 'ref': return `<select class="input" ${name} ${dis} data-ref="${esc(refDe(f))}" data-val="${esc(v ?? '')}" data-rotulo="${esc(row[f.name + '__label'] ?? '')}"><option value="">Carregando...</option></select>`;
    case 'file': return `<div class="arquivo">${v ? `<span data-atual>${linkArquivo(v, row[f.name + '__label'])} ${readonly ? '' : '<button type="button" class="btn btn-sm btn-outline" data-tirar>Remover</button>'}</span>` : ''}${readonly ? '' : `<input class="input" type="file" ${name}>`}<input type="hidden" data-arq="${f.name}" value="${esc(v ?? '')}"></div>`;
    case 'lista': return `<div class="lista" data-lista="${f.name}"><div class="table-wrap"><table class="tbl"><thead><tr>${f.cols.map(c => `<th>${esc(c[1])}</th>`).join('')}<th></th></tr></thead><tbody></tbody></table></div>${readonly ? '' : '<button type="button" class="btn btn-sm btn-outline" data-mais><i class="fa fa-plus"></i> Adicionar linha</button>'} <span class="text-muted" data-total></span></div>`;
    case 'bool': return `<label class="check"><input type="checkbox" ${name} ${v ? 'checked' : ''} ${dis}> ${esc(f.label)}</label>`;
    case 'money': case 'number': return `<input class="input" type="number" step="any" ${name} value="${esc(v ?? '')}" ${dis}>`;
    case 'date': return `<input class="input" type="date" ${name} value="${esc(v ? String(v).slice(0, 10) : '')}" ${dis}>`;
    case 'datetime': return `<input class="input" type="datetime-local" ${name} value="${esc(v ? String(v).slice(0, 16).replace(' ', 'T') : '')}" ${dis}>`;
    case 'time': return `<input class="input" type="time" ${name} value="${esc(v ?? '')}" ${dis}>`;
    case 'color': return `<input class="input" type="color" ${name} value="${esc(v || '#0ea5e9')}" style="padding:2px;height:34px" ${dis}>`;
    case 'password': case 'secret': return `<input class="input" type="password" ${name} autocomplete="new-password" placeholder="${v === undefined ? '' : 'Deixe em branco para manter'}" ${dis}>`;
    case 'email': return `<input class="input" type="email" ${name} value="${esc(v ?? '')}" ${dis}>`;
    case 'tel': return `<input class="input" type="tel" ${name} value="${esc(v ?? '')}" ${dis}>`;
    default: return `<input class="input" type="text" ${name} value="${esc(v ?? '')}" ${dis}>`;
  }
}

// Linhas de um campo lista (telefones, contatos, itens do pedido...)
async function montarLista(box, f, valor, ro) {
  const refs = {};
  for (const c of f.cols) if (c[2] === 'ref') refs[c[0]] = await options(c[3]).catch(() => []);
  const tb = $('tbody', box), linhas = () => [...tb.children];
  const add = (l = {}) => {
    const tr = document.createElement('tr');
    tr.innerHTML = f.cols.map(([n, rot, t]) => `<td>${t === 'bool' ? `<input type="checkbox" data-c="${n}" aria-label="${esc(rot)}" ${l[n] ? 'checked' : ''} ${ro ? 'disabled' : ''}>`
      : t === 'ref' ? `<select class="input" data-c="${n}" aria-label="${esc(rot)}" ${ro ? 'disabled' : ''}><option value=""></option>${refs[n].map(o => `<option value="${o.id}" ${o.id === l[n] ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`
        : `<input class="input" data-c="${n}" aria-label="${esc(rot)}" ${t === 'number' ? 'type="number" step="any"' : ''} value="${esc(l[n] ?? '')}" ${ro ? 'disabled' : ''}>`}</td>`).join('')
      + `<td class="actions">${ro ? '' : '<button type="button" class="btn btn-sm btn-red" data-menos aria-label="Remover linha"><i class="fa fa-trash"></i></button>'}</td>`;
    tb.append(tr); limite();
  };
  const ler = () => linhas().map(tr => Object.fromEntries($$('[data-c]', tr).map(i => [i.dataset.c, i.type === 'checkbox' ? (i.checked ? 1 : 0) : i.value])));
  const limite = () => {
    const b = $('[data-mais]', box); if (b) b.hidden = f.max && linhas().length >= f.max;
    if (f.name === 'itens') $('[data-total]', box).textContent = 'Total: ' + fmt.money(ler().reduce((s, i) => s + (Number(i.quantidade || 1) * Number(i.valor || 0) * (1 - Number(i.desconto || 0) / 100)), 0));
  };
  lerLista(valor).forEach(add);
  if (!ro && !linhas().length) add();
  $('[data-mais]', box)?.addEventListener('click', () => { add(); $('[data-c]', tb.lastElementChild)?.focus(); });
  box.addEventListener('click', e => { if (e.target.closest('[data-menos]')) { e.target.closest('tr').remove(); limite(); } });
  box.addEventListener('input', limite);
  return ler;
}

async function subirArquivo(arq, vinculo = {}) {
  if (arq.size > 3 * 1024 * 1024) throw new Error(`"${arq.name}" passa de 3 MB.`);
  const res = await fetch('/api/arquivos' + qs({ nome: arq.name, tipo: arq.type, ...vinculo }), { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' }, body: arq });
  const d = await res.json().catch(() => null);
  if (!res.ok) throw new Error(d?.error || (res.status === 413 ? 'Arquivo grande demais.' : `Erro ${res.status}`));
  return d;
}
function enviarArquivo(fixed, onSaved) {
  const m = modal({ title: 'Adicionar arquivo', size: 'sm', body: `<form><label class="lb">Nome</label><input class="input" name="nome" placeholder="Igual ao do arquivo"><br><br>
    <label class="lb">Arquivo (até 3 MB) <span class="req">*</span></label><input class="input" type="file" name="arq"></form>`,
    foot: '<button class="btn btn-outline" data-close>Cancelar</button><button class="btn btn-primary" data-save>Enviar</button>' });
  $('[data-save]', m.el).onclick = async e => {
    const f = $('form', m.el), arq = f.arq.files[0];
    if (!arq) return toast('Escolha o arquivo.', true);
    const b = e.currentTarget; b.disabled = true;
    try {
      const r = await subirArquivo(arq, fixed);
      if (f.nome.value.trim()) await api(`/e/arquivos/${r.id}`, { method: 'PUT', body: { nome: f.nome.value.trim() } });
      toast('Arquivo enviado.'); m.close(); onSaved?.();
    } catch (err) { toast(err.message, true); b.disabled = false; }
  };
}

// Monta os campos (com abas, quando a entidade tem) dentro de box. Devolve { form, coletar() }.
// Nas pessoas, a categoria escolhida mostra e esconde abas e campos.
async function montarFormulario(box, ent, row, { id = null, ro = false } = {}) {
  const fields = ent.fields.filter(f => !f.hidden);
  let aba = null; const abas = [];
  for (const f of fields) { if (f.tab || !aba) { aba = { nome: f.tab || '', campos: [] }; abas.push(aba); } aba.campos.push(f); }
  box.innerHTML = `${abas.length > 1 ? `<div class="tabs tabs-form" role="tablist">${abas.map((a, i) => `<button type="button" role="tab" data-aba="${i}">${esc(a.nome)}</button>`).join('')}</div>` : ''}
    <form autocomplete="off" novalidate>${abas.map((a, i) => `<div class="form-grid" data-painel-aba="${i}">${a.campos.map(f => `${f.section ? `<div class="full form-section">${esc(f.section)}</div>` : ''}
      <div class="${['textarea', 'lista'].includes(f.type) || f.full ? 'full' : ''}" data-campo="${f.name}">
        ${f.type === 'bool' ? '' : `<label class="lb">${esc(f.label)} ${f.req ? '<span class="req">*</span>' : ''}</label>`}
        ${inputHTML(f, ['password', 'secret'].includes(f.type) ? (id ? '' : undefined) : row[f.name], ro, row)}
        ${f.ajuda ? `<small class="text-muted">${esc(f.ajuda)}</small>` : ''}</div>`).join('')}</div>`).join('')}<button hidden></button></form>`;
  const form = $('form', box);
  const abrir = i => { $$('[data-aba]', box).forEach(b => b.classList.toggle('on', +b.dataset.aba === i)); $$('[data-painel-aba]', box).forEach(p => { p.hidden = +p.dataset.painelAba !== i; }); };
  abrir(0);
  $$('[data-aba]', box).forEach(b => { b.onclick = () => abrir(+b.dataset.aba); });

  // Campos de referência
  const prontos = $$('select[data-ref]', form).map(async sel => {
    const l = await options(sel.dataset.ref), cur = sel.dataset.val;
    sel.innerHTML = '<option value=""></option>' + l.map(o => `<option value="${o.id}" ${String(o.id) === cur ? 'selected' : ''}>${esc(o.label ?? '#' + o.id)}</option>`).join('');
    // Valor atual fora da lista (ex.: pessoa que mudou de categoria): continua selecionado
    if (cur && sel.value !== cur) sel.insertAdjacentHTML('beforeend', `<option value="${esc(cur)}" selected>${esc(sel.dataset.rotulo || '#' + cur)}</option>`);
  });
  const leitores = {};
  for (const f of fields) if (f.type === 'lista') prontos.push(montarLista($(`[data-lista="${f.name}"]`, form), f, row[f.name], ro).then(l => { leitores[f.name] = l; }));
  try { await Promise.all(prontos); } catch (e) { toast(e.message, true); }

  $$('[data-tirar]', form).forEach(b => { b.onclick = () => { const d = b.closest('.arquivo'); $('[data-arq]', d).value = ''; $('[data-atual]', d).remove(); }; });
  for (const f of fields) if (f.exclui && !ro) {
    const a = form.elements[f.name], b = form.elements[f.exclui], ver = () => { b.readOnly = !!a.value; };
    a.addEventListener('input', ver); ver();
  }
  $$('[data-vars]', form).forEach(d => { $('[data-ver-vars]', d).onclick = async e => {
    const vs = await api('/contratos/variaveis').catch(err => { toast(err.message, true); return []; });
    e.target.remove(); d.innerHTML = `<small class="text-muted">Clique para inserir. São trocadas pelos dados do pedido ao imprimir.</small><br>${vs.map(v => `<button type="button" class="chip-f" data-v="${v}">${v}</button>`).join(' ')}`;
    d.onclick = ev => { const b = ev.target.closest('[data-v]'); if (!b) return; const t = form.elements[d.dataset.vars]; t.setRangeText(`{{${b.dataset.v}}}`, t.selectionStart, t.selectionEnd, 'end'); t.focus(); };
  }; });

  const visivel = new Set(fields.map(f => f.name));
  if (ent.porCategoria) {
    const cats = await api('/pessoas/categorias').catch(e => { toast(e.message, true); return []; });
    const sel = form.elements[ent.porCategoria], cur = sel.value || row[ent.porCategoria] || (row.modalidade ? cats.find(c => c.nome.toUpperCase() === row.modalidade.toUpperCase())?.id : '') || '';
    sel.innerHTML = '<option value=""></option>' + cats.map(c => `<option value="${c.id}" ${String(c.id) === String(cur) ? 'selected' : ''}>${esc(c.nome)}</option>`).join('');
    const aplicar = () => {
      const comp = cats.find(c => String(c.id) === sel.value)?.comportamento || 'Cliente';
      for (const f of fields) {
        const ver = (!f.so || f.so.includes(comp)) && (!f.menos || !f.menos.includes(comp));
        ver ? visivel.add(f.name) : visivel.delete(f.name);
        $(`[data-campo="${f.name}"]`, form).hidden = !ver;
      }
      abas.forEach((a, i) => { const b = $(`[data-aba="${i}"]`, box); if (b) b.hidden = !a.campos.some(f => visivel.has(f.name)); });
      if ($('[data-aba].on', box)?.hidden) abrir(0);
    };
    sel.addEventListener('change', aplicar); aplicar();
    // Pessoa jurídica: rótulos de empresa
    const tipo = form.elements.tipo_pessoa, rotulo = () => { const pj = tipo.value === 'Jurídica'; $('[data-campo="cpf_cnpj"] .lb', form).textContent = pj ? 'CNPJ' : 'CPF'; form.elements.cpf_cnpj.placeholder = pj ? '00.000.000/0000-00' : '000.000.000-00'; };
    tipo.addEventListener('change', rotulo); rotulo();
  }

  // Lê os campos visíveis (os escondidos pela categoria não são enviados: o valor salvo fica como está)
  async function coletar(vinculo = {}) {
    const data = {};
    for (const f of fields) {
      if (!visivel.has(f.name)) continue;
      if (f.type === 'lista') { data[f.name] = leitores[f.name]?.() ?? []; continue; }
      if (f.type === 'file') { data[f.name] = $(`[data-arq="${f.name}"]`, form).value; continue; }
      const inp = form.elements[f.name];
      if (!inp) continue;
      data[f.name] = f.type === 'bool' ? (inp.checked ? 1 : 0) : inp.value;
      if (['password', 'secret'].includes(f.type) && !inp.value) delete data[f.name];
    }
    const falta = fields.find(f => f.req && visivel.has(f.name) && (data[f.name] === '' || data[f.name] == null));
    if (falta) { abrir(abas.findIndex(a => a.campos.includes(falta))); form.elements[falta.name]?.focus(); throw new Error(`Preencha o campo obrigatório: ${falta.label}`); }
    // Os arquivos só sobem depois da conferência; um que já subiu não é enviado de novo se o salvamento falhar
    for (const f of fields) if (f.type === 'file' && visivel.has(f.name)) {
      const inp = form.elements[f.name], arq = inp?.files?.[0];
      if (!arq) continue;
      const r = await subirArquivo(arq, vinculo);
      $(`[data-arq="${f.name}"]`, form).value = data[f.name] = r.id; inp.value = '';
    }
    return data;
  }
  return { form, coletar, abrir };
}

// Avisos devolvidos pela regra de negócio junto com o registro salvo
function mostrarExtra(x) {
  if (x?.aviso) toast(x.aviso);
  if (x?.acesso) modal({ title: 'Acesso do cliente criado', size: 'sm', body: `<p>Passe estes dados ao cliente. A senha só aparece agora e deve ser trocada no primeiro acesso.</p>
    <table class="tbl"><tbody><tr><td>Endereço</td><td class="mono">${esc(location.origin)}/cliente.html</td></tr><tr><td>Login</td><td class="mono">${esc(x.acesso.login)}</td></tr><tr><td>Senha provisória</td><td class="mono"><b>${esc(x.acesso.senha)}</b></td></tr></tbody></table>` });
}

async function openForm(entKey, id, defaults = {}, onSaved) {
  const ent = App.meta[entKey];
  let row = {};
  try { if (id) row = await api(`/e/${entKey}/${id}`); } catch (e) { return toast(e.message, true); }
  if (!id) for (const f of ent.fields) row[f.name] = defaults[f.name] ?? f.def ?? null;
  const ro = !!ent.readonly || (!!id && !!ent.semEditar);
  const grande = ent.fields.some(f => f.type === 'lista' || f.variaveis);
  const m = modal({ title: `${id ? (ro ? 'Visualizar' : 'Editar') : 'Adicionar'} — ${ent.label}`, size: grande ? 'lg' : '',
    body: `<div data-form></div>${id ? `<p class="text-muted" style="font-size:12px;margin:14px 0 0">#${id} · criado em ${fmt.datetime(row.created_at)} · atualizado em ${fmt.datetime(row.updated_at)}</p>` : ''}`,
    foot: `<button class="btn btn-outline" data-close>${ro ? 'Fechar' : 'Cancelar'}</button>${ro ? '' : `<button class="btn btn-primary" data-save disabled><i class="fa fa-check"></i> Salvar</button>`}` });
  const { form, coletar } = await montarFormulario($('[data-form]', m.el), ent, row, { id, ro });
  const btn = $('[data-save]', m.el);
  form.addEventListener('submit', e => { e.preventDefault(); btn?.click(); });
  if (!btn) return;
  btn.disabled = false;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      const vinculo = Object.fromEntries(['pessoa_id', 'veiculo_id'].map(k => [k, form.elements[k]?.value]));
      const data = await coletar(vinculo);
      // Campos do filtro fixo que não aparecem no formulário
      if (!id) for (const [k, v] of Object.entries(defaults)) if (!(k in data) && v != null && fieldOf(ent, k)) data[k] = v;
      const r = await api(`/e/${entKey}${id ? '/' + id : ''}`, { method: id ? 'PUT' : 'POST', body: data });
      invalidateOptions(entKey);
      toast(id ? 'Registro atualizado.' : 'Registro criado.');
      m.close(); mostrarExtra(r._extra); onSaved?.(r);
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  });
  $('input:not([type=checkbox]):not([type=hidden]), select, textarea', form)?.focus();
}

/* ---------- Cadastro em lote (planilha CSV) ---------- */
function lerCSV(txt) {
  txt = txt.replace(/^﻿/, '');
  const prim = txt.split('\n')[0], sep = prim.includes('\t') ? '\t' : prim.split(';').length >= prim.split(',').length ? ';' : ',';
  const linhas = []; let cel = '', lin = [], asp = false;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (asp) { if (c === '"') { if (txt[i + 1] === '"') { cel += '"'; i++; } else asp = false; } else cel += c; }
    else if (c === '"') asp = true;
    else if (c === sep) { lin.push(cel); cel = ''; }
    else if (c === '\n') { lin.push(cel.replace(/\r$/, '')); linhas.push(lin); lin = []; cel = ''; }
    else cel += c;
  }
  if (cel || lin.length) { lin.push(cel.replace(/\r$/, '')); linhas.push(lin); }
  const uteis = linhas.filter(l => l.some(x => x.trim()));
  const cab = (uteis.shift() || []).map(x => x.trim());
  return uteis.map(l => Object.fromEntries(cab.map((c, i) => [c, l[i] ?? ''])));
}
function importarPlanilha(ent, onSaved) {
  const campos = ent.fields.filter(f => !f.hidden && !f.fixo && !['file', 'lista', 'password', 'secret'].includes(f.type));
  const m = modal({ title: `Cadastro em lote — ${ent.plural}`, body: `
    <p>1. Baixe o modelo, preencha no Excel (uma linha por registro) e salve como CSV. 2. Envie o arquivo: ele é conferido antes de gravar.</p>
    <p class="text-muted">Obrigatório: ${esc(campos.filter(f => f.req).map(f => f.label).join(', '))}. Campos de seleção e de outros cadastros devem ter o nome igual ao do sistema.</p>
    <div class="toolbar"><button class="btn btn-outline" data-modelo><i class="fa fa-download"></i> Baixar modelo</button><input class="input" style="width:auto;flex:1" type="file" accept=".csv,text/csv,text/plain" data-arq aria-label="Planilha CSV"></div><div data-res></div>`,
    foot: '<button class="btn btn-outline" data-close>Fechar</button><button class="btn btn-primary" data-ok hidden></button>' });
  const res = $('[data-res]', m.el), ok = $('[data-ok]', m.el);
  let linhas = [], boas = [];
  $('[data-modelo]', m.el).onclick = () => downloadCSV(`modelo-${ent.key}`, campos.map(f => ({ label: f.label, text: () => '' })), []);
  const enviar = async (l, simular) => {
    const r = { ok: 0, erros: [] };
    for (let i = 0; i < l.length; i += 25) {
      res.innerHTML = `<p class="text-muted">${simular ? 'Conferindo' : 'Gravando'} ${Math.min(i + 25, l.length)} de ${l.length}...</p>`;
      const p = await api(`/importar/${ent.key}`, { method: 'POST', body: { linhas: l.slice(i, i + 25), simular } });
      r.ok += p.ok; r.erros.push(...p.erros.map(e => ({ ...e, linha: e.linha + i })));
    }
    return r;
  };
  const tabela = erros => erros.length ? `<div class="table-wrap rolagem"><table class="tbl"><thead><tr><th>Linha</th><th>Registro</th><th>Erro</th></tr></thead><tbody>${erros.map(e => `<tr><td>${e.n}</td><td>${esc(e.reg)}</td><td>${esc(e.erro)}</td></tr>`).join('')}</tbody></table></div>` : '';
  const rot = fieldOf(ent, ent.title).label;
  $('[data-arq]', m.el).onchange = async e => {
    const arq = e.target.files[0]; ok.hidden = true; if (!arq) return;
    try {
      const buf = await arq.arrayBuffer();
      let txt; try { txt = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { txt = new TextDecoder('windows-1252').decode(buf); }
      linhas = lerCSV(txt);
      if (!linhas.length) throw new Error('A planilha não tem registros.');
      if (linhas.length > 1000) throw new Error('Envie no máximo 1.000 registros por planilha.');
      const r = await enviar(linhas, true), ruins = new Set(r.erros.map(x => x.linha));
      boas = linhas.map((l, i) => ({ l, n: i + 2 })).filter((_, i) => !ruins.has(i));
      res.innerHTML = `<div class="alert ${r.erros.length ? 'alert-warn' : 'alert-info'}"><div class="grow">${boas.length} registro(s) prontos para importar${r.erros.length ? ` e ${r.erros.length} com erro` : ''}.</div></div>${tabela(r.erros.map(x => ({ n: x.linha + 2, reg: linhas[x.linha][rot] || '', erro: x.erro })))}`;
      ok.hidden = !boas.length; ok.disabled = false; ok.textContent = r.erros.length ? `Importar mesmo assim (${boas.length})` : `Importar ${boas.length}`;
    } catch (err) { res.innerHTML = `<div class="alert alert-danger">${esc(err.message)}</div>`; }
  };
  ok.onclick = async () => {
    ok.disabled = true;
    try {
      const r = await enviar(boas.map(b => b.l), false);
      res.innerHTML = `<div class="alert alert-info"><div class="grow">${r.ok} registro(s) importado(s)${r.erros.length ? `, ${r.erros.length} com erro` : ''}.</div></div>${tabela(r.erros.map(x => ({ n: boas[x.linha].n, reg: boas[x.linha].l[rot] || '', erro: x.erro })))}`;
    } catch (err) { res.insertAdjacentHTML('beforeend', `<div class="alert alert-danger">${esc(err.message)} Confira a lista antes de importar de novo: parte dos registros pode ter sido gravada.</div>`); }
    ok.hidden = true; $('[data-arq]', m.el).value = ''; invalidateOptions(ent.key); onSaved?.();
  };
}
