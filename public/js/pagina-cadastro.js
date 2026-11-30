/* Script da página cadastro.html */
const form = document.getElementById('form')
const erro = document.getElementById('erro')
const botao = document.getElementById('enviar')
let publico = null

// Máscara simples de telefone
document.getElementById('telefone').addEventListener('input', e => {
  const d = e.target.value.replace(/\D/g, '').slice(0, 11)
  e.target.value = d.length > 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
    : d.length > 6 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
      : d.length > 2 ? `(${d.slice(0, 2)}) ${d.slice(2)}` : d
})

fetch('/api/publico').then(r => r.json()).then(d => {
  publico = d
  document.querySelectorAll('[data-dias]').forEach(e => { e.textContent = d.dias_teste })
  document.getElementById('versao').textContent = d.termos_versao
  if (!d.cadastro_aberto) {
    const f = document.getElementById('fechado')
    f.hidden = false
    f.textContent = 'O cadastro pelo site está temporariamente fechado. '
    if (d.whatsapp) {
      const a = document.createElement('a')
      a.href = `https://wa.me/${d.whatsapp}`; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Fale com a gente pelo WhatsApp.'
      f.appendChild(a)
    }
    botao.disabled = true
  }
}).catch(() => { erro.textContent = 'Não foi possível carregar a página. Verifique a conexão e recarregue.' })

form.addEventListener('submit', async e => {
  e.preventDefault()
  erro.textContent = ''
  const f = form.elements
  const vazio = ['empresa_nome', 'responsavel', 'telefone', 'email', 'senha'].find(n => !f[n].value.trim())
  if (vazio) { erro.textContent = 'Preencha os campos obrigatórios (*).'; f[vazio].focus(); return }
  if (f.senha.value.length < 8) { erro.textContent = 'A senha deve ter pelo menos 8 caracteres.'; f.senha.focus(); return }
  if (f.senha.value !== f.senha2.value) { erro.textContent = 'As senhas não conferem.'; f.senha2.focus(); return }
  if (!document.getElementById('aceite').checked) { erro.textContent = 'Para criar a conta, aceite o Termo de Uso.'; return }
  botao.disabled = true
  botao.textContent = 'Criando sua conta...'
  try {
    const r = await fetch('/api/cadastro', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({
        empresa_nome: f.empresa_nome.value, documento: f.documento.value, cidade: f.cidade.value,
        responsavel: f.responsavel.value, telefone: f.telefone.value, email: f.email.value, senha: f.senha.value,
        site: f.site.value, aceite_termos: true, termos_versao: publico ? publico.termos_versao : 1
      })
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || 'Não foi possível criar a conta.')
    location.href = 'app.html' // a sessão já foi aberta pelo servidor (cookie)
  } catch (err) {
    erro.textContent = err.message
    botao.disabled = false
    botao.textContent = 'Criar conta e entrar'
  }
})
