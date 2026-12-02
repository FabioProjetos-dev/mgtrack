// Painel do gestor (dono do MG-TRACK): empresas clientes, planos, pagamentos, termo, site, administradores e configurações.
// Mesmas funções do painel da plataforma do Gestão Locadora (LeandroLoc). API em /api/gestor/*.

/* ───────────── Utilitários do painel ───────────── */

const gApi = (path, opts) => api('/gestor' + path, opts);
const lbl = (txt, cls = '') => `<span class="label ${cls}">${esc(txt)}</span>`;
const textoPuro = html => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent.trim(); };
const diasAte = d => Math.round((new Date(d + 'T00:00:00') - new Date(todayISO() + 'T00:00:00')) / 86400000);
const comLimite = (n, lim) => lim == null ? String(n) : `${n} / ${lim}`;

// Tabela simples: cols [{ t, k, render(row), csv(row), cls, total }], actions [{ label, icon, cls, show(row), run(row) }]
function gTable(el, { cols, rows = [], actions = [], onRow, empty = 'Nenhum registro.' }) {
  let data = rows;
  const cell = (c, r) => c.render ? c.render(r) : esc(r[c.k] ?? '');
  function draw() {
    const tot = cols.some(c => c.total);
    el.innerHTML = `<div class="table-wrap"><table class="tbl"><thead><tr>${cols.map(c => `<th class="${c.cls || ''}">${esc(c.t)}</th>`).join('')}${actions.length ? '<th></th>' : ''}</tr></thead>
      <tbody>${data.length ? data.map((r, i) => `<tr data-i="${i}" ${onRow ? 'style="cursor:pointer"' : ''}>${cols.map(c => `<td class="${c.cls || ''}">${cell(c, r)}</td>`).join('')}
        ${actions.length ? `<td class="actions">${actions.filter(a => !a.show || a.show(r)).map((a, j) => `<button class="btn btn-sm ${a.cls || 'btn-outline'}" data-a="${actions.indexOf(a)}" title="${esc(a.label)}">${a.icon ? `<i class="fa ${a.icon}"></i> ` : ''}${esc(a.label)}</button>`).join(' ')}</td>` : ''}</tr>`).join('')
        : `<tr><td colspan="${cols.length + 1}" class="empty"><i class="fa fa-inbox"></i> ${esc(empty)}</td></tr>`}</tbody>
      ${tot && data.length ? `<tfoot><tr>${cols.map((c, i) => `<td class="${c.cls || ''}">${c.total ? fmt.money(data.reduce((s, r) => s + Number(r[c.k] || 0), 0)) : i === 0 ? 'Total' : ''}</td>`).join('')}${actions.length ? '<td></td>' : ''}</tr></tfoot>` : ''}
      </table></div>`;
  }
  el.addEventListener('click', async e => {
    const tr = e.target.closest('tr[data-i]');
    if (!tr) return;
    const row = data[+tr.dataset.i];
    const b = e.target.closest('[data-a]');
    try {
      if (b) { b.disabled = true; await actions[+b.dataset.a].run(row); b.disabled = false; }
      else if (onRow) await onRow(row);
    } catch (err) { toast(err.message, true); if (b) b.disabled = false; }
  });
  draw();
  return {
    update(r) { data = r; draw(); },
    csv(name) { downloadCSV(name, cols.map(c => ({ label: c.t, text: r => c.csv ? c.csv(r) : textoPuro(cell(c, r)) })), data); },
  };
}

// Formulário em janela. fields: [{ section } | { name, label, type, full, req, help, options: [[valor, texto]], rows, attrs, ph }]
// Resolve com o retorno de onSave (ou null se cancelar). Erros de onSave aparecem na janela.
function gForm({ title, fields, values = {}, saveText = 'Salvar', before = '', onSave, size = '', afterRender }) {
  return new Promise(resolve => {
    const input = f => {
      const v = values[f.name], n = `name="${f.name}" ${f.attrs || ''} ${f.req ? 'required' : ''}`;
      switch (f.type) {
        case 'textarea': return `<textarea class="input" ${n} rows="${f.rows || 4}" placeholder="${esc(f.ph || '')}">${esc(v ?? '')}</textarea>`;
        case 'select': return `<select class="input" ${n}>${f.empty === false ? '' : '<option value=""></option>'}${f.options.map(([o, t]) => `<option value="${esc(o)}" ${String(o) === String(v ?? f.def ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
        case 'checkbox': return `<label class="check"><input type="checkbox" ${n} ${(v ?? f.def) ? 'checked' : ''}> ${esc(f.label)}</label>`;
        case 'money': case 'number': return `<input class="input" type="number" step="${f.type === 'money' ? '0.01' : '1'}" ${n} value="${esc(v ?? f.def ?? '')}" placeholder="${esc(f.ph || '')}">`;
        case 'date': return `<input class="input" type="date" ${n} value="${esc(v ? String(v).slice(0, 10) : '')}">`;
        default: return `<input class="input" type="${f.type || 'text'}" ${n} value="${esc(v ?? f.def ?? '')}" placeholder="${esc(f.ph || '')}" autocomplete="off">`;
      }
    };
    const body = `${before}<form class="form-grid" autocomplete="off">${fields.map(f => f.section
      ? `<div class="full form-section">${esc(f.section)}</div>`
      : `<div class="${f.full || f.type === 'textarea' ? 'full' : ''}">${f.type === 'checkbox' ? '' : `<label class="lb">${esc(f.label)} ${f.req ? '<span class="req">*</span>' : ''}</label>`}
          ${input(f)}${f.help ? `<small class="text-muted" style="display:block;margin-top:3px">${esc(f.help)}</small>` : ''}</div>`).join('')}</form>
      <p class="g-erro" data-erro></p>`;
    const m = modal({ title, body, size, foot: `<button class="btn btn-outline" data-close>Cancelar</button><button class="btn btn-primary" data-ok><i class="fa fa-check"></i> ${esc(saveText)}</button>` });
    const form = $('form', m.el), erro = $('[data-erro]', m.el), ok = $('[data-ok]', m.el);
    let done = false;
    afterRender?.(form);
    form.addEventListener('submit', e => { e.preventDefault(); ok.click(); });
    ok.onclick = async () => {
      erro.textContent = '';
      const d = {};
      for (const f of fields) {
        if (f.section) continue;
        const el = form.elements[f.name];
        d[f.name] = f.type === 'checkbox' ? el.checked : el.value.trim();
        if (f.req && d[f.name] === '') { erro.textContent = `Preencha: ${f.label}`; el.focus(); return; }
      }
      ok.disabled = true;
      try { const r = await onSave(d); done = true; m.close(); resolve(r ?? true); }
      catch (err) { erro.textContent = err.message; ok.disabled = false; }
    };
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); if (!done) resolve(null); } });
    obs.observe(document.body, { childList: true });
    $('input:not([type=checkbox]), select, textarea', form)?.focus();
  });
}

const gStat = (cls, icon, num, desc) => `<div class="stat ${cls}" style="cursor:default"><i class="fa ${icon} bg-icon"></i><div class="num">${num}</div><div class="desc">${esc(desc)}</div><div class="more"><span>&nbsp;</span></div></div>`;
const gToolbar = botoes => `<div class="toolbar">${botoes}</div>`;

/* ───────────── Empresas clientes ───────────── */

function situacaoConta(c) {
  const hj = todayISO();
  if (!c.ativo) return lbl('Bloqueada', 'danger');
  if (c.vencimento && c.vencimento < hj) return lbl(c.em_teste ? 'Teste encerrado' : 'Vencida', 'danger');
  if (c.em_teste) return lbl('Em teste', 'info');
  if (c.vencimento && diasAte(c.vencimento) <= 7) return lbl('Vence em breve', 'warning');
  return lbl('Ativa', 'success');
}

async function formConta(conta, planos, depois) {
  const opcoesPlano = planos.map(p => [p.id, `${p.nome}${p.preco_mensal ? ` — ${fmt.money(p.preco_mensal)}/veículo${p.minimo_veiculos ? ` (mín. ${p.minimo_veiculos})` : ''}` : ''}`]);
  const fields = [
    { section: 'Dados da empresa' },
    { name: 'nome', label: 'Nome da empresa', req: true, full: true },
    { name: 'documento', label: 'CNPJ / CPF' }, { name: 'cidade', label: 'Cidade/UF' },
    { name: 'responsavel', label: 'Responsável' }, { name: 'telefone', label: 'Telefone / WhatsApp', type: 'tel' },
    { name: 'email', label: 'E-mail de contato', type: 'email', full: true },
    { section: 'Plano e assinatura' },
    { name: 'plano_id', label: 'Plano', type: 'select', options: opcoesPlano, help: 'Ao escolher, preenche nome, valor e limites.' },
    { name: 'plano_nome', label: 'Nome do plano (como aparece para o cliente)' },
    { name: 'valor_veiculo', label: 'Valor por veículo (mensal)', type: 'money', help: 'A mensalidade é este valor × veículos cadastrados.' },
    { name: 'minimo_veiculos', label: 'Mínimo de veículos cobrados', type: 'number', attrs: 'min="0"', help: 'Cobra pelo menos esta quantidade, mesmo com menos veículos.' },
    { name: 'vencimento', label: 'Vencimento da assinatura', type: 'date', help: 'Depois desta data o acesso é bloqueado. Vazio = sem vencimento.' },
    { name: 'limite_veiculos', label: 'Limite de veículos', type: 'number', help: 'Vazio = ilimitado', attrs: 'min="0"' },
    { name: 'limite_usuarios', label: 'Limite de usuários', type: 'number', help: 'Vazio = ilimitado', attrs: 'min="0"' },
    { name: 'ativo', label: 'Acesso liberado', type: 'checkbox', def: true },
    { name: 'em_teste', label: 'Em teste grátis (sem limites; renovar encerra o teste)', type: 'checkbox' },
    { name: 'observacoes', label: 'Observações internas', type: 'textarea', rows: 2 },
  ];
  if (!conta) fields.push({ section: 'Primeiro acesso da empresa (administrador)' },
    { name: 'admin_nome', label: 'Nome do administrador', req: true, full: true },
    { name: 'admin_email', label: 'E-mail (login)', type: 'email', req: true },
    { name: 'admin_senha', label: 'Senha inicial', req: true, attrs: 'minlength="6"', help: 'Envie ao cliente; ele pode trocar depois em Minha Conta.' });
  const r = await gForm({
    title: conta ? 'Editar empresa: ' + conta.nome : 'Nova empresa cliente', fields, saveText: conta ? 'Salvar' : 'Criar empresa',
    values: conta || { vencimento: isoDate(addDays(new Date(), 30)), ativo: 1 },
    before: conta ? '' : '<div class="alert alert-info"><i class="fa fa-circle-info"></i><div>A empresa já é criada com o grupo de administradores e as categorias de OS padrão. Ela só verá os próprios dados.</div></div>',
    afterRender: form => {
      form.plano_id.addEventListener('change', () => {
        const p = planos.find(x => String(x.id) === form.plano_id.value);
        if (!p) return;
        form.plano_nome.value = p.nome;
        form.valor_veiculo.value = p.preco_mensal ?? '';
        form.minimo_veiculos.value = p.minimo_veiculos || '';
        form.limite_veiculos.value = p.limite_veiculos ?? '';
        form.limite_usuarios.value = p.limite_usuarios ?? '';
      });
    },
    onSave: d => conta ? gApi('/contas/' + conta.id, { method: 'PUT', body: d }) : gApi('/contas', { method: 'POST', body: d }),
  });
  if (r) { toast(conta ? 'Empresa atualizada.' : `Empresa "${r.nome}" criada. Envie o login e a senha ao cliente.`); depois(); }
}

async function usuariosConta(conta) {
  const m = modal({ title: 'Usuários — ' + conta.nome, size: 'lg', body: '<div class="toolbar"><button class="btn btn-primary btn-sm" data-novo><i class="fa fa-plus"></i> Novo usuário</button></div><div data-lista></div>',
    foot: '<button class="btn btn-outline" data-close>Fechar</button>' });
  let versao = null;
  try { versao = (await gApi('/termos')).versao; } catch { /* ignora */ }
  const tabela = gTable($('[data-lista]', m.el), {
    cols: [
      { t: 'Nome', k: 'nome' }, { t: 'Login', k: 'login' }, { t: 'E-mail', k: 'email' },
      { t: 'Situação', k: 'ativo', render: u => u.ativo ? lbl('Ativo', 'success') : lbl('Inativo') },
      { t: 'Termo aceito', k: 'termos_versao', render: u => u.termos_versao ? `v${u.termos_versao}${versao && u.termos_versao < versao ? ' ' + lbl('desatualizado', 'warning') : ''}` : '<span class="text-muted">não</span>' },
      { t: 'Último acesso', k: 'ultimo_acesso', render: u => u.ultimo_acesso ? fmt.datetime(u.ultimo_acesso) : '<span class="text-muted">nunca</span>' },
    ],
    actions: [
      { label: 'Senha', icon: 'fa-key', run: async u => {
        const r = await gForm({ title: 'Nova senha para ' + u.nome, size: 'sm', fields: [{ name: 'senha', label: 'Nova senha', req: true, full: true, attrs: 'minlength="6"' }],
          onSave: d => gApi('/usuarios/' + u.id, { method: 'PUT', body: d }) });
        if (r) toast('Senha redefinida. Informe ao usuário.');
      } },
      { label: 'Desativar', show: u => u.ativo, run: async u => { await gApi('/usuarios/' + u.id, { method: 'PUT', body: { ativo: false } }); carregar(); } },
      { label: 'Ativar', show: u => !u.ativo, run: async u => { await gApi('/usuarios/' + u.id, { method: 'PUT', body: { ativo: true } }); carregar(); } },
      { label: 'Excluir', icon: 'fa-trash', cls: 'btn-red', run: async u => {
        if (!await confirmDialog(`Excluir o usuário ${u.nome}?`, { okText: 'Excluir', danger: true })) return;
        await gApi('/usuarios/' + u.id, { method: 'DELETE' }); carregar();
      } },
    ],
    empty: 'Nenhum usuário.',
  });
  async function carregar() { tabela.update(await gApi(`/contas/${conta.id}/usuarios`)); }
  $('[data-novo]', m.el).onclick = async () => {
    const r = await gForm({ title: 'Novo usuário — ' + conta.nome, fields: [
      { name: 'nome', label: 'Nome', req: true, full: true },
      { name: 'login', label: 'Login (e-mail)', type: 'email', req: true },
      { name: 'senha', label: 'Senha inicial', req: true, attrs: 'minlength="6"' },
    ], onSave: d => gApi(`/contas/${conta.id}/usuarios`, { method: 'POST', body: { ...d, email: d.login } }) });
    if (r) { toast('Usuário criado.'); carregar(); }
  };
  carregar();
}

/* Dados que ficaram na conta do dono (de antes do painel separado por login) → nova empresa cliente */
const NOMES_TABELAS = {
  pessoas: 'pessoas', usuarios: 'usuários', veiculos: 'veículos', equipamentos: 'equipamentos', chips: 'chips', contratos: 'contratos',
  contas_receber: 'contas a receber', contas_pagar: 'contas a pagar', cobrancas: 'cobranças', ordens_servico: 'ordens de serviço',
  atendimentos: 'atendimentos', eventos: 'eventos', viagens: 'viagens', cercas: 'cercas', estoques: 'locais de estoque', tecnicos: 'técnicos',
  motoristas: 'motoristas', manutencoes: 'manutenções', sinistros: 'sinistros', vistorias: 'vistorias', bancos: 'bancos',
};
const BASE_CONTA = ['grupos_permissao', 'categorias_os', 'logs'];
const NO_PAINEL = ['equipamentos', 'estoques', 'vendas_equipamento', 'comandos_personalizados', 'transferencias'];
function resumoDados(tabelas) {
  const itens = Object.entries(tabelas).filter(([t]) => !BASE_CONTA.includes(t)).sort((a, b) => b[1] - a[1]);
  const um = { pessoas: 'pessoa', usuarios: 'usuário', veiculos: 'veículo', equipamentos: 'equipamento', chips: 'chip', contratos: 'contrato' };
  const conhecidos = itens.filter(([t]) => NOMES_TABELAS[t]), outros = itens.filter(([t]) => !NOMES_TABELAS[t]).reduce((s, [, n]) => s + n, 0);
  return conhecidos.map(([t, n]) => `<b>${n}</b> ${n === 1 && um[t] ? um[t] : NOMES_TABELAS[t]}`).concat(outros ? [`<b>${outros}</b> outros registros`] : []).join(', ');
}

async function avisoDadosDono(box, depois) {
  let info;
  try { info = await gApi('/conta-dono/dados'); } catch { return; }
  if (!info.total) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="alert alert-warn"><i class="fa fa-box-archive"></i><div class="grow">
      <b>A sua conta ainda tem dados de antes do Painel do Gestor</b>: ${resumoDados(info.tabelas)}.
      Como o login de gestor agora abre só o painel, esses dados não aparecem mais para você. Mova-os para uma empresa cliente nova, com login próprio.</div>
    <button class="btn btn-primary btn-sm" data-mover><i class="fa fa-truck-ramp-box"></i> Mover para uma nova empresa</button></div>`;
  $('[data-mover]', box).onclick = async () => {
    const equipLivres = info.tabelas.equipamentos ? ' Os locais de estoque vão para a empresa; os rastreadores que ficarem saem do local de estoque.' : '';
    const dados = await gForm({
      title: 'Mover dados para uma nova empresa cliente', saveText: 'Continuar',
      before: `<div class="alert alert-info"><i class="fa fa-circle-info"></i><div>Vão para a empresa nova: ${resumoDados(info.tabelas)}, além de grupos de permissão e configurações.
        Ficam com você: os usuários com acesso de gestor e o financeiro do Painel do Gestor. A empresa é criada <b>sem vencimento e sem limites</b>;
        ajuste plano e vencimento depois, em Empresas clientes. Os usuários que forem junto continuam com o mesmo login e senha, mas terão de aceitar o Termo de Uso.</div></div>`,
      values: { manter_estoque: false },
      fields: [
        { section: 'Dados da empresa' },
        { name: 'nome', label: 'Nome da empresa', req: true, full: true },
        { name: 'documento', label: 'CNPJ / CPF' }, { name: 'cidade', label: 'Cidade/UF' },
        { name: 'responsavel', label: 'Responsável' }, { name: 'telefone', label: 'Telefone / WhatsApp', type: 'tel' },
        { name: 'email', label: 'E-mail de contato', type: 'email', full: true },
        { section: 'Administrador da empresa (login novo)' },
        { name: 'admin_nome', label: 'Nome do administrador', req: true, full: true },
        { name: 'admin_email', label: 'E-mail (login)', type: 'email', req: true },
        { name: 'admin_senha', label: 'Senha inicial', req: true, attrs: 'minlength="6"' },
        ...(info.tabelas.equipamentos ? [{ section: 'Rastreadores (os do menu Equipamentos do painel)' },
          { name: 'manter_estoque', label: 'Manter no Painel do Gestor os rastreadores em estoque (sem veículo) para vender/transferir depois. Os instalados vão sempre com o veículo.', type: 'checkbox', full: true }] : []),
      ],
      onSave: d => {
        if (d.admin_senha.length < 6) throw new Error('A senha deve ter pelo menos 6 caracteres.');
        return d;
      },
    });
    if (!dados) return;
    if (!await confirmDialog(`Mover todos os dados da sua conta para "${dados.nome}"?${equipLivres} Depois disso eles só aparecem entrando com o login da empresa.`, { okText: 'Mover dados' })) return;
    const senha = await pedirSenha('mover os dados da sua conta');
    if (!senha) return;
    try {
      const r = await gApi('/conta-dono/mover', { method: 'POST', body: { ...dados, senha_confirmacao: senha } });
      toast(`Dados movidos para ${r.conta.nome}. Entre com ${dados.admin_email} para acessar.`);
      depois();
    } catch (e) { toast(e.message, true); }
  };
}

Pages.gEmpresas = async el => {
  el.innerHTML = `<div data-dono></div><div class="stats" data-kpis></div>
    ${portlet({ title: 'Empresas clientes', icon: 'fa-building', body: `
      ${gToolbar(`<button class="btn btn-primary" data-nova><i class="fa fa-plus"></i> Nova empresa</button>
        <div class="search-box"><i class="fa fa-search"></i><input class="input input-sm" data-q placeholder="Nome, responsável, CNPJ, e-mail"></div>
        <select class="input input-sm" data-sit><option value="">Situação: todas</option>${['Ativa', 'Em teste', 'Teste encerrado', 'Vence em breve', 'Vencida', 'Bloqueada'].map(s => `<option>${s}</option>`).join('')}</select>
        <select class="input input-sm" data-orig><option value="">Origem: todas</option><option value="site">Cadastro pelo site</option><option value="painel">Cadastrada por mim</option></select>
        <span class="grow"></span><button class="btn btn-outline btn-sm" data-csv><i class="fa fa-file-csv"></i> Exportar</button>`)}
      <p class="text-muted" style="margin:0 0 8px">Clique em uma empresa para editar dados, plano, vencimento e limites.</p>
      <div data-tabela></div>` })}`;
  let todas = [], planos = [];
  const recarregar = () => carregar();
  const tabela = gTable($('[data-tabela]', el), {
    cols: [
      { t: 'Empresa', k: 'nome', render: c => `<b>${esc(c.nome)}</b>${c.origem === 'site' ? ' ' + lbl('Site', 'info') : ''}<br><small class="text-muted">${esc([c.responsavel, c.telefone, c.email].filter(Boolean).join(' · '))}</small>`,
        csv: c => [c.nome, c.responsavel, c.telefone, c.email].filter(Boolean).join(' / ') },
      { t: 'Plano', k: 'plano_nome' },
      { t: 'Cliente desde', k: 'created_at', render: c => fmt.date(c.created_at) },
      { t: 'Mensalidade', k: 'mensalidade', cls: 'num', total: true, csv: c => String(c.mensalidade ?? '').replace('.', ','),
        render: c => c.mensalidade == null ? '' : fmt.money(c.mensalidade) + (c.valor_veiculo != null
          ? `<br><small class="text-muted">${Math.max(c.qtd_veiculos, c.minimo_veiculos || 0, 1)} veíc. × ${fmt.money(c.valor_veiculo)}${c.minimo_veiculos && c.qtd_veiculos < c.minimo_veiculos ? ' (mínimo)' : ''}</small>` : '') },
      { t: 'Vencimento', k: 'vencimento', render: c => fmt.date(c.vencimento) },
      { t: 'Situação', k: 'ativo', render: situacaoConta },
      { t: 'Usuários', k: 'qtd_usuarios', cls: 'num', render: c => comLimite(c.qtd_usuarios, c.limite_usuarios) },
      { t: 'Veículos', k: 'qtd_veiculos', cls: 'num', render: c => comLimite(c.qtd_veiculos, c.limite_veiculos) },
      { t: 'Contratos ativos', k: 'contratos_ativos', cls: 'num' },
      { t: 'Último acesso', k: 'ultimo_acesso', render: c => c.ultimo_acesso ? fmt.datetime(c.ultimo_acesso) : '<span class="text-muted">nunca</span>' },
      { t: 'Termo', k: 'termos_pendentes', render: c => c.termos_pendentes ? lbl(`${c.termos_pendentes} pendente(s)`, 'warning') : lbl('OK', 'success') },
    ],
    actions: [
      { label: 'Usuários', icon: 'fa-users', run: c => usuariosConta(c) },
      { label: 'Renovar', icon: 'fa-rotate', cls: 'btn-green', run: async c => {
        const r = await gForm({ title: 'Renovar assinatura — ' + c.nome, size: 'sm', saveText: 'Renovar',
          before: `<p class="text-muted" style="margin-top:0">Vencimento atual: <b>${fmt.date(c.vencimento) || 'sem vencimento'}</b>. A renovação conta a partir da data maior entre hoje e o vencimento atual, libera o acesso e encerra o teste.</p>`,
          fields: [{ name: 'meses', label: 'Meses', type: 'select', empty: false, full: true, options: [['1', '1 mês'], ['3', '3 meses'], ['6', '6 meses'], ['12', '12 meses']] }],
          onSave: d => gApi(`/contas/${c.id}/renovar`, { method: 'POST', body: d }) });
        if (r) { toast(`Renovada até ${fmt.date(r.vencimento)}.`); recarregar(); }
      } },
      { label: 'Bloquear', icon: 'fa-ban', cls: 'btn-red', show: c => c.ativo, run: async c => {
        if (!await confirmDialog(`Bloquear o acesso de ${c.nome}? Todos os usuários da empresa perdem o acesso imediatamente. Os dados são mantidos.`, { okText: 'Bloquear', danger: true })) return;
        await gApi('/contas/' + c.id, { method: 'PUT', body: { ativo: false } }); toast('Empresa bloqueada.'); recarregar();
      } },
      { label: 'Liberar', icon: 'fa-unlock', show: c => !c.ativo, run: async c => { await gApi('/contas/' + c.id, { method: 'PUT', body: { ativo: true } }); toast('Acesso liberado.'); recarregar(); } },
      { label: 'Excluir', icon: 'fa-trash', cls: 'btn-red', run: async c => {
        const r = await gForm({ title: 'Excluir empresa e TODOS os dados', size: 'sm', saveText: 'Excluir definitivamente',
          before: `<div class="alert alert-danger"><i class="fa fa-triangle-exclamation"></i><div>Esta ação apaga <b>todos</b> os dados de <b>${esc(c.nome)}</b> (veículos, clientes, equipamentos, financeiro, usuários e cobranças) e não pode ser desfeita. Recomenda-se bloquear em vez de excluir.</div></div>`,
          fields: [{ name: 'confirmacao', label: `Digite o nome da empresa: ${c.nome}`, req: true, full: true }],
          onSave: async d => {
            if (d.confirmacao !== c.nome) throw new Error('O nome digitado não confere.');
            return gApi(`/contas/${c.id}?confirmacao=${encodeURIComponent(d.confirmacao)}`, { method: 'DELETE' });
          } });
        if (r) { toast('Empresa excluída.'); recarregar(); }
      } },
    ],
    onRow: c => formConta(c, planos, recarregar),
    empty: 'Nenhuma empresa cliente ainda.',
  });
  const filtrar = () => {
    const q = $('[data-q]', el).value.trim().toLowerCase(), sit = $('[data-sit]', el).value, orig = $('[data-orig]', el).value;
    tabela.update(todas.filter(c => (!q || `${c.nome} ${c.responsavel || ''} ${c.documento || ''} ${c.email || ''}`.toLowerCase().includes(q))
      && (!sit || textoPuro(situacaoConta(c)) === sit) && (!orig || (c.origem === 'site' ? 'site' : 'painel') === orig)));
  };
  async function carregar() {
    const [s, lista, pl] = await Promise.all([gApi('/resumo'), gApi('/contas'), gApi('/planos')]);
    planos = pl;
    $('[data-kpis]', el).innerHTML = gStat('green', 'fa-building-circle-check', s.ativas, `Empresas ativas (${s.total} no total)`)
      + gStat('blue', 'fa-sack-dollar', fmt.money(s.receita_mensal), 'Receita mensal recorrente')
      + gStat('cyan', 'fa-gift', s.em_teste, 'Em teste grátis')
      + gStat(s.vencendo ? 'yellow' : 'dark', 'fa-hourglass-half', s.vencendo, 'Vencem em 7 dias')
      + gStat(s.vencidas ? 'red' : 'dark', 'fa-calendar-xmark', s.vencidas, 'Vencidas')
      + gStat('dark', 'fa-ban', s.bloqueadas, 'Bloqueadas')
      + gStat('purple', 'fa-users', s.usuarios, 'Usuários ativos');
    todas = lista;
    filtrar();
    avisoDadosDono($('[data-dono]', el), recarregar);
  }
  $('[data-q]', el).addEventListener('input', filtrar);
  $('[data-sit]', el).onchange = filtrar;
  $('[data-orig]', el).onchange = filtrar;
  $('[data-nova]', el).onclick = () => formConta(null, planos, recarregar);
  $('[data-csv]', el).onclick = () => tabela.csv('empresas-clientes');
  await carregar();
};

/* ───────────── Planos ───────────── */

async function formPlano(plano, depois) {
  const r = await gForm({
    title: plano ? 'Editar plano: ' + plano.nome : 'Novo plano', saveText: 'Salvar',
    before: '<p class="text-muted" style="margin-top:0">Mudanças aqui valem para o site, o cadastro e a página de planos. A mensalidade é o preço por veículo × veículos cadastrados (respeitando o mínimo). Empresas que já existem mantêm o valor atual até pagarem de novo.</p>',
    values: plano ? { ...plano, recursos: plano.recursos || '' } : { ativo: 1, ordem: 1 },
    fields: [
      { name: 'nome', label: 'Nome do plano', req: true },
      { name: 'ordem', label: 'Ordem no site', type: 'number' },
      { name: 'descricao', label: 'Frase curta', full: true, ph: 'Ex.: Para quem está começando a operar rastreamento.' },
      { name: 'preco_mensal', label: 'Preço por veículo (mensal)', type: 'money', help: 'A mensalidade é este valor × veículos cadastrados da empresa.' },
      { name: 'minimo_veiculos', label: 'Mínimo de veículos cobrados', type: 'number', attrs: 'min="0"', help: 'Ex.: 30 → paga no mínimo 30 veículos. Vazio = sem mínimo.' },
      { name: 'sob_consulta', label: 'Preço sob consulta (sem pagamento pelo site)', type: 'checkbox' },
      { name: 'limite_veiculos', label: 'Limite de veículos', type: 'number', help: 'Vazio = ilimitado', attrs: 'min="0"' },
      { name: 'limite_usuarios', label: 'Limite de usuários', type: 'number', help: 'Vazio = ilimitado', attrs: 'min="0"' },
      { name: 'recursos', label: 'Itens do plano (um por linha)', type: 'textarea', rows: 5 },
      { name: 'destaque', label: 'Destacar como "Mais escolhido"', type: 'checkbox' },
      { name: 'ativo', label: 'Aparece no site', type: 'checkbox' },
    ],
    onSave: d => plano ? gApi('/planos/' + plano.id, { method: 'PUT', body: d }) : gApi('/planos', { method: 'POST', body: d }),
  });
  if (r) { toast('Plano salvo.'); depois(); }
}

Pages.gPlanos = async el => {
  el.innerHTML = portlet({ title: 'Planos', icon: 'fa-tags', body: `
    ${gToolbar('<button class="btn btn-primary" data-novo><i class="fa fa-plus"></i> Novo plano</button><a class="btn btn-outline btn-sm" href="/#planos" target="_blank" rel="noopener"><i class="fa fa-up-right-from-square"></i> Ver no site</a>')}
    <p class="text-muted" style="margin:0 0 8px">Os planos ativos aparecem no site e na página de planos. O cadastro começa o teste grátis no plano mais caro, sem limites; os limites do plano passam a valer quando a empresa paga ou é renovada.</p>
    <div data-tabela></div>` });
  const tabela = gTable($('[data-tabela]', el), {
    cols: [
      { t: 'Ordem', k: 'ordem', cls: 'num' },
      { t: 'Plano', k: 'nome', render: p => `<b>${esc(p.nome)}</b>${p.destaque ? ' ' + lbl('Destaque', 'warning') : ''}<br><small class="text-muted">${esc(p.descricao || '')}</small>` },
      { t: 'Preço por veículo', k: 'preco_mensal', cls: 'num', render: p => p.sob_consulta ? 'Sob consulta' : fmt.money(p.preco_mensal) },
      { t: 'Mínimo', k: 'minimo_veiculos', cls: 'num', render: p => p.minimo_veiculos ? `${p.minimo_veiculos} veíc. (${fmt.money(p.preco_mensal * p.minimo_veiculos)}/mês)` : '—' },
      { t: 'Veículos', k: 'limite_veiculos', cls: 'num', render: p => p.limite_veiculos ?? 'ilimitado' },
      { t: 'Usuários', k: 'limite_usuarios', cls: 'num', render: p => p.limite_usuarios ?? 'ilimitado' },
      { t: 'Empresas', k: 'empresas', cls: 'num' },
      { t: 'No site', k: 'ativo', render: p => p.ativo ? lbl('Ativo', 'success') : lbl('Oculto') },
    ],
    actions: [{ label: 'Excluir', icon: 'fa-trash', cls: 'btn-red', run: async p => {
      if (!await confirmDialog(`Excluir o plano ${p.nome}? As empresas que o usam mantêm preço e limites atuais. Para só tirar do site, desmarque "Aparece no site".`, { okText: 'Excluir', danger: true })) return;
      await gApi('/planos/' + p.id, { method: 'DELETE' }); toast('Plano excluído.'); carregar();
    } }],
    onRow: p => formPlano(p, carregar),
  });
  async function carregar() { tabela.update(await gApi('/planos')); }
  $('[data-novo]', el).onclick = () => formPlano(null, carregar);
  await carregar();
};

/* ───────────── Pagamentos (Asaas) ───────────── */

const STATUS_FATURA = {
  PENDING: ['Aguardando pagamento', 'warning'], RECEIVED: ['Pago', 'success'], CONFIRMED: ['Pago (confirmado)', 'success'],
  RECEIVED_IN_CASH: ['Pago', 'success'], OVERDUE: ['Vencida', 'danger'], REFUNDED: ['Estornada', 'danger'],
  DELETED: ['Cancelada', ''], ERRO: ['Bloqueada por segurança', 'danger'], VALOR_DIVERGENTE: ['Valor pago diferente', 'danger'],
};
const ACOES_AUDITORIA = {
  asaas_configuracao: 'Configuração do Asaas alterada', asaas_chave_removida: 'Chave do Asaas removida', asaas_webhook_configurado: 'Webhook configurado', asaas_recebedor_reiniciado: 'Recebedor reiniciado',
  asaas_senha_incorreta_alerta: '⚠ Senha errada ao alterar o recebimento', pix_recebedor_registrado: 'Recebedor do Pix registrado',
  pix_recebedor_divergente: '⚠ Pix com recebedor diferente (bloqueado)', pix_codigo_invalido: '⚠ Código Pix inválido (bloqueado)',
  pix_cobranca_divergente: '⚠ Cobrança com dados diferentes (bloqueada)', pix_guardado_invalido: '⚠ Pix guardado alterado (bloqueado)',
  pagamento_liberado: 'Pagamento confirmado e acesso liberado', pagamento_divergente: '⚠ Pagamento não confere com a cobrança',
  pagamento_valor_divergente: '⚠ Valor pago menor que o da cobrança', webhook_token_invalido: '⚠ Aviso de pagamento com token inválido',
  renovacao_manual: 'Renovação manual', administrador_criado: 'Administrador adicionado', administrador_removido: 'Administrador removido',
  conta_criada: 'Empresa criada pelo painel', conta_bloqueada: 'Empresa bloqueada', conta_liberada: 'Empresa liberada', conta_excluida: 'Empresa excluída',
  termos_atualizados: 'Termo de uso alterado', site_cores: 'Cores do site alteradas', site_imagem: 'Imagem do site enviada', site_imagem_padrao: 'Imagem do site restaurada',
};

const pedirSenha = acao => gForm({ title: 'Confirme a sua senha', size: 'sm', saveText: 'Confirmar',
  before: `<p class="text-muted" style="margin-top:0">Por segurança, ${esc(acao)} exige a sua senha.</p>`,
  fields: [{ name: 'senha', label: 'Sua senha', type: 'password', req: true, full: true }], onSave: d => d.senha });

Pages.gPagamentos = async el => {
  const [cfg0, faturas, auditoria] = await Promise.all([gApi('/asaas'), gApi('/faturas'), gApi('/auditoria')]);
  let cfg = cfg0;
  const mes = todayISO().slice(0, 7);
  const pagas = faturas.filter(f => f.liberado);
  const noMes = pagas.filter(f => String(f.pago_em || '').slice(0, 7) === mes);
  const soma = l => l.reduce((s, f) => s + Number(f.valor), 0);
  el.innerHTML = `<div class="stats">
      ${gStat('green', 'fa-money-bill-wave', fmt.money(soma(noMes)), `Recebido neste mês (${noMes.length})`)}
      ${gStat('yellow', 'fa-clock', faturas.filter(f => f.status === 'PENDING' && !f.liberado).length, 'Aguardando pagamento')}
      ${gStat('blue', 'fa-sack-dollar', fmt.money(soma(pagas)), `Total recebido (${pagas.length})`)}
    </div>
    <div data-config></div>
    ${portlet({ title: 'Cobranças geradas', icon: 'fa-receipt', tools: '<button class="btn btn-outline btn-sm" data-csv><i class="fa fa-file-csv"></i> Exportar</button>', body: '<div data-faturas></div>' })}
    ${portlet({ title: 'Registro de segurança', icon: 'fa-shield-halved', body: '<p class="text-muted" style="margin-top:0">Pagamentos liberados, ações do painel e tentativas suspeitas (marcadas com ⚠).</p><div data-auditoria></div>' })}`;

  function desenharConfig() {
    const box = $('[data-config]', el);
    const situacao = !cfg.chave_definida ? lbl('Não configurado') : cfg.ativo ? lbl('Ativo', 'success') : lbl('Desligado', 'warning');
    box.innerHTML = portlet({ title: 'Conta Asaas', icon: 'fa-pix', body: `
      <p>${situacao} ${cfg.ambiente === 'producao' ? lbl('Produção', 'info') : lbl('Sandbox (teste)')}</p>
      <p class="text-muted">Com o pagamento online ativo, a página de planos mostra o botão <b>Assinar com Pix</b>. O QR Code é gerado na sua conta Asaas
        (pode ser a mesma do Gestão Locadora) e, quando o Pix cai, o acesso da empresa é liberado sozinho por 1 mês no plano escolhido.</p>
      ${cfg.chave_ilegivel ? '<div class="alert alert-danger"><i class="fa fa-triangle-exclamation"></i><div>A chave salva não pôde ser lida (a variável ASAAS_SECRET ou a DATABASE_URL mudou?). Informe a chave de novo.</div></div>' : ''}
      ${cfg.segredo_forte ? '' : '<div class="alert alert-warn"><i class="fa fa-triangle-exclamation"></i><div>Para usar <b>Produção</b>, defina a variável <code>ASAAS_SECRET</code> com pelo menos 32 caracteres aleatórios e faça um novo deploy (na Vercel com banco conectado isso já é atendido).</div></div>'}
      <div class="alert alert-info"><i class="fa fa-lock"></i><div>Recebedor conferido em todo Pix: ${cfg.recebedor
        ? `<b>${esc(cfg.recebedor)}</b>. Um QR Code com outro nome é bloqueado antes de chegar ao cliente. <button type="button" class="btn btn-sm btn-outline" data-recebedor>Reiniciar</button>`
        : 'será registrado no primeiro Pix gerado neste ambiente. Confira no registro de segurança se é o nome da sua conta Asaas.'}</div></div>
      <form data-form><div class="form-grid">
        <div><label class="lb">Ambiente</label><select class="input" name="ambiente">
          <option value="sandbox" ${cfg.ambiente === 'sandbox' ? 'selected' : ''}>Sandbox (testes)</option>
          <option value="producao" ${cfg.ambiente === 'producao' ? 'selected' : ''}>Produção (dinheiro real)</option></select></div>
        <div><label class="lb">Chave de API ${cfg.chave_definida ? `(salva, termina em …${esc(cfg.chave_final)})` : ''}</label>
          <input class="input" name="chave" type="password" autocomplete="off" placeholder="${cfg.chave_definida ? 'Deixe vazio para manter a chave salva' : '$aact_...'}">
          <small class="text-muted">No Asaas: Integrações › Chaves de API. Fica guardada cifrada e nunca volta para o navegador.</small></div>
        <div class="full"><label class="check"><input type="checkbox" name="ativo" ${cfg.ativo ? 'checked' : ''}> Pagamento online ativo (mostra "Assinar com Pix" para os clientes)</label></div>
      </div>
      <div class="toolbar" style="margin-top:14px">
        <button class="btn btn-primary"><i class="fa fa-check"></i> Salvar</button>
        <button type="button" class="btn btn-outline" data-testar ${cfg.chave_definida ? '' : 'disabled'}><i class="fa fa-plug"></i> Testar conexão</button>
        ${cfg.chave_definida ? '<button type="button" class="btn btn-red" data-remover><i class="fa fa-trash"></i> Remover chave</button>' : ''}
        <span data-msg class="text-muted"></span>
      </div></form>
      <div class="form-section" style="margin-top:18px">Aviso de pagamento (webhook)</div>
      <p class="text-muted">O Asaas avisa o MG-TRACK quando o Pix é pago. É um webhook <b>separado</b> do Gestão Locadora. Clique em <b>Configurar webhook automaticamente</b>
        (com o site já publicado) ou cadastre no Asaas em Integrações › Webhooks com os dados abaixo.</p>
      <div class="form-grid">
        <div class="full"><label class="lb">URL do webhook</label><input class="input" readonly value="${esc(cfg.webhook_url)}" data-sel></div>
        <div><label class="lb">Token de autenticação</label><input class="input" readonly value="${esc(cfg.webhook_token || 'Salve a configuração para gerar')}" data-sel></div>
        <div><label class="lb">Situação</label><input class="input" readonly value="${cfg.webhook_id ? 'Configurado' : 'Não configurado'}"></div>
        <div class="full"><label class="lb">E-mail para avisos do webhook <span class="req">*</span></label>
          <input class="input" type="email" data-wh-email value="${esc(cfg.webhook_email || '')}" placeholder="seu@email.com">
          <small class="text-muted">Exigido pelo Asaas: é para onde ele avisa se o webhook parar de funcionar.</small></div>
        <div class="full"><small class="text-muted">Eventos: ${esc(cfg.eventos.join(', '))} · API v3 · envio sequencial</small></div>
      </div>
      <p><button class="btn btn-primary" data-webhook ${cfg.chave_definida ? '' : 'disabled'}><i class="fa fa-bolt"></i> Configurar webhook automaticamente</button></p>` });
    $$('[data-sel]', box).forEach(i => i.addEventListener('focus', () => i.select()));
    const form = $('[data-form]', box), msg = $('[data-msg]', box);
    form.onsubmit = async e => {
      e.preventDefault(); msg.textContent = '';
      if (form.ambiente.value === 'producao' && cfg.ambiente !== 'producao'
        && !await confirmDialog('Mudar para Produção? A partir daí os clientes pagam com dinheiro real, na sua conta Asaas. A chave e o webhook do sandbox deixam de valer.', { okText: 'Mudar para produção' })) return;
      const senha = await pedirSenha('alterar a conta de recebimento');
      if (!senha) return;
      try {
        cfg = await gApi('/asaas', { method: 'PUT', body: { ambiente: form.ambiente.value, chave: form.chave.value.trim(), ativo: form.ativo.checked, senha_confirmacao: senha } });
        toast('Configuração do Asaas salva.'); desenharConfig();
      } catch (err) { toast(err.message, true); }
    };
    $('[data-testar]', box).onclick = async () => {
      msg.textContent = 'Testando...';
      try {
        const r = await gApi('/asaas/testar', { method: 'POST' });
        msg.textContent = `Conexão OK (${r.ambiente === 'producao' ? 'produção' : 'sandbox'}).` + (r.chaves_pix === 0
          ? ' Atenção: a conta não tem chave Pix ativa. Cadastre uma no Asaas (Pix › Minhas chaves).' : r.chaves_pix ? ` ${r.chaves_pix} chave(s) Pix ativa(s).` : '');
      } catch (e) { msg.textContent = ''; toast(e.message, true); }
    };
    const rem = $('[data-remover]', box);
    if (rem) rem.onclick = async () => {
      if (!await confirmDialog('Remover a chave do Asaas? O pagamento online será desligado.', { okText: 'Remover', danger: true })) return;
      const senha = await pedirSenha('remover a chave');
      if (!senha) return;
      try { cfg = await gApi('/asaas/chave', { method: 'DELETE', body: { senha_confirmacao: senha } }); toast('Chave removida.'); desenharConfig(); }
      catch (e) { toast(e.message, true); }
    };
    $('[data-webhook]', box).onclick = async () => {
      const email = $('[data-wh-email]', box).value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { $('[data-wh-email]', box).focus(); return toast('Informe o e-mail para os avisos do webhook.', true); }
      const senha = await pedirSenha('configurar o webhook');
      if (!senha) return;
      try { cfg = await gApi('/asaas/webhook', { method: 'POST', body: { senha_confirmacao: senha, email } }); toast('Webhook configurado no Asaas.'); desenharConfig(); }
      catch (e) { toast(e.message, true); }
    };
    const rec = $('[data-recebedor]', box);
    if (rec) rec.onclick = async () => {
      if (!await confirmDialog('Reiniciar o recebedor? Use só se o nome da sua conta Asaas mudou. O próximo Pix gerado registra o nome de novo.', { okText: 'Reiniciar', danger: true })) return;
      const senha = await pedirSenha('reiniciar o recebedor');
      if (!senha) return;
      try { cfg = await gApi('/asaas/recebedor', { method: 'DELETE', body: { senha_confirmacao: senha } }); toast('Recebedor reiniciado.'); desenharConfig(); }
      catch (e) { toast(e.message, true); }
    };
  }
  desenharConfig();

  const tabela = gTable($('[data-faturas]', el), {
    rows: faturas, empty: 'Nenhuma cobrança gerada ainda.',
    cols: [
      { t: 'Nº', k: 'id', cls: 'num' },
      { t: 'Gerada em', k: 'created_at', render: f => fmt.datetime(f.created_at) },
      { t: 'Empresa', k: 'conta_nome' }, { t: 'Plano', k: 'plano_nome' },
      { t: 'Valor', k: 'valor', cls: 'num', total: true, render: f => fmt.money(f.valor) },
      { t: 'Situação', k: 'status', render: f => { const [t, c] = f.liberado ? ['Pago', 'success'] : STATUS_FATURA[f.status] || [f.status, '']; return lbl(t, c) + (f.ambiente === 'sandbox' ? ' ' + lbl('sandbox') : ''); } },
      { t: 'Pago em', k: 'pago_em', render: f => fmt.datetime(f.pago_em) },
      { t: 'Liberado até', k: 'liberado_ate', render: f => fmt.date(f.liberado_ate) },
      { t: 'Asaas', k: 'asaas_id', render: f => `<span class="mono text-muted">${esc(f.asaas_id || '')}</span>` },
    ],
  });
  $('[data-csv]', el).onclick = () => tabela.csv('pagamentos');
  gTable($('[data-auditoria]', el), {
    rows: auditoria, empty: 'Nenhum registro ainda.',
    cols: [
      { t: 'Data e hora', k: 'criado_em', render: a => fmt.datetime(a.criado_em) },
      { t: 'O que aconteceu', k: 'acao', render: a => { const t = ACOES_AUDITORIA[a.acao] || a.acao; return t.startsWith('⚠') ? `<b style="color:var(--red)">${esc(t)}</b>` : esc(t); } },
      { t: 'Quem', k: 'usuario_nome', render: a => esc(a.usuario_nome || 'Sistema') },
      { t: 'Empresa', k: 'conta_nome' },
      { t: 'Detalhes', k: 'detalhes', render: a => `<small class="text-muted">${esc((a.detalhes || '').slice(0, 160))}</small>` },
      { t: 'IP', k: 'ip' },
    ],
  });
};

/* ───────────── Termo de uso e aceites ───────────── */

Pages.gTermo = async el => {
  const t = await gApi('/termos');
  el.innerHTML = `
    <div class="alert alert-info"><i class="fa fa-circle-info"></i><div>Versão vigente: <b>${t.versao}</b> · atualizado em ${fmt.date(t.atualizado_em)}.
      Todo usuário de empresa cliente precisa aceitar a versão vigente para usar o sistema. O aceite fica registrado com data, hora, IP e navegador.</div></div>
    ${/\[[A-ZÇÃÕÉ /-]+\]/.test(t.texto) ? '<div class="alert alert-warn"><i class="fa fa-triangle-exclamation"></i><div>O texto ainda tem campos entre colchetes, como [NOME DO FORNECEDOR] e [CPF/CNPJ]. Preencha-os com os seus dados antes de vender. Recomenda-se revisão por um advogado.</div></div>' : ''}
    ${portlet({ title: 'Termo de uso', icon: 'fa-file-contract', body: `
      <textarea class="input" data-texto rows="26" style="font-size:13px;line-height:1.55">${esc(t.texto)}</textarea>
      <div class="toolbar" style="margin-top:12px">
        <button class="btn btn-outline" data-corrigir><i class="fa fa-floppy-disk"></i> Salvar correção (mesma versão)</button>
        <button class="btn btn-primary" data-publicar><i class="fa fa-paper-plane"></i> Publicar nova versão (todos aceitam de novo)</button>
        <a class="btn btn-outline" href="/termos.html" target="_blank" rel="noopener">Ver página pública</a>
      </div>` })}`;
  const salvar = async nova => {
    if (nova && !await confirmDialog('Publicar uma nova versão? Todos os usuários de todas as empresas clientes terão que ler e aceitar o termo de novo no próximo acesso.', { okText: 'Publicar nova versão' })) return;
    try {
      const r = await gApi('/termos', { method: 'PUT', body: { texto: $('[data-texto]', el).value, nova_versao: nova } });
      toast(nova ? `Versão ${r.versao} publicada.` : 'Termo salvo.'); route();
    } catch (e) { toast(e.message, true); }
  };
  $('[data-corrigir]', el).onclick = () => salvar(false);
  $('[data-publicar]', el).onclick = () => salvar(true);
};

Pages.gAceites = async el => {
  const contas = await gApi('/contas');
  el.innerHTML = portlet({ title: 'Aceites do termo de uso', icon: 'fa-file-signature', body: `
    ${gToolbar(`<select class="input input-sm" data-conta><option value="">Empresa: todas</option>${contas.map(c => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select>
      <span class="grow"></span><button class="btn btn-outline btn-sm" data-csv><i class="fa fa-file-csv"></i> Exportar</button>`)}<div data-tabela></div>` });
  const tabela = gTable($('[data-tabela]', el), {
    empty: 'Nenhum aceite registrado.',
    cols: [
      { t: 'Data e hora', k: 'aceito_em', render: a => fmt.datetime(a.aceito_em) },
      { t: 'Empresa', k: 'conta_nome' }, { t: 'Usuário', k: 'nome' }, { t: 'E-mail', k: 'email' },
      { t: 'Versão', k: 'versao', render: a => 'v' + a.versao }, { t: 'IP', k: 'ip' },
      { t: 'Navegador', k: 'navegador', render: a => `<small class="text-muted" title="${esc(a.navegador)}">${esc((a.navegador || '').slice(0, 60))}</small>`, csv: a => a.navegador || '' },
    ],
  });
  const carregar = async () => tabela.update(await gApi('/aceites' + qs({ conta_id: $('[data-conta]', el).value })));
  $('[data-conta]', el).onchange = carregar;
  $('[data-csv]', el).onclick = () => tabela.csv('aceites-termo');
  await carregar();
};

/* ───────────── Site: textos, cores e imagens ───────────── */

const AJUDA_TEXTOS = { linhas: 'Um item por linha.', cards: 'Um cartão por linha, no formato: ícone | título | texto', faq: 'Uma pergunta por linha, no formato: pergunta | resposta' };

Pages.gSiteTextos = async el => {
  const { campos, valores, personalizados } = await gApi('/site-textos');
  const linhas = c => c.tipo === 'area' ? 2 : c.tipo === 'texto' ? 1 : Math.min(12, Math.max(4, c.padrao.split('\n').length + 1));
  el.innerHTML = `<div class="alert alert-info"><i class="fa fa-circle-info"></i><div>Altere os textos da página inicial do site. Preços e itens de cada plano ficam em <a href="#/gestor/planos/">Planos</a>.
      Deixe um campo vazio para voltar ao texto padrão. <code>{dias}</code> vira o número de dias de teste.</div></div>
    ${portlet({ title: 'Textos do site', icon: 'fa-pen-to-square', tools: '<a class="btn btn-outline btn-sm" href="/" target="_blank" rel="noopener"><i class="fa fa-up-right-from-square"></i> Ver site</a>', body: `
      <form data-form>${campos.map(c => c.secao ? `<div class="form-section" style="margin-top:18px">${esc(c.secao)}</div>` : `
        <div style="margin-top:10px"><label class="lb">${esc(c.rotulo)}${personalizados.includes(c.chave) ? ' <span class="label info">personalizado</span>' : ''}</label>
          ${c.tipo === 'texto' ? `<input class="input" name="${c.chave}" value="${esc(valores[c.chave])}">` : `<textarea class="input" name="${c.chave}" rows="${linhas(c)}">${esc(valores[c.chave])}</textarea>`}
          ${AJUDA_TEXTOS[c.tipo] ? `<small class="text-muted">${AJUDA_TEXTOS[c.tipo]}</small>` : ''}</div>`).join('')}
        <div class="toolbar" style="margin-top:16px"><button class="btn btn-primary"><i class="fa fa-check"></i> Salvar textos</button>
          <button type="button" class="btn btn-outline" data-padrao>Restaurar todos os textos padrão</button></div></form>` })}`;
  const form = $('[data-form]', el);
  form.onsubmit = async e => {
    e.preventDefault();
    const d = Object.fromEntries(campos.filter(c => c.chave).map(c => [c.chave, form.elements[c.chave].value]));
    try { const r = await gApi('/site-textos', { method: 'PUT', body: d }); toast(`Textos salvos (${r.personalizados.length} personalizado(s)).`); route(); }
    catch (err) { toast(err.message, true); }
  };
  $('[data-padrao]', el).onclick = async () => {
    if (!await confirmDialog('Voltar todos os textos do site para o padrão?', { okText: 'Restaurar', danger: true })) return;
    try { await gApi('/site-textos', { method: 'PUT', body: {} }); toast('Textos padrão restaurados.'); route(); } catch (err) { toast(err.message, true); }
  };
};

Pages.gSiteVisual = async el => {
  const { cores, imagens, atuais } = await gApi('/site-visual');
  el.innerHTML = `<div class="alert alert-info"><i class="fa fa-circle-info"></i><div>Personalize as cores e as imagens do site público (página inicial, cadastro e planos). Os textos ficam em <a href="#/gestor/site-textos/">Textos do site</a>.</div></div>
    ${portlet({ title: 'Cores', icon: 'fa-palette', tools: '<a class="btn btn-outline btn-sm" href="/" target="_blank" rel="noopener"><i class="fa fa-up-right-from-square"></i> Ver site</a>', body: `
      <form data-cores><div class="form-grid">${cores.map(c => `<div><label class="lb">${esc(c.rotulo)}</label>
        <div style="display:flex;gap:8px;align-items:center"><input type="color" name="${c.chave}" value="${esc(c.valor)}" style="width:56px;height:34px;padding:2px" class="input">
        <input class="input" data-hex="${c.chave}" value="${esc(c.valor)}" maxlength="7" style="max-width:110px"><small class="text-muted">padrão ${esc(c.padrao)}</small></div></div>`).join('')}</div>
      <div class="toolbar" style="margin-top:14px"><button class="btn btn-primary"><i class="fa fa-check"></i> Salvar cores</button><button type="button" class="btn btn-outline" data-cores-padrao>Voltar às cores padrão</button></div></form>` })}
    ${imagens.map(i => portlet({ title: i.rotulo, icon: 'fa-image', body: `<div data-img="${i.chave}">
      <p class="text-muted" style="margin-top:0">${esc(i.ajuda)} Máximo de 3 MB.</p>
      <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
        <div style="background:#18212b;border-radius:6px;padding:12px;min-width:160px;min-height:60px;display:flex;align-items:center;justify-content:center">
          ${atuais[i.chave] ? `<img src="${esc(atuais[i.chave])}" alt="" style="max-height:${i.chave === 'logo' ? 60 : 160}px;max-width:320px">` : '<small style="color:#a3a3a3">Usando a imagem padrão</small>'}</div>
        <label class="btn btn-primary" style="cursor:pointer;margin:0"><i class="fa fa-upload"></i> Enviar imagem<input type="file" accept="image/png,image/jpeg,image/webp" hidden></label>
        ${atuais[i.chave] ? '<button type="button" class="btn btn-outline" data-img-padrao>Voltar à padrão</button>' : ''}
      </div></div>` })).join('')}`;
  const form = $('[data-cores]', el);
  $$('input[type=color]', form).forEach(cor => {
    const hex = $(`[data-hex="${cor.name}"]`, form);
    cor.addEventListener('input', () => { hex.value = cor.value; });
    hex.addEventListener('input', () => { if (/^#[0-9a-f]{6}$/i.test(hex.value)) cor.value = hex.value; });
  });
  form.onsubmit = async e => {
    e.preventDefault();
    try { await gApi('/site-cores', { method: 'PUT', body: Object.fromEntries(cores.map(c => [c.chave, $(`[data-hex="${c.chave}"]`, form).value.trim()])) }); toast('Cores salvas. O site pode levar até 1 minuto para atualizar.'); }
    catch (err) { toast(err.message, true); }
  };
  $('[data-cores-padrao]', el).onclick = async () => {
    if (!await confirmDialog('Voltar todas as cores do site para o padrão?', { okText: 'Restaurar' })) return;
    try { await gApi('/site-cores', { method: 'PUT', body: {} }); toast('Cores padrão restauradas.'); route(); } catch (err) { toast(err.message, true); }
  };
  $$('[data-img]', el).forEach(box => {
    const chave = box.dataset.img;
    $('input[type=file]', box).onchange = async e => {
      const arq = e.target.files[0];
      if (!arq) return;
      if (arq.size > 3 * 1024 * 1024) return toast('A imagem passa de 3 MB.', true);
      try {
        const r = await fetch('/api/gestor/site-imagens/' + chave, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' }, body: arq });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `Falha ao enviar (${r.status}).`);
        toast('Imagem atualizada.'); route();
      } catch (err) { toast(err.message, true); }
    };
    const padrao = $('[data-img-padrao]', box);
    if (padrao) padrao.onclick = async () => {
      if (!await confirmDialog('Voltar para a imagem padrão?', { okText: 'Voltar' })) return;
      try { await gApi('/site-imagens/' + chave, { method: 'DELETE' }); toast('Imagem padrão restaurada.'); route(); } catch (err) { toast(err.message, true); }
    };
  });
};

/* ───────────── Administradores do painel ───────────── */

async function formAdministrador(adm, depois) {
  const r = await gForm({
    title: adm ? 'Editar administrador: ' + adm.nome : 'Novo administrador do painel', saveText: adm ? 'Salvar' : 'Adicionar',
    before: adm ? '' : '<div class="alert alert-info"><i class="fa fa-circle-info"></i><div>Esta pessoa terá o mesmo acesso que você ao painel do gestor. Se o login já for de um usuário da sua conta (MG-TRACK), ele apenas ganha acesso ao painel.</div></div>',
    values: adm || {},
    fields: [
      { name: 'nome', label: 'Nome', req: !adm, full: true },
      { name: 'login', label: 'Login', req: true }, { name: 'email', label: 'E-mail', type: 'email' },
      { name: 'senha', label: adm ? 'Nova senha (deixe vazio para manter)' : 'Senha inicial', full: true, attrs: 'minlength="8" autocomplete="new-password"', help: 'Mínimo 8 caracteres. Para um usuário que já existe, deixe vazio para manter a senha dele.' },
    ],
    onSave: d => { if (!d.senha) delete d.senha; return adm ? gApi('/administradores/' + adm.id, { method: 'PUT', body: d }) : gApi('/administradores', { method: 'POST', body: d }); },
  });
  if (r) { toast(adm ? 'Administrador atualizado.' : 'Administrador adicionado. Envie o login e a senha para a pessoa.'); depois(); }
}

Pages.gAdministradores = async el => {
  el.innerHTML = portlet({ title: 'Administradores do painel', icon: 'fa-user-shield', body: `
    ${gToolbar('<button class="btn btn-primary" data-novo><i class="fa fa-plus"></i> Novo administrador</button>')}
    <p class="text-muted" style="margin:0 0 8px">Pessoas com acesso ao painel do gestor. Clique em um nome para editar ou trocar a senha.</p><div data-tabela></div>` });
  const tabela = gTable($('[data-tabela]', el), {
    cols: [
      { t: 'Nome', k: 'nome', render: a => `<b>${esc(a.nome)}</b>${a.voce ? ' ' + lbl('Você', 'info') : ''}` },
      { t: 'Login', k: 'login' }, { t: 'E-mail', k: 'email' },
      { t: 'Situação', k: 'ativo', render: a => a.ativo ? lbl('Ativo', 'success') : lbl('Inativo') },
      { t: 'Criado em', k: 'created_at', render: a => fmt.date(a.created_at) },
      { t: 'Último acesso', k: 'ultimo_acesso', render: a => a.ultimo_acesso ? fmt.datetime(a.ultimo_acesso) : '<span class="text-muted">nunca</span>' },
    ],
    actions: [
      { label: 'Desativar', show: a => a.ativo && !a.voce, run: async a => {
        if (!await confirmDialog(`Desativar o login de ${a.nome}? Ele não consegue mais entrar no sistema.`, { okText: 'Desativar', danger: true })) return;
        await gApi('/administradores/' + a.id, { method: 'PUT', body: { ativo: false } }); toast('Acesso desativado.'); carregar();
      } },
      { label: 'Ativar', show: a => !a.ativo, run: async a => { await gApi('/administradores/' + a.id, { method: 'PUT', body: { ativo: true } }); toast('Acesso ativado.'); carregar(); } },
      { label: 'Remover do painel', icon: 'fa-user-minus', cls: 'btn-red', show: a => !a.voce, run: async a => {
        if (!await confirmDialog(`Remover o acesso de ${a.nome} ao painel do gestor? O usuário continua existindo na sua conta.`, { okText: 'Remover', danger: true })) return;
        await gApi('/administradores/' + a.id, { method: 'DELETE' }); toast('Acesso ao painel removido.'); carregar();
      } },
    ],
    onRow: a => formAdministrador(a, carregar),
  });
  async function carregar() { tabela.update(await gApi('/administradores')); }
  $('[data-novo]', el).onclick = () => formAdministrador(null, carregar);
  await carregar();
};

/* ───────────── Configurações ───────────── */

Pages.gConfig = async el => {
  const [cfg, fin] = await Promise.all([gApi('/config'), gApi('/financeiro/config')]);
  el.innerHTML = portlet({ title: 'Configurações da plataforma', icon: 'fa-sliders', body: `<form data-form style="max-width:760px"><div class="form-grid">
    <div class="full form-section">Contato</div>
    <div><label class="lb">Contato de suporte</label><input class="input" name="suporte_contato" value="${esc(cfg.suporte_contato)}" placeholder="E-mail ou telefone"><small class="text-muted">Aparece na página do termo e na página de planos.</small></div>
    <div><label class="lb">WhatsApp de vendas e suporte (com DDI e DDD)</label><input class="input" name="whatsapp" value="${esc(cfg.whatsapp)}" placeholder="5511999999999"><small class="text-muted">Aparece no site e na página de planos. Só números.</small></div>
    <div class="full form-section">Cadastro pelo site</div>
    <div class="full"><label class="check"><input type="checkbox" name="cadastro_aberto" ${cfg.cadastro_aberto ? 'checked' : ''}> Permitir que novas empresas se cadastrem sozinhas pelo site</label></div>
    <div><label class="lb">Dias de teste grátis</label><input class="input" type="number" min="1" max="90" name="dias_teste" value="${cfg.dias_teste}">
      <small class="text-muted">O cliente vê os dias restantes no topo do sistema. Depois disso o acesso é travado e ele vai para a página de planos até pagar ou você renovar.</small></div>
    <div class="full form-section">Integração com o LeandroLoc</div>
    <div><label class="lb">Endereço do LeandroLoc</label><input class="input" name="leandroloc_url" value="${esc(cfg.leandroloc_url)}" placeholder="https://...">
      <small class="text-muted">Usado no interruptor do Dashboard de Gestão das empresas. Cada empresa cola a própria chave.</small></div>
    <div class="full form-section">Financeiro da gestão</div>
    <div><label class="lb">Multa por atraso (%)</label><input class="input" name="multa_atraso_pct" value="${esc(String(fin.multa_atraso_pct).replace('.', ','))}">
      <small class="text-muted">Sugerida ao dar baixa numa conta a receber vencida.</small></div>
    <div><label class="lb">Juros ao dia (%)</label><input class="input" name="juros_dia_pct" value="${esc(String(fin.juros_dia_pct).replace('.', ','))}">
      <small class="text-muted">0,033% ao dia ≈ 1% ao mês.</small></div>
    <div><label class="lb">Nome no recibo</label><input class="input" name="empresa_nome" value="${esc(fin.empresa_nome)}"></div>
    <div><label class="lb">CPF/CNPJ no recibo</label><input class="input" name="empresa_documento" value="${esc(fin.empresa_documento)}"></div>
    <div><label class="lb">Telefone no recibo</label><input class="input" name="empresa_telefone" value="${esc(fin.empresa_telefone)}"></div>
    <div><label class="lb">Cidade no recibo</label><input class="input" name="empresa_cidade" value="${esc(fin.empresa_cidade)}"></div>
    </div><p style="margin-top:18px"><button class="btn btn-primary"><i class="fa fa-check"></i> Salvar</button></p></form>` });
  $('[data-form]', el).onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    try {
      await gApi('/config', { method: 'PUT', body: { suporte_contato: f.suporte_contato.value, whatsapp: f.whatsapp.value, cadastro_aberto: f.cadastro_aberto.checked, dias_teste: f.dias_teste.value, leandroloc_url: f.leandroloc_url.value } });
      await gApi('/financeiro/config', { method: 'PUT', body: Object.fromEntries(['multa_atraso_pct', 'juros_dia_pct', 'empresa_nome', 'empresa_documento', 'empresa_telefone', 'empresa_cidade'].map(k => [k, f[k].value])) });
      toast('Configurações salvas.');
    } catch (err) { toast(err.message, true); }
  };
};

/* ───────────── Equipamentos: transferir para uma empresa cliente ───────────── */

Pages.gTransferirEquip = async el => {
  const contas = await gApi('/contas');
  el.innerHTML = `
    <div data-saldo></div>
    ${portlet({ title: 'Transferir para uma empresa', icon: 'fa-right-left', body: `
      <p class="text-muted">Passe rastreadores do seu estoque para a conta de uma empresa cliente (ex.: quando você vende o equipamento para ela).
        Só aparecem unidades com status <b>Em estoque</b> e sem veículo vinculado. Depois da transferência, a unidade sai do seu estoque e aparece em
        <b>Equipamentos</b> na conta da empresa (no estoque geral).</p>
      <div class="form-grid">
        <div><label class="lb">Empresa de destino <span class="req">*</span></label><select class="input" data-destino>
          <option value="">Selecione...</option>${contas.map(c => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select></div>
        <div class="full"><label class="check"><input type="checkbox" data-chip checked> Levar o chip junto (o chip vinculado ao rastreador passa para a empresa também)</label></div>
        <div class="full"><label class="lb">Observação</label><input class="input" data-obs maxlength="500" placeholder="Ex.: venda nº 123, nota fiscal..."></div>
      </div>
      <div class="form-section" style="margin-top:16px">Unidades</div>
      ${gToolbar(`<select class="input input-sm" data-modelo></select>
        <input class="input input-sm" type="number" min="1" value="1" data-qtd style="width:80px" title="Quantidade">
        <button class="btn btn-outline btn-sm" data-marcar><i class="fa fa-check-double"></i> Selecionar quantidade</button>
        <button class="btn btn-outline btn-sm" data-limpar><i class="fa fa-eraser"></i> Limpar seleção</button>
        <span class="grow"></span>
        <div class="search-box"><i class="fa fa-magnifying-glass"></i><input class="input input-sm" data-busca placeholder="Buscar IMEI, modelo, série..."></div>`)}
      <div data-unidades></div>
      <div class="toolbar" style="margin-top:14px"><span class="grow" data-resumo></span>
        <button class="btn btn-primary" data-transferir disabled><i class="fa fa-right-left"></i> Transferir</button></div>` })}
    ${portlet({ title: 'Histórico de transferências para empresas', icon: 'fa-clock-rotate-left', body: `
      ${gToolbar(`<select class="input input-sm" data-hconta><option value="">Empresa: todas</option>${contas.map(c => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select>
        <span class="grow"></span><button class="btn btn-outline btn-sm" data-csv><i class="fa fa-file-csv"></i> Exportar</button>`)}<div data-hist></div>` })}`;

  let dados = { saldo: [], unidades: [] };
  const marcados = new Set();
  const nomeModelo = u => (u.modelo || '').trim() || 'Sem modelo';

  function desenharSaldo() {
    const disp = dados.saldo.reduce((s, x) => s + x.disponivel, 0), tot = dados.saldo.reduce((s, x) => s + x.total, 0);
    $('[data-saldo]', el).innerHTML = portlet({ title: 'Saldo em estoque', icon: 'fa-boxes-stacked', body: `
      <div class="stats" style="margin-bottom:14px">${gStat('blue', 'fa-box-open', disp, 'Disponíveis para transferir')}${gStat('purple', 'fa-microchip', tot, 'Total cadastrado na sua conta')}</div>
      <div data-tsaldo></div>` });
    gTable($('[data-tsaldo]', el), {
      empty: 'Nenhum equipamento cadastrado na sua conta.',
      cols: [{ t: 'Modelo', k: 'modelo' }, { t: 'Fabricante', k: 'fabricante' },
        { t: 'Em estoque (disponível)', k: 'disponivel', cls: 'num', render: x => `<b>${x.disponivel}</b>` },
        { t: 'Instalados', k: 'instalado', cls: 'num' }, { t: 'Total', k: 'total', cls: 'num' }],
      rows: dados.saldo,
    });
    const modelos = [...new Set(dados.unidades.map(nomeModelo))];
    $('[data-modelo]', el).innerHTML = modelos.length
      ? modelos.map(m => `<option value="${esc(m)}">${esc(m)} (${dados.unidades.filter(u => nomeModelo(u) === m).length} disp.)</option>`).join('')
      : '<option value="">Nenhuma unidade disponível</option>';
  }

  function desenharUnidades() {
    const q = $('[data-busca]', el).value.trim().toLowerCase();
    const lista = dados.unidades.filter(u => !q || [u.imei, u.modelo, u.fabricante, u.numero_serie, u.chip_iccid, u.estoque_nome].some(v => String(v || '').toLowerCase().includes(q)));
    const todos = lista.length && lista.every(u => marcados.has(u.id));
    $('[data-unidades]', el).innerHTML = `<div class="table-wrap" style="max-height:420px;overflow:auto"><table class="tbl"><thead><tr>
        <th style="width:34px"><input type="checkbox" data-todos ${todos ? 'checked' : ''} title="Marcar todos da lista"></th>
        <th>IMEI</th><th>Modelo</th><th>Fabricante</th><th>Nº de série</th><th>Chip</th><th>Estoque atual</th></tr></thead>
      <tbody>${lista.length ? lista.map(u => `<tr data-u="${u.id}" style="cursor:pointer">
        <td><input type="checkbox" ${marcados.has(u.id) ? 'checked' : ''}></td><td>${esc(u.imei)}</td><td>${esc(u.modelo || '')}</td><td>${esc(u.fabricante || '')}</td>
        <td>${esc(u.numero_serie || '')}</td><td>${esc(u.chip_numero || u.chip_iccid || '')}</td><td>${esc(u.estoque_nome || '')}</td></tr>`).join('')
        : `<tr><td colspan="7" class="empty"><i class="fa fa-inbox"></i> ${dados.unidades.length ? 'Nenhuma unidade encontrada na busca.' : 'Nenhum equipamento disponível no seu estoque.'}</td></tr>`}</tbody></table></div>`;
    $('[data-todos]', el)?.addEventListener('change', e => { lista.forEach(u => e.target.checked ? marcados.add(u.id) : marcados.delete(u.id)); desenharUnidades(); });
    resumo();
  }

  function resumo() {
    const n = marcados.size, destino = $('[data-destino]', el);
    const porModelo = {};
    for (const u of dados.unidades) if (marcados.has(u.id)) porModelo[nomeModelo(u)] = (porModelo[nomeModelo(u)] || 0) + 1;
    $('[data-resumo]', el).innerHTML = n
      ? `<b>${n}</b> unidade(s) selecionada(s): ${Object.entries(porModelo).map(([m, q]) => `${q}× ${esc(m)}`).join(', ')}`
      : '<span class="text-muted">Nenhuma unidade selecionada.</span>';
    const btn = $('[data-transferir]', el);
    btn.disabled = !n || !destino.value;
    btn.innerHTML = `<i class="fa fa-right-left"></i> Transferir ${n || ''} equipamento(s)`;
  }

  $('[data-unidades]', el).addEventListener('click', e => {
    if (e.target.closest('thead')) return;
    const tr = e.target.closest('tr[data-u]'); if (!tr) return;
    const id = +tr.dataset.u;
    marcados.has(id) ? marcados.delete(id) : marcados.add(id);
    desenharUnidades();
  });
  $('[data-busca]', el).oninput = desenharUnidades;
  $('[data-limpar]', el).onclick = () => { marcados.clear(); desenharUnidades(); };
  $('[data-marcar]', el).onclick = () => {
    const m = $('[data-modelo]', el).value, qtd = parseInt($('[data-qtd]', el).value, 10) || 0;
    if (!m || qtd < 1) return toast('Escolha o modelo e a quantidade.', true);
    const livres = dados.unidades.filter(u => nomeModelo(u) === m && !marcados.has(u.id));
    if (qtd > livres.length) toast(`Só há ${livres.length} unidade(s) de ${m} disponível(is) ainda não selecionada(s).`, true);
    livres.slice(0, qtd).forEach(u => marcados.add(u.id));
    desenharUnidades();
  };
  $('[data-destino]', el).onchange = resumo;
  $('[data-transferir]', el).onclick = async () => {
    const destino = $('[data-destino]', el), nome = destino.selectedOptions[0]?.textContent;
    const n = marcados.size;
    if (!n || !destino.value) return;
    if (!await confirmDialog(`Transferir ${n} equipamento(s) para "${nome}"? Eles saem do seu estoque e passam a ser da empresa.`, { okText: 'Transferir' })) return;
    const btn = $('[data-transferir]', el); btn.disabled = true;
    try {
      const r = await gApi('/equipamentos/transferir', { method: 'POST', body: {
        conta_id: destino.value, levar_chip: $('[data-chip]', el).checked,
        observacao: $('[data-obs]', el).value, ids: [...marcados] } });
      toast(`${r.movidos} equipamento(s) transferido(s) para ${r.empresa}${r.chips ? ` (com ${r.chips} chip(s))` : ''}.`);
      marcados.clear(); $('[data-obs]', el).value = '';
      await Promise.all([carregar(), carregarHist()]);
    } catch (err) { toast(err.message, true); await carregar(); }
  };

  const hist = gTable($('[data-hist]', el), {
    empty: 'Nenhuma transferência para empresas ainda.',
    cols: [
      { t: 'Data e hora', k: 'criado_em', render: t => fmt.datetime(t.criado_em) },
      { t: 'Empresa', k: 'conta_nome' }, { t: 'IMEI', k: 'imei' }, { t: 'Modelo', k: 'modelo' },
      { t: 'Chip', k: 'chip_iccid' }, { t: 'Feita por', k: 'usuario_nome' }, { t: 'Observação', k: 'observacao' },
    ],
  });
  async function carregar() {
    dados = await gApi('/equipamentos/estoque');
    const ids = new Set(dados.unidades.map(u => u.id));
    for (const id of [...marcados]) if (!ids.has(id)) marcados.delete(id);
    desenharSaldo(); desenharUnidades();
  }
  async function carregarHist() { hist.update(await gApi('/equipamentos/transferencias' + qs({ conta_id: $('[data-hconta]', el).value }))); }
  $('[data-hconta]', el).onchange = carregarHist;
  $('[data-csv]', el).onclick = () => hist.csv('transferencias-equipamentos');
  await Promise.all([carregar(), carregarHist()]);
};
