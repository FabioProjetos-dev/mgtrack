/* ============================================================
   Campo de assinatura (dedo, caneta ou mouse)
   Usado na página do celular e na tela "Importar assinatura".
   criarPadAssinatura(elemento, { aoMudar }) -> { temTraco(), imagem(), limpar() }
   ============================================================ */

function criarPadAssinatura(el, { aoMudar } = {}) {
  el.classList.add('pad-assinatura')
  el.innerHTML = '<canvas></canvas><div class="pad-linha"></div><div class="pad-dica">Assine aqui</div>'
  const canvas = el.querySelector('canvas')
  const ctx = canvas.getContext('2d')
  let desenhando = false, temTraco = false, tamanho = { w: 0, h: 0 }

  const marcar = v => { if (temTraco !== v) { temTraco = v; el.classList.toggle('com-traco', v); aoMudar && aoMudar(v) } }

  function preparar() {
    const dpr = window.devicePixelRatio || 1
    const w = el.clientWidth, h = el.clientHeight
    if (!w || !h || (w === tamanho.w && h === tamanho.h)) return
    // Mudar o tamanho apaga o desenho (senão o traço sai deslocado do dedo)
    tamanho = { w, h }
    canvas.width = w * dpr
    canvas.height = h * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#0f1e46'
    ctx.lineWidth = 2.6
    marcar(false)
  }

  const pos = e => {
    const r = canvas.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  function inicio(e) {
    e.preventDefault()
    try { canvas.setPointerCapture(e.pointerId) } catch { /* navegador antigo */ }
    desenhando = true
    const p = pos(e)
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    ctx.lineTo(p.x + 0.1, p.y + 0.1)
    ctx.stroke()
    marcar(true)
  }
  function mover(e) {
    if (!desenhando) return
    e.preventDefault()
    const eventos = e.getCoalescedEvents ? e.getCoalescedEvents() : [e]
    eventos.forEach(ev => { const p = pos(ev); ctx.lineTo(p.x, p.y) })
    ctx.stroke()
  }
  const fim = () => { desenhando = false }

  if (window.PointerEvent) {
    canvas.addEventListener('pointerdown', inicio)
    canvas.addEventListener('pointermove', mover)
    canvas.addEventListener('pointerup', fim)
    canvas.addEventListener('pointercancel', fim)
  } else {
    // Celulares antigos sem Pointer Events
    const t = fn => e => { const toque = e.touches[0]; if (toque) fn(Object.assign(toque, { preventDefault: () => e.preventDefault() })) }
    canvas.addEventListener('touchstart', t(inicio), { passive: false })
    canvas.addEventListener('touchmove', t(mover), { passive: false })
    canvas.addEventListener('touchend', fim)
  }

  if (window.ResizeObserver) new ResizeObserver(preparar).observe(el)
  else window.addEventListener('resize', preparar)
  preparar()

  // PNG recortado só na área desenhada (a assinatura preenche bem o espaço no contrato)
  function imagem() {
    if (!temTraco) return null
    const { width: W, height: H } = canvas
    const px = ctx.getImageData(0, 0, W, H).data
    let x0 = W, y0 = H, x1 = -1, y1 = -1
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (px[(y * W + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
      }
    }
    if (x1 < 0) return null
    const margem = 12
    x0 = Math.max(0, x0 - margem); y0 = Math.max(0, y0 - margem)
    x1 = Math.min(W - 1, x1 + margem); y1 = Math.min(H - 1, y1 + margem)
    const escala = Math.min(1, 900 / (x1 - x0 + 1))
    const out = document.createElement('canvas')
    out.width = Math.round((x1 - x0 + 1) * escala)
    out.height = Math.round((y1 - y0 + 1) * escala)
    out.getContext('2d').drawImage(canvas, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 0, 0, out.width, out.height)
    return out.toDataURL('image/png')
  }

  function limpar() {
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.restore()
    marcar(false)
  }

  return { temTraco: () => temTraco, imagem, limpar }
}

/*
  Converte uma foto/arquivo de assinatura em PNG com fundo transparente
  (o papel branco some e só fica o traço), recortado e reduzido.
*/
function imagemParaAssinatura(arquivo) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(arquivo.type)) return reject(new Error('Envie uma imagem PNG ou JPG.'))
    if (arquivo.size > 8 * 1024 * 1024) return reject(new Error('Imagem muito grande (máximo 8 MB).'))
    const url = URL.createObjectURL(arquivo)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      const escala = Math.min(1, 1200 / img.width, 600 / img.height)
      const W = Math.max(1, Math.round(img.width * escala)), H = Math.max(1, Math.round(img.height * escala))
      const cv = document.createElement('canvas')
      cv.width = W; cv.height = H
      const cx = cv.getContext('2d')
      cx.drawImage(img, 0, 0, W, H)
      const d = cx.getImageData(0, 0, W, H)
      const p = d.data
      let x0 = W, y0 = H, x1 = -1, y1 = -1
      for (let i = 0; i < p.length; i += 4) {
        const claro = (p[i] + p[i + 1] + p[i + 2]) / 3
        // Quanto mais claro, mais transparente; o traço escuro fica opaco
        const alfa = claro > 215 ? 0 : Math.min(255, Math.round((215 - claro) * 2.2)) * (p[i + 3] / 255)
        p[i + 3] = alfa
        if (alfa > 25) {
          const n = i / 4, x = n % W, y = (n - x) / W
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
        }
      }
      if (x1 < 0) return reject(new Error('Não encontramos a assinatura na imagem. Use uma foto com fundo claro e traço escuro.'))
      cx.putImageData(d, 0, 0)
      const m = 8
      x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m)
      const out = document.createElement('canvas')
      out.width = x1 - x0 + 1; out.height = y1 - y0 + 1
      out.getContext('2d').drawImage(cv, x0, y0, out.width, out.height, 0, 0, out.width, out.height)
      resolve(out.toDataURL('image/png'))
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não foi possível abrir a imagem.')) }
    img.src = url
  })
}
