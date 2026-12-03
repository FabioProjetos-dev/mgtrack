// Portal do cliente: veículos no mapa e faturas (só leitura).
(() => {
  const raiz = document.getElementById('portal'), $ = (s, e = raiz) => e.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const data = v => v ? String(v).slice(0, 10).split('-').reverse().join('/') : '', dataHora = v => v ? `${data(v)} ${String(v).slice(11, 16)}` : 'sem posição';
  const reais = v => v == null ? '' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const CONEXAO = { online: ['Online', 'success'], off24: ['Offline até 24h', 'warning'], off36: ['Offline até 36h', 'laranja'], off36p: ['Offline +36h', 'danger'] };
  let timer = null;

  async function api(rota, corpo) {
    const r = await fetch('/api/cliente' + rota, corpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) } : {});
    const d = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error(d?.error || `Erro ${r.status}`); e.status = r.status; throw e; }
    return d;
  }
  const caixa = (titulo, campos, botao, extra = '') => {
    clearInterval(timer);
    raiz.innerHTML = `<div class="login-wrap"><form class="login-box"><div class="brand"><div class="brand-logo">MG</div><div>MG-TRACK<small>Portal do cliente</small></div></div>
      <h3>${titulo}</h3>${campos}<p class="g-erro" role="alert"></p><button class="btn btn-primary btn-block">${botao}</button>${extra}</form></div>`;
  };
  const enviar = fn => { $('form').onsubmit = async e => {
    e.preventDefault(); const b = $('form > .btn-primary'); b.disabled = true; $('.g-erro').textContent = '';
    try { await fn(e.target); } catch (err) { if ($('.g-erro')) $('.g-erro').textContent = err.message; }
    b.disabled = false;
  }; };

  function login() {
    caixa('Acesse seus veículos', `<div class="form-group"><label class="lb" for="l">CPF/CNPJ ou login</label><input class="input" id="l" name="login" autocomplete="username" required autofocus></div>
      <div class="form-group"><label class="lb" for="s">Senha</label><input class="input" id="s" type="password" name="senha" autocomplete="current-password" required></div><div data-empresas></div>`, 'Entrar');
    enviar(async f => {
      const r = await api('/login', { login: f.login.value, senha: f.senha.value, empresa: f.empresa?.value });
      if (r.empresas) { $('[data-empresas]').innerHTML = `<div class="form-group"><label class="lb" for="e">Empresa</label><select class="input" id="e" name="empresa">${r.empresas.map(x => `<option value="${x.id}">${esc(x.nome)}</option>`).join('')}</select></div>`; return; }
      await iniciar();
    });
  }
  function senha(obrigatoria) {
    caixa('Crie sua senha', `<div class="form-group"><label class="lb" for="a">Senha atual</label><input class="input" id="a" type="password" name="atual" autocomplete="current-password" required></div>
      <div class="form-group"><label class="lb" for="n">Nova senha (mínimo 8 caracteres)</label><input class="input" id="n" type="password" name="nova" minlength="8" autocomplete="new-password" required></div>`, 'Salvar senha',
    obrigatoria ? '' : '<p class="login-links"><a href="#" data-volta>Voltar</a></p>');
    if (!obrigatoria) $('[data-volta]').onclick = e => { e.preventDefault(); iniciar(); };
    enviar(async f => { await api('/senha', { atual: f.atual.value, nova: f.nova.value }); await iniciar(); });
  }

  async function iniciar() {
    let eu;
    try { eu = await api('/me'); } catch (e) { login(); if (e.status !== 401) $('.g-erro').textContent = e.message; return; }
    if (eu.trocar_senha) return senha(true);
    raiz.innerHTML = `<div class="portal"><header class="page-bar"><div><div class="breadcrumb">${esc(eu.empresa)}</div><h1 class="page-title">Olá, ${esc(eu.nome)}</h1></div>
      <div class="header-actions"><button class="btn btn-outline" data-senha>Trocar senha</button><button class="btn btn-outline" data-sair>Sair</button></div></header>
      <div class="portlet"><h2>Meus veículos <small data-hora></small></h2><div id="mapa" class="portal-mapa"></div><div class="table-wrap"><table class="tbl"><thead><tr><th>Veículo</th><th>Situação</th><th>Ignição</th><th class="num">Velocidade</th><th>Última posição</th></tr></thead><tbody data-veic></tbody></table></div></div>
      ${eu.faturas ? '<div class="portlet"><h2>Minhas faturas</h2><div class="table-wrap"><table class="tbl"><thead><tr><th>Descrição</th><th>Vencimento</th><th class="num">Valor</th><th>Situação</th><th>Boleto / Pix</th></tr></thead><tbody data-fat></tbody></table></div></div>' : ''}</div>`;
    $('[data-senha]').onclick = () => senha(false);
    $('[data-sair]').onclick = async () => { await api('/logout', {}).catch(() => {}); login(); };
    const mapa = window.L ? L.map('mapa').setView([-15.8, -47.9], 4) : null, marcas = new Map();
    if (mapa) L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(mapa);
    let enquadrado = false;
    const carregar = async () => {
      try {
        const vs = await api('/veiculos');
        if (!$('[data-veic]')) return;
        $('[data-veic]').innerHTML = vs.map(v => `<tr data-v="${v.id}"><td><b>${esc(v.placa)}</b> ${esc([v.marca, v.modelo].filter(Boolean).join(' '))}</td><td><span class="label ${CONEXAO[v.conexao][1]}">${CONEXAO[v.conexao][0]}</span>${v.bloqueado ? ' <span class="label purple">Bloqueado</span>' : ''}</td>
          <td>${v.ignicao ? 'Ligada' : 'Desligada'}</td><td class="num">${v.conexao === 'online' ? Math.round(v.velocidade || 0) + ' km/h' : '—'}</td><td>${dataHora(v.ultima_posicao)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Nenhum veículo</td></tr>';
        $('[data-hora]').textContent = 'Atualizado às ' + new Date().toLocaleTimeString('pt-BR');
        const pts = vs.filter(v => v.lat != null && v.lng != null);
        if (mapa) {
          for (const v of pts) { const m = marcas.get(v.id); if (m) m.setLatLng([v.lat, v.lng]); else marcas.set(v.id, L.circleMarker([v.lat, v.lng], { radius: 9, color: '#fff', weight: 2, fillColor: '#dc2626', fillOpacity: 1 }).addTo(mapa).bindTooltip(esc(v.placa), { permanent: true, direction: 'top', offset: [0, -8] })); }
          if (!enquadrado && pts.length) { enquadrado = true; mapa.fitBounds(pts.map(v => [v.lat, v.lng]), { padding: [40, 40], maxZoom: 15 }); }
        }
        $('[data-veic]').onclick = e => { const v = pts.find(x => x.id === +e.target.closest('tr')?.dataset.v); if (v && mapa) mapa.setView([v.lat, v.lng], 16); };
      } catch (e) { if (e.status === 401) login(); }
    };
    await carregar();
    clearInterval(timer); timer = setInterval(carregar, 30000);
    if (eu.faturas) {
      try {
        const fs = await api('/faturas');
        $('[data-fat]').innerHTML = fs.map(f => `<tr><td>${esc(f.descricao)}</td><td>${data(f.vencimento)}</td><td class="num">${reais(f.valor)}</td><td><span class="label ${{ Pago: 'success', Vencida: 'danger' }[f.status] || 'info'}">${esc(f.status)}</span></td><td class="mono">${f.status === 'Pago' ? '' : esc(f.codigo || '')}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Nenhuma fatura</td></tr>';
      } catch { /* a tela de veículos continua */ }
    }
  }
  iniciar();
})();
