/* Página do celular: o cliente (contratante) lê o contrato e assina com o dedo. A empresa também assina por aqui a assinatura padrão. */

(function () {
  const app = document.getElementById('app')
  const token = decodeURIComponent(location.hash.replace(/^#/, ''))
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const hora = iso => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

  const MENSAGENS = {
    invalido: ['🔗', 'Link inválido', 'Não encontramos este link. Confira se ele foi aberto por inteiro ou peça um novo link à empresa.'],
    expirado: ['⌛', 'Link expirado', 'Por segurança, o link de assinatura vale por poucos minutos. Peça um novo link à empresa.'],
    usado: ['✅', 'Documento já assinado', 'A assinatura já foi registrada. Não é preciso fazer mais nada.'],
    indisponivel: ['⚠️', 'Contrato indisponível', 'Este contrato não está mais disponível para assinatura. Fale com a empresa.']
  }

  // Celular (ou tablet pequeno) em pé: o campo de assinatura só aparece com a tela deitada
  const EM_PE = window.matchMedia('(orientation: portrait) and (max-width: 760px)')

  function status(ic, titulo, texto) {
    fecharModo()
    app.innerHTML = `<div class="card status"><div class="ic">${ic}</div><h2>${esc(titulo)}</h2><p>${esc(texto)}</p></div>`
  }

  async function chamar(metodo, corpo) {
    const r = await fetch('/api/assinar/' + encodeURIComponent(token), {
      method: metodo, headers: { 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined
    })
    const json = await r.json().catch(() => null)
    if (!r.ok || !json) throw new Error(json?.error || 'Não foi possível concluir agora. Tente novamente.')
    return json
  }

  /* ---------- Tela cheia (girar o celular) ---------- */

  const podeTravarDeitado = () => typeof document.documentElement.requestFullscreen === 'function' && typeof screen.orientation?.lock === 'function'

  async function entrarTelaCheia() {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
      if (screen.orientation?.lock) await screen.orientation.lock('landscape')
      return true
    } catch { return false }
  }
  async function sairTelaCheia() {
    try { screen.orientation?.unlock?.() } catch { /* nada */ }
    try { if (document.fullscreenElement) await document.exitFullscreen() } catch { /* já saiu */ }
  }

  // Impede a página de rolar ou "puxar para atualizar" enquanto a pessoa assina
  const travarToque = e => { if (e.touches && e.touches.length === 1) e.preventDefault() }

  let modo = null
  function fecharModo() {
    if (!modo) return
    EM_PE.removeEventListener('change', modo.orientacao)
    document.removeEventListener('touchmove', travarToque)
    modo.el.remove()
    document.body.classList.remove('assinando')
    modo = null
    sairTelaCheia()
  }

  function abrirModo(d, contrato, aceite, aoConcluir) {
    fecharModo()
    const el = document.createElement('div')
    el.id = 'modo-assinar'
    el.innerHTML = `
      <div class="ma-topo"><strong>${esc(d.empresa_nome)}${contrato ? ` · Contrato nº ${esc(d.contrato_numero)}` : ' · Assinatura da empresa'}</strong><span>válido até ${hora(d.expira_em)}</span></div>
      <div class="ma-corpo">
        <div class="ma-pad"><div id="pad"></div></div>
        <div class="ma-lado">
          <button type="button" data-limpar>Limpar ✕</button>
          <button type="button" class="primario" data-confirmar disabled><span style="font-size:22px">✓</span>Confirmar assinatura</button>
          <p class="erro" data-erro hidden></p>
          <button type="button" data-voltar>← Voltar</button>
          <p class="muted">${contrato ? 'Ao assinar, você confirma que leu e concorda com o contrato.' : 'Esta assinatura será usada em todos os contratos.'}</p>
        </div>
      </div>
      <div class="ma-girar">
        <div class="ic">📱</div>
        <h2>Gire o celular para a horizontal</h2>
        <p>Com o celular deitado, o espaço para assinar fica maior e a tela não se mexe enquanto você assina.</p>
        ${podeTravarDeitado() ? '<button type="button" data-girar>↻ Girar para horizontal</button>' : ''}
        <p data-dica-rotacao hidden>Não foi possível girar sozinho. Ative a rotação automática do celular e gire com a mão.</p>
        <button type="button" class="sair" data-voltar>Voltar para o contrato</button>
      </div>`
    document.body.appendChild(el)
    document.body.classList.add('assinando')
    document.addEventListener('touchmove', travarToque, { passive: false })
    window.scrollTo(0, 0)

    const btn = el.querySelector('[data-confirmar]')
    const pad = criarPadAssinatura(el.querySelector('#pad'), { aoMudar: v => { btn.disabled = !v } })
    const orientacao = () => el.classList.toggle('em-pe', EM_PE.matches)
    EM_PE.addEventListener('change', orientacao)
    orientacao()
    modo = { el, orientacao }

    el.querySelector('[data-limpar]').onclick = () => pad.limpar()
    el.querySelectorAll('[data-voltar]').forEach(b => { b.onclick = fecharModo })
    const girar = el.querySelector('[data-girar]')
    if (girar) girar.onclick = async () => { if (!await entrarTelaCheia()) el.querySelector('[data-dica-rotacao]').hidden = false }

    btn.onclick = async () => {
      const erro = el.querySelector('[data-erro]')
      erro.hidden = true
      btn.disabled = true
      btn.lastChild.textContent = 'Enviando…'
      try {
        const r = await chamar('POST', { assinatura: pad.imagem(), aceite })
        fecharModo()
        aoConcluir(r)
      } catch (e) {
        erro.textContent = e.message
        erro.hidden = false
        btn.lastChild.textContent = 'Confirmar assinatura'
        btn.disabled = !pad.temTraco()
      }
    }
  }

  /* ---------- Contrato ---------- */

  function montar(d) {
    if (d.empresa_nome) document.getElementById('empresa').textContent = d.empresa_nome
    const contrato = d.tipo === 'contrato'
    app.innerHTML = `
      ${contrato ? `<div class="card">
        <h2>1. Leia o contrato</h2>
        <p class="muted" style="margin:0 0 10px">Role o texto até o fim antes de assinar.</p>
        <div class="doc-rolagem">${d.html}</div>
        <label class="aceite"><input type="checkbox" id="aceite"> Li e concordo com todas as cláusulas deste contrato.</label>
      </div>` : `<div class="card">
        <h2>Assinatura padrão da empresa</h2>
        <p class="muted" style="margin:0">${d.nome ? `Responsável: <strong>${esc(d.nome)}</strong>. ` : ''}Esta assinatura será usada como assinatura da CONTRATADA em todos os contratos de <strong>${esc(d.empresa_nome)}</strong>.</p>
      </div>`}
      <div class="card">
        <h2>${contrato ? '2. ' : ''}Assine com o dedo</h2>
        <p class="muted" style="margin:0 0 12px">A tela de assinatura abre em tela cheia, com o celular deitado. Link válido até ${hora(d.expira_em)}.</p>
        <div class="linha-botoes" style="margin:0"><button type="button" class="primario" id="assinar" ${contrato ? 'disabled' : ''}>✍️ Assinar agora</button></div>
        ${contrato ? '<p class="muted" id="falta-aceite" style="margin:8px 0 0">Marque "Li e concordo" para assinar.</p>' : ''}
      </div>`
    const btn = app.querySelector('#assinar')
    const aceite = app.querySelector('#aceite')
    if (aceite) aceite.onchange = () => {
      btn.disabled = !aceite.checked
      app.querySelector('#falta-aceite').hidden = aceite.checked
    }
    // O toque no botão é o gesto que o navegador exige para entrar em tela cheia e travar deitado
    btn.onclick = () => {
      if (EM_PE.matches) entrarTelaCheia()
      abrirModo(d, contrato, aceite ? aceite.checked : true, r => concluido(contrato, r))
    }

    // Expira na tela também, sem esperar o envio
    const restante = new Date(d.expira_em).getTime() - Date.now()
    setTimeout(() => { if (!document.querySelector('.status')) status(...MENSAGENS.expirado) }, Math.max(0, restante))
  }

  function concluido(contrato, r) {
    status('✅', 'Assinatura registrada', contrato
      ? 'Obrigado! O contrato foi assinado e já está com a empresa. Você pode guardar uma cópia abaixo.'
      : 'Pronto! A assinatura da empresa foi salva e será usada em todos os contratos. Pode fechar esta página.')
    if (contrato && r?.html) {
      const card = document.createElement('div')
      card.className = 'card'
      card.innerHTML = `<div class="linha-botoes nao-imprimir" style="margin:0 0 12px"><button type="button" class="primario" id="copia">Salvar / imprimir cópia</button></div>
        <div class="doc-rolagem">${r.html}</div>`
      app.appendChild(card)
      card.querySelector('#copia').onclick = () => window.print()
    }
  }

  async function iniciar() {
    if (!token) return status(...MENSAGENS.invalido)
    try {
      const d = await chamar('GET')
      if (d.estado !== 'valido') return status(...(MENSAGENS[d.estado] || MENSAGENS.invalido))
      montar(d)
    } catch (e) {
      status('⚠️', 'Não foi possível abrir o link', e.message)
    }
  }
  iniciar()
})()
