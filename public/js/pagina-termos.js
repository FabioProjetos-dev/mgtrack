/* Script da página termos.html */
fetch('/api/termos').then(r => r.json()).then(d => {
  if (!d.texto) throw new Error(d.error || 'resposta inválida')
  const data = d.atualizado_em ? d.atualizado_em.split('-').reverse().join('/') : ''
  document.getElementById('meta').textContent = 'Versão ' + d.versao + (data ? ' · atualizado em ' + data : '') +
    (d.suporte_contato ? ' · Suporte: ' + d.suporte_contato : '')
  document.getElementById('texto').textContent = d.texto
}).catch(e => { document.getElementById('meta').textContent = 'Não foi possível carregar o termo: ' + e.message })
