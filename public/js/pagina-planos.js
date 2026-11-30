/* Script da página planos.html: escolha do plano e pagamento da assinatura via Pix.
   Usa a sessão do sistema (cookie). Funciona também com o teste encerrado ou a assinatura vencida. */
document.getElementById('ano').textContent = new Date().getFullYear()
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const moeda = v => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dataBR = s => s ? String(s).slice(0, 10).split('-').reverse().join('/') : ''

async function api(metodo, caminho, corpo) {
  const r = await fetch('/api' + caminho, {
    method: metodo, credentials: 'same-origin',
    headers: corpo ? { 'Content-Type': 'application/json' } : {},
    body: corpo ? JSON.stringify(corpo) : undefined
  })
  let j
  try { j = await r.json() } catch { j = { error: 'Resposta inválida do servidor.' } }
  return { ok: r.ok, status: r.status, dados: j }
}

let assinatura = null // situação da conta logada (null = sem login)
let publico = null

/* ---------- Janela do Pix ---------- */

const pix = document.getElementById('pix')
const pixCorpo = document.getElementById('pix-corpo')
let consulta = null
function fecharPix() { pix.hidden = true; clearTimeout(consulta); consulta = null }
document.getElementById('pix-fechar').onclick = fecharPix
pix.addEventListener('click', e => { if (e.target === pix) fecharPix() })
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pix.hidden) fecharPix() })
function abrirPix(html) { pixCorpo.innerHTML = html; pix.hidden = false }

async function pagar(plano, documento) {
  abrirPix(`<p class="pix-aguarde">Gerando o Pix do plano <strong>${esc(plano.nome)}</strong>...</p>`)
  const r = await api('POST', '/pagamento/pix', { plano_id: plano.id, documento })
  if (r.dados.codigo === 'DOCUMENTO_NECESSARIO') return pedirDocumento(plano, r.dados.error)
  if (r.status === 401) return abrirPix('<p class="msg-erro">Sua sessão expirou.</p><a class="bt bt-destaque bt-bloco" href="app.html">Entrar de novo</a>')
  if (!r.ok) {
    abrirPix(`<p class="msg-erro">${esc(r.dados.error || 'Não foi possível gerar o Pix.')}</p>
      <button class="bt bt-escuro bt-bloco" id="pix-tentar">Tentar novamente</button>`)
    document.getElementById('pix-tentar').onclick = () => pagar(plano, documento)
    return
  }
  mostrarQr(r.dados)
}

function pedirDocumento(plano, mensagem) {
  abrirPix(`<p>${esc(mensagem)}</p>
    <form id="pix-doc" class="campo" novalidate>
      <label for="pix-doc-num">CPF ou CNPJ</label>
      <input id="pix-doc-num" inputmode="numeric" autocomplete="off" placeholder="000.000.000-00" required>
      <p class="msg-erro" id="pix-doc-erro"></p>
      <button class="bt bt-destaque bt-bloco">Gerar Pix</button>
    </form>`)
  const f = document.getElementById('pix-doc')
  f.querySelector('input').focus()
  f.onsubmit = e => {
    e.preventDefault()
    const v = f.querySelector('input').value.replace(/\D/g, '')
    if (v.length !== 11 && v.length !== 14) { document.getElementById('pix-doc-erro').textContent = 'Digite os 11 números do CPF ou os 14 do CNPJ.'; return }
    pagar(plano, v)
  }
}

function mostrarQr(f) {
  if (f.pago) return mostrarPago(f)
  if (!f.pix_payload || !f.pix_imagem) return abrirPix('<p class="msg-erro">Não foi possível exibir o Pix com segurança. Feche e tente de novo em alguns minutos.</p>')
  abrirPix(`
    <p class="pix-valor">Plano <strong>${esc(f.plano)}</strong> · 1 mês · <strong>R$ ${moeda(f.valor)}</strong>${f.qtd_veiculos ? `<br><span>${f.qtd_veiculos} veículo${f.qtd_veiculos === 1 ? '' : 's'} × R$ ${moeda(f.valor_veiculo)}</span>` : ''}</p>
    <img class="pix-qr" alt="QR Code Pix" src="data:image/png;base64,${esc(f.pix_imagem)}">
    <div class="pix-recebedor">🔒 Antes de confirmar, confira no app do banco:<br>recebedor <strong>${esc(f.pix_recebedor || '')}</strong> · valor <strong>R$ ${moeda(f.valor)}</strong>.<br><span>Se aparecer outro nome ou valor, não pague e fale com a gente.</span></div>
    <p class="pix-instrucao">Abra o app do seu banco, escolha <strong>Pix › Ler QR Code</strong> ou use o <strong>Pix copia e cola</strong>:</p>
    <div class="pix-copia"><input readonly id="pix-payload" value="${esc(f.pix_payload)}"><button class="bt bt-escuro" id="pix-copiar">Copiar</button></div>
    <p class="pix-status" id="pix-status"><span class="pix-girando"></span> Aguardando o pagamento. Esta tela atualiza sozinha.</p>
    <p class="pix-nota">O acesso é liberado automaticamente assim que o Pix for confirmado.</p>`)
  document.getElementById('pix-copiar').onclick = async () => {
    const campo = document.getElementById('pix-payload')
    try { await navigator.clipboard.writeText(campo.value) } catch { campo.select(); document.execCommand('copy') }
    document.getElementById('pix-copiar').textContent = 'Copiado!'
  }
  acompanhar(f.id)
}

function acompanhar(id) {
  clearTimeout(consulta)
  consulta = setTimeout(async () => {
    if (pix.hidden) return
    const r = await api('GET', '/pagamento/faturas/' + id).catch(() => null)
    if (r && r.ok && r.dados.pago) return mostrarPago(r.dados)
    if (r && r.ok && ['DELETED', 'REFUNDED', 'ERRO', 'VALOR_DIVERGENTE'].includes(r.dados.status)) {
      document.getElementById('pix-status').textContent = 'Esta cobrança foi cancelada. Feche e gere um novo Pix.'
      return
    }
    acompanhar(id)
  }, 5000)
}

function mostrarPago(f) {
  clearTimeout(consulta)
  abrirPix(`<div class="pix-ok">✓</div>
    <h3 style="text-align:center;margin:8px 0">Pagamento confirmado!</h3>
    <p style="text-align:center">O acesso da sua empresa está liberado${f.liberado_ate ? ' até <strong>' + dataBR(f.liberado_ate) + '</strong>' : ''} no plano <strong>${esc(f.plano)}</strong>.</p>
    <a class="bt bt-destaque bt-bloco" href="app.html">Entrar no sistema</a>`)
}

/* ---------- Situação da conta e lista de planos ---------- */

function mostrarSituacao() {
  const c = assinatura.conta
  const box = document.getElementById('situacao')
  const titulo = document.getElementById('situacao-titulo'), texto = document.getElementById('situacao-texto'), como = document.getElementById('situacao-como')
  box.hidden = false
  document.getElementById('topo-entrar').hidden = true
  document.getElementById('topo-sair').hidden = false
  if (c.interna) {
    titulo.textContent = 'Conta do dono do sistema'
    texto.textContent = 'Esta conta não tem vencimento e não paga assinatura.'
    document.getElementById('situacao-sistema').hidden = false
    return
  }
  const b = c.bloqueio
  if (b && b.codigo === 'CONTA_SUSPENSA') {
    titulo.textContent = 'Acesso suspenso'
    texto.textContent = b.mensagem
    return
  }
  if (b) {
    titulo.textContent = b.codigo === 'TESTE_ENCERRADO' ? 'Seu teste grátis terminou' : 'A sua assinatura venceu'
    texto.textContent = b.mensagem
    como.textContent = 'Os dados da sua empresa continuam guardados. Escolha um plano e pague com Pix: o acesso volta na hora, com tudo como você deixou.'
    document.getElementById('titulo-planos').textContent = 'Escolha o seu plano para continuar'
    return
  }
  document.getElementById('situacao-sistema').hidden = false
  if (c.em_teste) {
    titulo.textContent = `Teste grátis: ${c.dias_restantes <= 1 ? 'último dia' : c.dias_restantes + ' dias restantes'}`
    texto.textContent = `${c.nome} pode usar todas as funções até ${dataBR(c.vencimento)}.`
    como.textContent = 'Se já quiser assinar, escolha um plano abaixo: os dias pagos começam a contar depois do fim do teste.'
  } else {
    titulo.textContent = `Plano ${c.plano_nome || ''}`
    texto.textContent = `Assinatura de ${c.nome} paga até ${dataBR(c.vencimento)}.`
    como.textContent = 'Para renovar ou mudar de plano, escolha abaixo: o novo mês é somado ao vencimento atual.'
  }
}

// Mínimo do plano e, com login, quanto a empresa paga hoje (veículos cadastrados × preço, respeitando o mínimo)
function precoConta(p) {
  const minimo = p.minimo_veiculos ? `Mínimo de ${p.minimo_veiculos} veículos` : ''
  if (!assinatura || assinatura.conta.interna) return minimo ? `<div class="minimo">${minimo} (a partir de R$ ${moeda(p.preco_veiculo * p.minimo_veiculos)}/mês)</div>` : ''
  const qtd = assinatura.veiculos || 0, cobrados = Math.max(qtd, p.minimo_veiculos || 0, 1)
  const total = Math.round(p.preco_veiculo * cobrados * 100) / 100
  return `<div class="minimo">${minimo ? minimo + ' · ' : ''}você tem ${qtd} veículo${qtd === 1 ? '' : 's'} cadastrado${qtd === 1 ? '' : 's'}</div>
    <div class="total-conta">Sua mensalidade: <strong>R$ ${moeda(total)}</strong> <small>(${cobrados} × R$ ${moeda(p.preco_veiculo)}${cobrados > qtd ? ', pelo mínimo' : ''})</small></div>`
}

async function iniciar() {
  const [pub, ass] = await Promise.all([api('GET', '/publico'), api('GET', '/assinatura')])
  if (!pub.ok) throw new Error(pub.dados.error)
  publico = pub.dados
  if (ass.ok) { assinatura = ass.dados; mostrarSituacao() }
  const whats = publico.whatsapp ? `https://wa.me/${publico.whatsapp}?text=${encodeURIComponent('Olá! Tenho uma dúvida sobre a assinatura do MG-TRACK.' + (assinatura ? `\nEmpresa: ${assinatura.conta.nome}\nLogin: ${assinatura.email || ''}` : ''))}` : null
  if (whats && assinatura) { const a = document.getElementById('situacao-whats'); a.href = whats; a.hidden = false }

  const lista = document.getElementById('lista-planos')
  const c = assinatura?.conta
  lista.innerHTML = publico.planos.map(p => {
    const atual = c && !c.em_teste && c.plano_id === p.id
    const limite = p.limite_veiculos ? `Até ${p.limite_veiculos} veículos` : 'Veículos ilimitados'
    const usuarios = p.limite_usuarios ? ` · ${p.limite_usuarios} usuário${p.limite_usuarios > 1 ? 's' : ''}` : ' · usuários ilimitados'
    const cor = atual || p.destaque ? 'bt-destaque' : 'bt-escuro'
    let botao
    if (p.sob_consulta) botao = whats ? `<a class="bt bt-escuro bt-bloco" href="${esc(whats)}" target="_blank" rel="noopener">Solicitar proposta</a>` : ''
    else if (!assinatura) botao = `<a class="bt ${cor} bt-bloco" href="cadastro.html?plano=${encodeURIComponent(p.id)}">Testar grátis por ${publico.dias_teste} dias</a>`
    else if (c.interna) botao = ''
    else if (c.bloqueio && c.bloqueio.codigo === 'CONTA_SUSPENSA') botao = whats ? `<a class="bt bt-escuro bt-bloco" href="${esc(whats)}" target="_blank" rel="noopener">Falar com o suporte</a>` : ''
    else if (publico.pagamento_online) botao = `<button class="bt ${cor} bt-bloco" data-pagar="${esc(p.id)}">${atual ? 'Renovar com Pix' : 'Assinar com Pix'}</button>`
    else botao = whats ? `<a class="bt ${cor} bt-bloco" href="${esc(whats)}" target="_blank" rel="noopener">Assinar pelo WhatsApp</a>`
      : `<span class="bt bt-escuro bt-bloco" style="opacity:.75;cursor:default">${esc(publico.suporte_contato ? 'Fale conosco: ' + publico.suporte_contato : 'Pagamento online indisponível')}</span>`
    const selo = atual ? '<span class="selo selo-atual">Seu plano</span>' : p.destaque ? '<span class="selo">Mais escolhido</span>' : ''
    return `<div class="plano ${p.destaque ? 'destaque-plano' : ''} ${atual ? 'plano-atual' : ''}">
      ${selo}
      <h3>${esc(p.nome)}</h3><p class="desc">${esc(p.descricao)}</p>
      ${p.sob_consulta ? '<div class="preco" style="font-size:28px">Sob consulta</div>' : `<div class="preco">R$ ${moeda(p.preco_veiculo)} <small>/veículo por mês</small></div>${precoConta(p)}`}<div class="limite">${limite}${usuarios}</div>
      <ul>${p.recursos.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
      ${botao}</div>`
  }).join('')
  lista.querySelectorAll('[data-pagar]').forEach(b => {
    b.onclick = () => pagar(publico.planos.find(p => String(p.id) === b.dataset.pagar))
  })
}

document.getElementById('topo-sair').onclick = async () => {
  await api('POST', '/logout').catch(() => null)
  location.href = '/'
}

iniciar().catch(() => {
  document.getElementById('lista-planos').innerHTML = '<p style="text-align:center">Não foi possível carregar os planos agora. Recarregue a página.</p>'
})
