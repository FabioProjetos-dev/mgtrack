// Interruptor MG-TRACK | Gestão Locadora (ver src/leandroloc.js). Na opção Gestão Locadora, o próprio sistema da locadora
// abre aqui dentro, com o login de cada usuário (cria, altera e exclui como lá):
//  - empresa: Dashboard de Gestão ↔ sistema da locadora
//  - gestor: Empresas clientes ↔ painel da plataforma da locadora (login do dono)
// A Gestão Locadora só aceita ser aberta dentro dos endereços do MG-TRACK (frame-ancestors no server.js e vercel.json de lá).
const NOME_LOCADORA = 'Gestão Locadora';

function comInterruptor(chaveLocal, telaMgtrack, telaLocadora) {
  return async el => {
    let fonte = 'mgtrack';
    try { if (localStorage.getItem(chaveLocal) === 'leandroloc') fonte = 'leandroloc'; } catch { /* sem armazenamento */ }
    el.innerHTML = `<div class="fonte-switch" role="group" aria-label="Sistema exibido">
        <button type="button" data-fonte="mgtrack"><i class="fa fa-location-crosshairs"></i> MG-TRACK</button>
        <button type="button" data-fonte="leandroloc"><i class="fa fa-motorcycle"></i> ${NOME_LOCADORA}</button></div>
      <div data-dash></div>`;
    async function mostrar() {
      $$('[data-fonte]', el).forEach(b => { const on = b.dataset.fonte === fonte; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      // Caixa nova a cada troca: uma resposta atrasada da outra fonte não aparece na tela
      const caixa = document.createElement('div');
      caixa.dataset.dash = '';
      runCleanup();
      cabecalho();
      $('[data-dash]', el).replaceWith(caixa);
      try { await (fonte === 'leandroloc' ? telaLocadora(caixa) : telaMgtrack(caixa)); }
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
Pages.dashGestao = comInterruptor('mg.dashFonte', Pages.dashGestao, locadoraEmpresa);
Pages.gEmpresas = comInterruptor('mg.gestorFonte', Pages.gEmpresas, locadoraGestor);

// Sistema da locadora dentro da página. `barra`: HTML mostrado à esquerda, acima da janela.
function janelaLocadora(el, url, barra) {
  const app = url + '/app.html';
  el.innerHTML = `<div class="locadora-barra"><div class="grow">${barra}</div>
      <a class="btn btn-outline btn-sm" href="${esc(app)}" target="_blank" rel="noopener"><i class="fa fa-up-right-from-square"></i> Abrir em nova aba</a></div>
    <iframe class="locadora-frame" src="${esc(app)}" title="${NOME_LOCADORA}" allow="clipboard-write; fullscreen"></iframe>`;
}

function semEndereco(el, gestor) {
  el.innerHTML = `<div class="alert alert-warn"><i class="fa fa-triangle-exclamation"></i><div>${gestor
    ? `Informe o <b>Endereço da ${NOME_LOCADORA}</b> em <a href="#/gestor/config/">Configurações</a>.`
    : `O endereço da ${NOME_LOCADORA} ainda não foi definido pelo suporte do MG-TRACK.`}</div></div>`;
}

/* ───────────── Empresa: sistema da locadora + chave do rastreamento ───────────── */

async function locadoraEmpresa(el) {
  el.innerHTML = `<div class="loading">Abrindo a ${NOME_LOCADORA}...</div>`;
  const r = await api('/leandroloc/status');
  if (!el.isConnected) return;
  if (!r.url) return semEndereco(el, false);
  janelaLocadora(el, r.url, r.conectado
    ? `<i class="fa fa-link"></i> Rastreamento ligado à empresa <b>${esc(r.empresa || '')}</b>. <a href="javascript:void 0" data-desconectar>Desconectar</a>`
    : `<i class="fa fa-link-slash"></i> Rastreamento não ligado. <a href="javascript:void 0" data-conectar>Colar a chave</a> para enviar os km e cuidar da frota pela ${NOME_LOCADORA}.`);
  const des = $('[data-desconectar]', el), con = $('[data-conectar]', el);
  if (des) des.onclick = async () => {
    if (!await confirmDialog(`Desconectar o rastreamento da ${NOME_LOCADORA}? Os km deixam de ser enviados e a aba Rastreamento de lá para de funcionar.`, { okText: 'Desconectar', danger: true })) return;
    try { await api('/leandroloc/conectar', { method: 'DELETE' }); toast('Integração removida.'); await locadoraEmpresa(el); } catch (e) { toast(e.message, true); }
  };
  if (con) con.onclick = () => conectarChave(() => locadoraEmpresa(el));
}

function conectarChave(depois) {
  const m = modal({ title: `Ligar o rastreamento à ${NOME_LOCADORA}`, body: `<form data-form>
    <ol style="line-height:1.8;padding-left:20px;margin-top:0">
      <li>Na ${NOME_LOCADORA}, entre como administrador e abra <b>Configurações → Rastreamento — MG-TRACK</b>.</li>
      <li>Clique em <b>Gerar chave</b>, copie e cole abaixo.</li>
      <li>Os veículos são ligados pela <b>placa</b>: use a mesma nos dois sistemas.</li></ol>
    <label class="lb">Chave de integração <span class="req">*</span></label>
    <input class="input" type="password" name="chave" autocomplete="off" placeholder="glmg_..." required>
    <p style="margin-top:16px"><button class="btn btn-primary"><i class="fa fa-link"></i> Conectar</button></p></form>` });
  $('[data-form]', m.el).onsubmit = async e => {
    e.preventDefault();
    const btn = $('button', e.target);
    btn.disabled = true;
    try {
      const r = await api('/leandroloc/conectar', { method: 'POST', body: { chave: e.target.chave.value } });
      toast(`Conectado à empresa ${r.empresa}.`);
      m.close();
      await depois();
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  };
}

/* ───────────── Gestor: painel da plataforma da locadora ───────────── */

async function locadoraGestor(el) {
  el.innerHTML = `<div class="loading">Abrindo a ${NOME_LOCADORA}...</div>`;
  const r = await gApi('/leandroloc');
  if (!el.isConnected) return;
  if (!r.url) return semEndereco(el, true);
  janelaLocadora(el, r.url, `<i class="fa fa-user-shield"></i> Entre com o login do dono da plataforma para cuidar das empresas, planos e pagamentos.`);
}
