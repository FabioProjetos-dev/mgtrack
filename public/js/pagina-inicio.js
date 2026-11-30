/* Script da página inicial (index.html). Textos, imagens e planos vêm do painel do gestor. */
document.getElementById('ano').textContent = new Date().getFullYear()
document.getElementById('btn-menu').onclick = () => document.getElementById('nav').classList.toggle('aberto')
document.querySelectorAll('#nav a').forEach(a => a.addEventListener('click', () => document.getElementById('nav').classList.remove('aberto')))

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const moeda = v => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Textos editados no painel do gestor (Textos do site)
function aplicarTextos(t, dias) {
  const tx = v => String(v ?? '').replace(/\{dias\}/g, dias)
  const linhas = v => tx(v).split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  document.querySelectorAll('[data-t]').forEach(e => { if (t[e.dataset.t] !== undefined) e.textContent = tx(t[e.dataset.t]) })
  document.querySelectorAll('[data-linhas]').forEach(e => {
    const v = t[e.dataset.linhas]; if (v === undefined) return
    e.innerHTML = linhas(v).map(l => `<li>${esc(l)}</li>`).join('')
  })
  document.querySelectorAll('[data-cards]').forEach(e => {
    const v = t[e.dataset.cards]; if (v === undefined) return
    e.innerHTML = linhas(v).map(l => {
      const p = l.split('|').map(s => s.trim())
      const [ic, titulo, texto] = p.length >= 3 ? [p[0], p[1], p.slice(2).join(' | ')] : p.length === 2 ? ['', p[0], p[1]] : ['', p[0], '']
      return `<div class="cartao">${ic ? `<div class="ic">${esc(ic)}</div>` : ''}<h3>${esc(titulo)}</h3><p>${esc(texto)}</p></div>`
    }).join('')
  })
  document.querySelectorAll('[data-faq]').forEach(e => {
    const v = t[e.dataset.faq]; if (v === undefined) return
    e.innerHTML = linhas(v).map(l => {
      const i = l.indexOf('|')
      const [q, r] = i < 0 ? [l, ''] : [l.slice(0, i).trim(), l.slice(i + 1).trim()]
      return `<details><summary>${esc(q)}</summary><p>${esc(r)}</p></details>`
    }).join('')
  })
}

fetch('/api/publico').then(r => r.json()).then(d => {
  if (!d.planos) throw new Error(d.error)
  if (d.textos) aplicarTextos(d.textos, d.dias_teste)
  document.querySelectorAll('[data-dias]').forEach(e => { e.textContent = d.dias_teste })
  // Imagem principal enviada no painel substitui o mapa ilustrativo
  const hero = document.querySelector('[data-hero]')
  if (hero && d.imagens && d.imagens.hero) {
    const img = document.createElement('div')
    img.className = 'imagem'
    img.innerHTML = `<img src="${esc(d.imagens.hero)}" alt="">`
    img.style.cssText = 'border-radius:18px;overflow:hidden'
    hero.replaceWith(img)
  }
  const whats = d.whatsapp ? `https://wa.me/${d.whatsapp}?text=${encodeURIComponent('Olá! Quero saber mais sobre o MG-TRACK.')}` : null
  document.querySelectorAll('[data-whats]').forEach(a => { if (whats) { a.href = whats; a.target = '_blank'; a.rel = 'noopener'; a.hidden = false } })
  if (!d.cadastro_aberto) {
    document.querySelectorAll('[data-cta]').forEach(a => { a.href = whats || 'app.html'; a.textContent = whats ? 'Fale com a gente' : 'Entrar' })
  }
  const lista = document.getElementById('lista-planos')
  if (!d.planos.length) { lista.innerHTML = '<p style="text-align:center">Fale com a nossa equipe para conhecer os planos.</p>'; return }
  lista.innerHTML = d.planos.map(p => {
    const limite = p.limite_veiculos ? `Até ${p.limite_veiculos} veículos` : 'Veículos ilimitados'
    const usuarios = p.limite_usuarios ? ` · ${p.limite_usuarios} usuário${p.limite_usuarios > 1 ? 's' : ''}` : ' · usuários ilimitados'
    const preco = p.sob_consulta ? '<div class="preco" style="font-size:28px">Sob consulta</div>'
      : `<div class="preco">R$ ${moeda(p.preco_veiculo)} <small>/veículo por mês</small></div>`
        + (p.minimo_veiculos ? `<div class="minimo">Mínimo de ${p.minimo_veiculos} veículos (a partir de R$ ${moeda(p.preco_veiculo * p.minimo_veiculos)}/mês)</div>` : '')
    const botao = p.sob_consulta
      ? `<a class="bt bt-escuro bt-bloco" href="${whats ? esc(whats) : '#duvidas'}" ${whats ? 'target="_blank" rel="noopener"' : ''}>Solicitar proposta</a>`
      : d.cadastro_aberto
        ? `<a class="bt ${p.destaque ? 'bt-destaque' : 'bt-escuro'} bt-bloco" href="cadastro.html?plano=${encodeURIComponent(p.id)}">Testar grátis por ${d.dias_teste} dias</a>`
        : `<a class="bt bt-escuro bt-bloco" href="${whats ? esc(whats) : 'app.html'}">${whats ? 'Fale com a gente' : 'Entrar'}</a>`
    return `<div class="plano ${p.destaque ? 'destaque-plano' : ''}">
      ${p.destaque ? '<span class="selo">Mais escolhido</span>' : ''}
      <h3>${esc(p.nome)}</h3><p class="desc">${esc(p.descricao)}</p>
      ${preco}<div class="limite">${limite}${usuarios}</div>
      <ul>${p.recursos.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
      ${botao}</div>`
  }).join('')
}).catch(() => {
  document.getElementById('lista-planos').innerHTML = '<p style="text-align:center">Não foi possível carregar os planos agora.</p>'
})
