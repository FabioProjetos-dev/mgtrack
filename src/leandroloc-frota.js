// Frota vista e alterada pelo LeandroLoc (rotas com a chave da conta; ver makeLeandrolocPublico em leandroloc.js).
// O que a locadora faz lá acontece aqui: cadastrar/alterar/remover veículo, trocar o rastreador, bloquear e desbloquear.
// Os veículos são ligados pela placa (sem traço nem espaço). Tudo roda em comConta: só alcança os dados da conta da chave.
const express = require('express');
const { query, one, oneSistema } = require('./db');
const { HttpError, hooks, checarCadastro, traccarSafe, insert, update, log } = require('./crud');
const traccar = require('./traccar');

const PLACA = `regexp_replace(upper(v.placa), '[^A-Z0-9]', '', 'g')`;
const normal = p => String(p ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
const texto = (v, max) => String(v ?? '').trim().slice(0, max) || null;
const erroPublico = e => {
  if (e.status) return e.message;
  console.error('[leandroloc frota]', e.message);
  return 'Erro ao gravar no MG-TRACK.';
};

// Veículo pela placa. Placa repetida na conta: recusa, para não alterar nem bloquear o veículo errado.
async function porPlaca(placa) {
  const p = normal(placa);
  if (!p) return null;
  const r = await query(`SELECT v.* FROM veiculos v WHERE ${PLACA} = ? ORDER BY v.id`, [p]);
  if (r.length > 1) throw new HttpError(409, `Há mais de um veículo com a placa ${p}. Corrija o cadastro no MG-TRACK.`);
  return r[0] || null;
}
async function exigir(placa) {
  const v = await porPlaca(placa);
  if (!v) throw new HttpError(404, `O veículo ${normal(placa)} não está cadastrado.`);
  return v;
}

// Cria ou atualiza. Campo vazio no LeandroLoc não apaga o que está preenchido aqui.
async function gravar(req, d) {
  const placa = normal(d?.placa);
  if (!placa) throw new HttpError(400, 'Placa inválida.');
  const anterior = normal(d.placa_anterior);
  const atual = await porPlaca(placa);
  const antigo = anterior && anterior !== placa ? await porPlaca(anterior) : null;
  if (atual && antigo) throw new HttpError(409, `A placa ${placa} já está em outro veículo do MG-TRACK.`);
  const v = atual || antigo;
  const dados = Object.fromEntries(Object.entries({
    marca: texto(d.marca, 60), modelo: texto(d.modelo, 80), cor: texto(d.cor, 30), chassi: texto(d.chassi, 30),
    ano: Number.isInteger(d.ano) ? d.ano : null, status: ['Ativo', 'Inativo'].includes(d.status) ? d.status : null,
  }).filter(([, x]) => x !== null));
  if (!v) {
    if (d.criar === false) return { ignorado: true };
    await checarCadastro(req, { key: 'veiculos', plural: 'Veículos' }, {});
    const id = await insert('veiculos', { placa, tipo: 'Moto', limite_velocidade: 110, status: 'Ativo', ...dados });
    await log(req.user, 'Inclusão', 'Veículos', id, placa);
    return { criado: true };
  }
  if (normal(v.placa) !== placa) dados.placa = placa;
  const mudou = Object.keys(dados).filter(k => dados[k] !== v[k]);
  if (mudou.length) {
    await update('veiculos', v.id, Object.fromEntries(mudou.map(k => [k, dados[k]])));
    if (dados.placa && v.equipamento_id) await traccarSafe('veículo', () => traccar.syncVehicle(v.id));
    await log(req.user, 'Alteração', 'Veículos', v.id, placa);
  }
  return {};
}

// O rastreador que sai do veículo volta para o estoque
async function liberar(equipamento) {
  if (equipamento) await update('equipamentos', equipamento, { status: 'Em estoque' });
}

function makeFrota() {
  const r = express.Router();

  r.get('/', async (req, res) => {
    await traccar.syncIfStale();
    const veiculos = await query(`SELECT v.id, ${PLACA} placa, v.marca, v.modelo, v.status, v.lat, v.lng, v.velocidade, v.ignicao, v.bloqueado,
        v.ultima_posicao, v.ultima_conexao, e.imei, e.modelo rastreador
      FROM veiculos v LEFT JOIN equipamentos e ON e.id = v.equipamento_id ORDER BY v.placa`);
    const cmds = await query(`SELECT DISTINCT ON (c.veiculo_id) c.veiculo_id, c.comando, c.status, c.resposta, c.data_envio em
      FROM comandos c WHERE c.comando IN ('Bloquear','Desbloquear') ORDER BY c.veiculo_id, c.id DESC`);
    const ultimo = new Map(cmds.map(({ veiculo_id, ...c }) => [veiculo_id, c]));
    res.json({ veiculos: veiculos.map(({ id, ...v }) => ({ ...v, comando: ultimo.get(id) || null })) });
  });

  // { veiculos: [{ placa, placa_anterior, criar, marca, modelo, ano, cor, chassi, status }] } → um resultado por item, na mesma ordem
  r.post('/', async (req, res) => {
    const lista = req.body?.veiculos;
    if (!Array.isArray(lista) || !lista.length || lista.length > 100) throw new HttpError(400, 'Envie de 1 a 100 veículos.');
    const resultados = [];
    for (const d of lista) {
      try { resultados.push({ ok: true, ...await gravar(req, d) }); } catch (e) { resultados.push({ ok: false, erro: erroPublico(e) }); }
    }
    res.json({ resultados });
  });

  // Veículo que já não existe conta como removido (o LeandroLoc pode repetir o pedido)
  r.delete('/:placa', async (req, res) => {
    const v = await porPlaca(req.params.placa);
    if (v) {
      await query('DELETE FROM veiculos WHERE id = ? AND conta_id = ?', [v.id, req.conta]);
      await liberar(v.equipamento_id);
      await log(req.user, 'Exclusão', 'Veículos', v.id, v.placa);
    }
    res.json({ ok: true });
  });

  // { imei, modelo } instala ou troca; imei vazio retira
  r.put('/:placa/rastreador', async (req, res) => {
    const v = await exigir(req.params.placa);
    const imei = String(req.body?.imei ?? '').replace(/\s/g, ''), modelo = texto(req.body?.modelo, 60);
    if (!imei) {
      if (v.equipamento_id) {
        await update('veiculos', v.id, { equipamento_id: null });
        await liberar(v.equipamento_id);
        await log(req.user, 'Rastreador retirado', 'Veículos', v.id, v.placa);
      }
      return res.json({ ok: true });
    }
    if (!/^\d{6,20}$/.test(imei)) throw new HttpError(400, 'IMEI inválido: use só os números do rastreador.');
    // O IMEI é único em todo o sistema
    let e = await oneSistema('SELECT id, conta_id, modelo FROM equipamentos WHERE imei = ?', [imei]);
    if (e && e.conta_id !== req.conta) throw new HttpError(409, 'Este IMEI já está cadastrado em outra empresa. Fale com o suporte do MG-TRACK.');
    const outro = e && await one('SELECT v.placa FROM veiculos v WHERE v.equipamento_id = ? AND v.id <> ?', [e.id, v.id]);
    if (outro) throw new HttpError(409, `Este rastreador já está no veículo ${outro.placa}.`);
    if (e) await update('equipamentos', e.id, { status: 'Instalado', ...(modelo ? { modelo } : {}) });
    else {
      e = { id: await insert('equipamentos', { imei, modelo, status: 'Instalado' }) };
      await log(req.user, 'Inclusão', 'Equipamentos', e.id, imei);
    }
    if (v.equipamento_id !== e.id) {
      // A posição e a situação guardadas eram do rastreador antigo
      await update('veiculos', v.id, { equipamento_id: e.id, lat: null, lng: null, velocidade: null, ignicao: null, ultima_posicao: null, ultima_conexao: null });
      await liberar(v.equipamento_id);
      await log(req.user, 'Rastreador instalado', 'Veículos', v.id, `${v.placa} - ${imei}`);
    }
    await traccarSafe('veículo', () => traccar.syncVehicle(v.id));
    res.json({ ok: true });
  });

  // { acao: 'bloquear' | 'desbloquear' }: mesmo caminho do comando feito nas telas do MG-TRACK
  r.post('/:placa/comando', async (req, res) => {
    const comando = { bloquear: 'Bloquear', desbloquear: 'Desbloquear' }[String(req.body?.acao)];
    if (!comando) throw new HttpError(400, 'Comando inválido.');
    const v = await exigir(req.params.placa);
    if (!v.equipamento_id) throw new HttpError(400, `O veículo ${v.placa} está sem rastreador.`);
    const id = await insert('comandos', { veiculo_id: v.id, comando, status: 'Pendente' });
    await hooks.comandos.call(req, await one('SELECT * FROM comandos WHERE id = ?', [id]), true);
    await log(req.user, 'Inclusão', 'Comandos', id, `${comando} ${v.placa}`);
    res.json({ comando: await one('SELECT comando, status, resposta, data_envio em FROM comandos WHERE id = ?', [id]) });
  });

  return r;
}

module.exports = { makeFrota };
