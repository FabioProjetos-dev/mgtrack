// Inicialização, login, layout (header + sidebar) e roteamento por hash.
// Gestor entra direto no Painel do Gestor; usuário comum, no dashboard do sistema
const rotaInicial = () => App.user?.gestor ? '/gestor/empresas/' : '/dashboard-gestao/';
// Login de gestor só abre as rotas do painel; usuário comum nunca abre as rotas do gestor
const rotaPermitida = path => { const a = acharRota(path); return !!a && (App.user?.gestor ? ROTAS_GESTOR.has(path) : !a.r.g); };

async function boot() {
  try { App.user = await api('/me'); } catch { return renderLogin(); }
  if (App.user.conta?.bloqueio) { location.href = '/planos.html'; return; }
  if (App.user.termos_pendentes && !await aceitarTermos()) return;
  [App.meta, App.reports] = await Promise.all([api('/meta'), api('/reports')]);
  renderLayout();
  await refreshHeader();
  route();
}

// Dropdowns do header (listener global único)
document.addEventListener('click', e => {
  const dd = e.target.closest('[data-dd]');
  const inside = e.target.closest('.dropdown');
  $$('.dropdown.open').forEach(m => { if (!dd || m.dataset.menu !== dd.dataset.dd) m.classList.remove('open'); });
  if (dd && !inside) $(`[data-menu="${dd.dataset.dd}"]`)?.classList.toggle('open');
});
let headerTimer = null;

function renderLogin() {
  runCleanup();
  document.body.className = '';
  $('#root').innerHTML = `<div class="login-wrap"><form class="login-box" data-login>
    <div class="brand"><div class="brand-logo">MG</div><div>MG-TRACK<small>Rastreamento Veicular</small></div></div>
    <h3>Acesse sua conta</h3>
    <div class="form-group"><label class="lb">Usuário ou e-mail</label><input class="input" name="login" autocomplete="username" required autofocus></div>
    <div class="form-group"><label class="lb">Senha</label><input class="input" type="password" name="senha" autocomplete="current-password" required></div>
    <button class="btn btn-primary btn-block"><i class="fa fa-right-to-bracket"></i> Entrar</button>
    <p class="login-links">Ainda não tem conta? <a href="/cadastro.html">Teste grátis</a> · <a href="/">Conheça o MG-TRACK</a></p></form></div>`;
  $('[data-login]').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, btn = $('button', f);
    btn.disabled = true;
    try { await api('/login', { method: 'POST', body: { login: f.login.value, senha: f.senha.value } }); await boot(); }
    catch (err) { toast(err.message, true); btn.disabled = false; }
  };
}

function menuHTML() {
  const badge = m => m.isNew ? '<span class="new-badge">novo</span>' : '';
  return (App.user?.gestor ? MENU_GESTOR : MENU).map((m, i) => m.c
    ? `<li data-group="${i}"><a href="javascript:void 0" data-toggle><span class="ic">${m.i}</span><span class="lbl">${esc(m.t)}</span>${badge(m)}<span class="arrow">▸</span></a>
        <ul>${m.c.map(c => `<li><a href="#${c.r}" data-r="${esc(c.r)}">${esc(c.t)}${c.isNew ? ' <span class="new-badge" style="margin-left:4px">novo</span>' : ''}</a></li>`).join('')}</ul></li>`
    : `<li data-single="${esc(m.r)}" ${m.r === '/home/novidades/' ? 'class="nav-news"' : ''}><a href="#${m.r}" data-r="${esc(m.r)}"><span class="ic">${m.i}</span><span class="lbl">${esc(m.t)}</span>${badge(m)}${m.r === '/home/novidades/' ? '<span class="dot-news" data-b="novidades" hidden></span>' : ''}</a></li>`).join('');
}

// Marca do menu: nome e logo da empresa logada (o gestor e a conta sem logo usam a marca MG-TRACK)
const nomeMarca = () => (!App.user?.gestor && App.user?.conta?.nome) || 'MG-TRACK';
function logoHTML(tag) {
  const logo = !App.user?.gestor && App.user?.conta?.logo, attrs = tag === 'a' ? ` href="#${rotaInicial()}" title="Início"` : '';
  return logo ? `<${tag} class="brand-logo com-img"${attrs}><img src="/api/conta/logo?v=${encodeURIComponent(logo)}" alt="Logo da empresa"></${tag}>`
    : `<${tag} class="brand-logo"${attrs}>MG</${tag}>`;
}
// Atualiza a marca sem redesenhar a tela (depois de trocar nome ou logo)
async function atualizarMarca() {
  App.user = await api('/me');
  $$('.sidebar .brand-logo, .mobile-bar .brand-logo').forEach(el => { el.outerHTML = logoHTML(el.tagName.toLowerCase()); });
  $$('[data-marca-nome]').forEach(el => { el.textContent = nomeMarca(); el.title = nomeMarca(); });
}

function renderLayout() {
  document.body.className = localStorage.getItem('mg.collapsed') === '1' ? 'collapsed' : '';
  $('#root').innerHTML = `
    <div class="mobile-bar"><button class="btn-toggle" data-sidebar aria-label="Abrir menu"><i class="fa fa-bars"></i></button>
      <a class="brand" href="#${rotaInicial()}">${logoHTML('span')}<span class="lbl" data-marca-nome>${esc(nomeMarca())}</span></a></div>
    <div class="side-fundo" data-fechar-menu></div>
    <aside class="sidebar">
      <div class="brand">${logoHTML('a')}<div class="lbl"><span data-marca-nome title="${esc(nomeMarca())}">${esc(nomeMarca())}</span><small>${App.user?.gestor ? 'Painel do Gestor' : 'Rastreamento'}</small></div>
        <button class="collapse-btn" data-sidebar title="Recolher ou abrir o menu"><i class="fa fa-angles-left"></i></button></div>
      <label class="side-search"><span>🔍</span><input type="search" data-msearch placeholder="Buscar no menu..." aria-label="Buscar no menu"></label>
      <nav><ul class="nav" data-nav>${menuHTML()}</ul></nav>
      <div class="side-footer"><strong data-uname></strong>
        <span class="lbl">${esc(App.user?.conta?.nome || 'MG-TRACK')}<br><span class="role">${App.user?.gestor ? 'Gestor da plataforma' : esc(App.user?.login || '')}</span><br>
        Atualizado às <span data-sync>--:--:--</span></span>
        <div class="side-links">
          <a href="#/minha-conta/" title="Minha Conta"><i class="fa fa-user"></i><span class="lbl">Minha Conta</span></a>
          ${App.user?.conta?.interna ? '' : '<a href="/planos.html" title="Minha assinatura"><i class="fa fa-credit-card"></i><span class="lbl">Minha assinatura</span></a>'}
          <a href="javascript:void 0" data-logout title="Sair"><i class="fa fa-right-from-bracket"></i><span class="lbl">Sair</span></a>
        </div></div>
    </aside>
    <main class="content"><div class="page-bar">
        <div><div class="breadcrumb" data-bc></div><h1 class="page-title" data-title></h1><p class="page-sub" data-sub hidden></p></div>
        <div class="header-actions"><span class="acoes" data-acoes></span>${avisoTeste()}
        ${App.user?.gestor ? '' : `
          <a class="top-icon" href="#/atendimentos/" title="Atendimentos pendentes"><i class="fa fa-headset"></i><span class="badge" data-b="atendimentos" hidden></span></a>
          <a class="top-icon" href="#/financeiro/rel-inadimplentes" title="Contas vencidas"><i class="fa fa-dollar-sign"></i><span class="badge" data-b="vencidas" hidden></span></a>
          <div class="dd-wrap"><button class="top-icon" data-dd="notif" title="Notificações"><i class="fa fa-bell"></i><span class="badge" data-b="notificacoes" hidden></span></button>
            <div class="dropdown wide" data-menu="notif"></div></div>`}
        </div></div>
      <div class="page" data-page></div>
      <div class="footer">© ${new Date().getFullYear()} MG-TRACK RASTREAMENTO VEICULAR</div></main>`;
  renderHeaderUser();

  $('[data-fechar-menu]').onclick = () => document.body.classList.remove('mobile-open');
  $$('[data-sidebar]').forEach(b => b.onclick = () => {
    if (window.innerWidth <= 860) return document.body.classList.toggle('mobile-open');
    document.body.classList.toggle('collapsed');
    try { localStorage.setItem('mg.collapsed', document.body.classList.contains('collapsed') ? '1' : '0'); } catch { /* ignora */ }
    setTimeout(() => window.dispatchEvent(new Event('resize')), 250);
  });
  $('[data-nav]').addEventListener('click', e => {
    const t = e.target.closest('[data-toggle]');
    if (t) {
      if (document.body.classList.contains('collapsed')) { document.body.classList.remove('collapsed'); }
      const li = t.parentElement; const open = !li.classList.contains('open');
      $$('[data-nav] > li.open').forEach(x => x !== li && x.classList.remove('open'));
      li.classList.toggle('open', open);
    } else if (e.target.closest('[data-r]') && window.innerWidth <= 860) document.body.classList.remove('mobile-open');
  });
  $('[data-msearch]').addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase();
    for (const li of $$('[data-nav] > li')) {
      const subs = $$('ul li', li);
      if (!q) { li.style.display = ''; subs.forEach(s => s.style.display = ''); li.classList.remove('open'); continue; }
      const selfMatch = li.querySelector(':scope > a').textContent.toLowerCase().includes(q);
      let any = false;
      for (const s of subs) { const m = selfMatch || s.textContent.toLowerCase().includes(q); s.style.display = m ? '' : 'none'; any ||= m; }
      li.style.display = selfMatch || any ? '' : 'none';
      li.classList.toggle('open', subs.length > 0 && (selfMatch || any));
    }
  });
  $('[data-logout]').onclick = async () => { try { await api('/logout', { method: 'POST' }); } catch { /* ignora */ } App.user = null; renderLogin(); };
  clearInterval(headerTimer);
  headerTimer = setInterval(() => { if (App.user) refreshHeader(); }, 30000);
}

// Nova versão do Termo de Uso publicada pelo gestor: o usuário precisa ler e aceitar para continuar
async function aceitarTermos() {
  let t;
  try { t = await (await fetch('/api/termos')).json(); } catch { return toast('Não foi possível carregar o Termo de Uso.', true), false; }
  runCleanup();
  document.body.className = '';
  $('#root').innerHTML = `<div class="login-wrap"><div class="login-box" style="max-width:760px">
    <h3>Termo de Uso atualizado (versão ${t.versao})</h3>
    <p class="text-muted">Para continuar usando o MG-TRACK, leia e aceite a nova versão do Termo de Uso.</p>
    <div style="white-space:pre-wrap;max-height:55vh;overflow:auto;border:1px solid #e2e8f0;padding:14px;font-size:13px;line-height:1.55">${esc(t.texto)}</div>
    <label class="check" style="margin:14px 0"><input type="checkbox" data-li> Li e aceito o Termo de Uso</label>
    <div style="display:flex;gap:10px;justify-content:flex-end"><button class="btn btn-outline" data-sair>Sair</button><button class="btn btn-primary" data-aceito disabled>Aceitar e continuar</button></div>
  </div></div>`;
  $('[data-li]').onchange = e => { $('[data-aceito]').disabled = !e.target.checked; };
  $('[data-sair]').onclick = async () => { try { await api('/logout', { method: 'POST' }); } catch { /* ignora */ } App.user = null; renderLogin(); };
  $('[data-aceito]').onclick = async () => {
    try { await api('/me/termos', { method: 'POST', body: { versao: t.versao } }); boot(); }
    catch (e) { toast(e.message, true); }
  };
  return false;
}

// Aviso no topo durante o teste grátis ou perto do vencimento da assinatura (não aparece para a conta do dono)
function avisoTeste() {
  const c = App.user?.conta;
  if (!c || c.interna || c.dias_restantes == null) return '';
  if (!c.em_teste && c.dias_restantes > 5) return '';
  const d = c.dias_restantes, quando = d <= 1 ? 'termina hoje' : `${d} dias restantes`;
  const txt = c.em_teste ? `Teste grátis: ${quando}` : `Assinatura vence ${d <= 1 ? 'hoje' : `em ${d} dias`}`;
  return `<a class="trial-badge ${d <= 2 ? 'urgente' : ''}" href="/planos.html" title="Ver planos e assinar"><i class="fa fa-gift"></i><span>${esc(txt)}</span><b>Assinar</b></a>`;
}

function renderHeaderUser() {
  const n = App.user?.nome || '';
  const el = $('[data-uname]'); if (el) el.textContent = n;
}

let headerData = null;
async function refreshHeader() {
  try { headerData = await api('/header'); } catch { return; }
  for (const k of ['atendimentos', 'vencidas', 'notificacoes', 'novidades']) {
    const b = $(`[data-b="${k}"]`); if (!b) continue;
    b.hidden = !headerData[k]; if (k !== 'novidades') b.textContent = headerData[k] > 99 ? '99+' : headerData[k];
  }
  const sync = $('[data-sync]'); if (sync) sync.textContent = new Date().toLocaleTimeString('pt-BR');
  const notif = $('[data-menu="notif"]');
  if (!notif) return;
  notif.innerHTML = `<div class="dd-head">${headerData.notificacoes} evento(s) nas últimas 24h</div>
    ${headerData.eventos.map(e => `<a href="#/veiculo/monitoramento-eventos/"><i class="fa fa-circle-exclamation" style="color:${e.tipo === 'Excesso de velocidade' ? '#eab308' : '#dc2626'}"></i>
      <span class="dd-item" style="padding:0;border:0;display:block">${esc(e.placa || '')} — ${esc(e.tipo)}<small>${fmt.datetime(e.data)}</small></span></a>`).join('')}
    <a href="#/veiculo/monitoramento-eventos/" style="justify-content:center;color:#0ea5e9">Ver todos os eventos</a>`;
}

// Linha de apoio e botões do cabeçalho da página; sem argumentos, limpa os dois
function cabecalho(sub = '', acoes = '') {
  const p = $('[data-sub]'); p.textContent = sub; p.hidden = !sub;
  $('[data-acoes]').innerHTML = acoes;
}

function route() {
  if (!App.user) return;
  const inicial = rotaInicial();
  let path = decodeURIComponent(location.hash.slice(1)) || inicial;
  if (!ROUTES[path] && ROUTES[path + '/']) path += '/';
  // Rota de outro perfil (ex.: gestor abrindo o dashboard da empresa): volta para a tela inicial do perfil
  const achada = acharRota(path);
  if (achada && !rotaPermitida(path)) { if (path !== inicial) { location.hash = '#' + inicial; return; } }
  const r = rotaPermitida(path) ? achada.r : null;
  runCleanup();
  $$('[data-nav] a.active').forEach(a => a.classList.remove('active'));
  $$('[data-nav] > li.active').forEach(a => a.classList.remove('active'));
  const link = $(`[data-nav] a[data-r="${CSS.escape(r?.m || path)}"]`);
  if (link) {
    link.classList.add('active');
    const li = link.closest('[data-group]') || link.closest('[data-single]');
    li.classList.add('active');
    if (li.dataset.group && !document.body.classList.contains('collapsed')) { $$('[data-nav] > li.open').forEach(x => x !== li && x.classList.remove('open')); li.classList.add('open'); }
  }
  $('[data-title]').innerHTML = r ? esc(r.t) : 'Página não encontrada';
  $('[data-bc]').textContent = r?.parent || (App.user.gestor ? 'Painel do Gestor' : 'Central de Operações');
  cabecalho();
  document.title = `${r ? r.t + ' · ' : ''}MG-TRACK`;
  const page = $('[data-page]');
  const el = document.createElement('div');
  page.replaceChildren(el);
  window.scrollTo(0, 0);
  if (!r) { el.innerHTML = `<div class="portlet placeholder"><i class="fa fa-map-signs"></i><p>A rota <code>${esc(path)}</code> não existe.</p><a class="btn btn-primary" href="#${inicial}">Voltar ao início</a></div>`; return; }

  if (path === inicial && headerData?.anuncios?.length) {
    let dismissed = []; try { dismissed = JSON.parse(sessionStorage.getItem('mg.anuncios') || '[]'); } catch { /* ignora */ }
    const box = document.createElement('div');
    box.innerHTML = headerData.anuncios.filter(a => !dismissed.includes(a.id)).map(a => `<div class="alert alert-info"><i class="fa fa-bullhorn"></i><div class="grow"><b>${esc(a.titulo)}</b> — ${esc(a.mensagem)}</div>
      <button class="icon-btn" data-dismiss="${a.id}"><i class="fa fa-xmark"></i></button></div>`).join('');
    box.onclick = e => { const b = e.target.closest('[data-dismiss]'); if (!b) return; dismissed.push(+b.dataset.dismiss); try { sessionStorage.setItem('mg.anuncios', JSON.stringify(dismissed)); } catch { /* ignora */ } b.closest('.alert').remove(); };
    page.prepend(box);
  }

  try {
    if (r.p) Promise.resolve(Pages[r.p](el, ...achada.args)).catch(e => { el.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; });
    else if (r.rep) renderReport(el, r);
    else if (r.e) renderCrud(el, r);
  } catch (e) { console.error(e); el.innerHTML = `<div class="alert alert-danger">${esc(e.message)}</div>`; }
}

window.addEventListener('hashchange', route);
boot();
