const express = require('express');
const { query, today, nowDate, fmtDate, TODAY } = require('./db');
const { CONN, HORAS } = require('./dashboard');
const { HttpError } = require('./crud');
const contaAsaas = require('./conta-asaas');
// Banco vinculado ao Asaas (src/conta-asaas.js): saldo e extrato vêm do extrato importado; contas pagas e transferências nele não contam de novo
const VINCULADO = col => `${col} IN (SELECT id FROM bancos WHERE integracao IS NOT NULL)`;

// Cada relatório: título, colunas [chave, rótulo, tipo], se usa período e a consulta (async).
// Atenção: as consultas rodam no contexto da conta (tabelas viram CTEs filtradas, ver db.js), então o
// GROUP BY precisa listar todas as colunas não agregadas (GROUP BY v.id sozinho não libera v.placa).
// tipos: text | date | datetime | money | number | bool | km
const like = q => `%${q || ''}%`;
const R2 = x => `ROUND((${x})::numeric, 2)`, R1 = x => `ROUND((${x})::numeric, 1)`;
const HRS = (a, b) => `(EXTRACT(EPOCH FROM (${a} - ${b})) / 3600.0)`;
const PER = col => `${col}::date BETWEEN ?::date AND ?::date`;

const offCols = [['placa','Placa'],['veiculo','Veículo'],['cliente','Cliente'],['telefone','Telefone'],['imei','IMEI'],['ultima_conexao','Última conexão','datetime'],['horas','Horas offline','number'],['previsao','Previsão de reconexão','date'],['tratativa','Última tratativa']];
const offline = cond => ({ q }) => query(`SELECT v.placa, v.marca || ' ' || COALESCE(v.modelo,'') veiculo, p.nome cliente, p.telefone, q.imei,
    v.ultima_conexao, ${R1(HORAS)} horas, (SELECT l.titulo || COALESCE(': ' || l.descricao,'') FROM linha_tempo l WHERE l.veiculo_id = v.id ORDER BY l.id DESC LIMIT 1) tratativa, (SELECT l.previsao_reconexao FROM linha_tempo l WHERE l.veiculo_id = v.id AND l.previsao_reconexao IS NOT NULL ORDER BY l.id DESC LIMIT 1) previsao
    FROM veiculos v LEFT JOIN pessoas p ON p.id = v.pessoa_id LEFT JOIN equipamentos q ON q.id = v.equipamento_id
    WHERE v.status='Ativo' AND ${cond} AND (v.placa ILIKE ? OR COALESCE(p.nome,'') ILIKE ?) ORDER BY v.ultima_conexao DESC NULLS LAST`, [like(q), like(q)]);
const evCols = [['data','Data/hora','datetime'],['placa','Veículo'],['tipo','Evento'],['velocidade','Velocidade','number'],['descricao','Descrição'],['tratado','Tratado','bool']];
const ev = tipos => ({ de, ate, q }) => query(`SELECT e.data, v.placa, e.tipo, e.velocidade, v.limite_velocidade limite, e.descricao, e.tratado, e.tratativa
    FROM eventos e LEFT JOIN veiculos v ON v.id = e.veiculo_id WHERE ${PER('e.data')}
    ${tipos ? `AND e.tipo IN (${tipos.map(() => '?').join(',')})` : ''} AND (COALESCE(v.placa,'') ILIKE ? OR e.tipo ILIKE ?) ORDER BY e.data DESC`,
  [de, ate, ...(tipos || []), like(q), like(q)]);
const logsVeiculos = acoes => ({ de, ate, q }) => query(`SELECT data, acao, detalhes, usuario FROM logs WHERE entidade = 'Veículos'
    ${acoes ? `AND acao IN (${acoes.map(() => '?').join(',')})` : ''} AND ${PER('data')} AND COALESCE(detalhes,'') ILIKE ? ORDER BY data DESC`,
  [...(acoes || []), de, ate, like(q)]);
const saldoAcumulado = (rows, f) => { let s = 0; for (const x of rows) { s += f(x); x.saldo = Math.round(s * 100) / 100; } return rows; };

const REPORTS = {
  'rotas': { title: 'Rotas por ignição', periodo: true,
    cols: [['inicio','Ignição ligada','datetime'],['fim','Ignição desligada','datetime'],['placa','Veículo'],['motorista','Motorista'],['origem','Origem'],['destino','Destino'],['km','Distância','km'],['vel_max','Vel. máx.','number']],
    run: ({ de, ate, q }) => query(`SELECT t.*, v.placa, m.nome motorista FROM viagens t JOIN veiculos v ON v.id = t.veiculo_id LEFT JOIN motoristas m ON m.id = t.motorista_id
      WHERE ${PER('t.inicio')} AND v.placa ILIKE ? ORDER BY t.inicio DESC`, [de, ate, like(q)]) },
  'km-veiculos': { title: 'Percurso e motorista', periodo: true,
    cols: [['placa','Veículo'],['motorista','Motorista'],['viagens','Viagens','number'],['km','Distância','km'],['horas','Horas em movimento','number'],['vel_max','Vel. máx.','number']],
    run: ({ de, ate, q }) => query(`SELECT v.placa, COALESCE(m.nome,'Não identificado') motorista, COUNT(*) viagens, ${R1('SUM(t.km)')} km,
      ${R1(`SUM(${HRS('t.fim', 't.inicio')})`)} horas, MAX(t.vel_max) vel_max FROM viagens t JOIN veiculos v ON v.id = t.veiculo_id
      LEFT JOIN motoristas m ON m.id = t.motorista_id WHERE ${PER('t.inicio')} AND (v.placa ILIKE ? OR COALESCE(m.nome,'') ILIKE ?)
      GROUP BY v.id, v.placa, m.id, m.nome ORDER BY km DESC NULLS LAST`, [de, ate, like(q), like(q)]) },
  'km-dia': { title: 'Estatísticas por veículo', periodo: true,
    cols: [['placa','Veículo'],['cliente','Cliente'],['viagens','Viagens','number'],['km','Distância','km'],['vel_max','Vel. máx.','number'],['vel_media','Vel. média','number'],['paradas','Paradas','number'],['eventos','Eventos','number']],
    run: ({ de, ate, q }) => query(`SELECT v.placa, p.nome cliente, COUNT(t.id) viagens, ${R1('COALESCE(SUM(t.km),0)')} km, MAX(t.vel_max) vel_max, ${R1('AVG(t.vel_media)')} vel_media,
      COALESCE(SUM(t.paradas),0) paradas, (SELECT COUNT(*) FROM eventos e WHERE e.veiculo_id = v.id AND ${PER('e.data')}) eventos
      FROM veiculos v LEFT JOIN pessoas p ON p.id = v.pessoa_id LEFT JOIN viagens t ON t.veiculo_id = v.id AND ${PER('t.inicio')}
      WHERE v.placa ILIKE ? GROUP BY v.id, v.placa, p.nome ORDER BY km DESC`, [de, ate, de, ate, like(q)]) },
  'estatistica-cliente': { title: 'Estatísticas por cliente', periodo: true,
    cols: [['cliente','Cliente'],['modalidade','Modalidade'],['veiculos','Veículos','number'],['online','Online','number'],['km','Km no período','km'],['contratos','Contratos ativos','number'],['mensal','Receita mensal','money']],
    run: ({ de, ate, q }) => query(`SELECT p.nome cliente, p.modalidade,
      (SELECT COUNT(*) FROM veiculos v WHERE v.pessoa_id = p.id) veiculos,
      (SELECT COUNT(*) FROM veiculos v WHERE v.pessoa_id = p.id AND ${CONN} = 'online') online,
      (SELECT ${R1('COALESCE(SUM(t.km),0)')} FROM viagens t JOIN veiculos v ON v.id = t.veiculo_id WHERE v.pessoa_id = p.id AND ${PER('t.inicio')}) km,
      (SELECT COUNT(*) FROM contratos k WHERE k.pessoa_id = p.id AND k.status='Ativo') contratos,
      (SELECT COALESCE(SUM(valor_mensal),0) FROM contratos k WHERE k.pessoa_id = p.id AND k.status='Ativo') mensal
      FROM pessoas p WHERE p.nome ILIKE ? ORDER BY veiculos DESC, p.nome`, [de, ate, like(q)]) },
  'cercas': { title: 'Relatório de cercas', periodo: true, cols: evCols, run: ev(['Entrada em cerca', 'Saída de cerca']) },
  'pontos-ref': { title: 'Relatório de pontos de interesse', periodo: true,
    cols: [['ponto','Ponto de interesse'],['visitas','Visitas','number'],['veiculos','Veículos distintos','number'],['ultima','Última visita','datetime']],
    run: ({ de, ate, q }) => query(`SELECT destino ponto, COUNT(*) visitas, COUNT(DISTINCT veiculo_id) veiculos, MAX(fim) ultima FROM viagens
      WHERE ${PER('inicio')} AND COALESCE(destino,'') ILIKE ? GROUP BY destino ORDER BY visitas DESC`, [de, ate, like(q)]) },
  'velocidade': { title: 'Relatório de excesso de velocidade', periodo: true,
    cols: [['data','Data/hora','datetime'],['placa','Veículo'],['velocidade','Velocidade','number'],['limite','Limite','number'],['descricao','Local / descrição'],['tratado','Tratado','bool']],
    run: ev(['Excesso de velocidade']) },
  'paradas': { title: 'Relatório de paradas', periodo: true,
    cols: [['fim','Data','datetime'],['placa','Veículo'],['destino','Local'],['paradas','Paradas','number'],['tempo_parado_min','Tempo parado (min)','number']],
    run: ({ de, ate, q }) => query(`SELECT t.fim, v.placa, t.destino, t.paradas, t.tempo_parado_min FROM viagens t JOIN veiculos v ON v.id = t.veiculo_id
      WHERE t.paradas > 0 AND ${PER('t.inicio')} AND v.placa ILIKE ? ORDER BY t.fim DESC`, [de, ate, like(q)]) },
  'rotas-poi': { title: 'Relatório de rotas (POI)', periodo: true,
    cols: [['origem','Origem'],['destino','Destino'],['viagens','Viagens','number'],['km_medio','Km médio','km'],['tempo_medio','Tempo médio (min)','number']],
    run: ({ de, ate, q }) => query(`SELECT origem, destino, COUNT(*) viagens, ${R1('AVG(km)')} km_medio, ROUND(AVG(EXTRACT(EPOCH FROM (fim - inicio)) / 60.0)) tempo_medio
      FROM viagens WHERE ${PER('inicio')} AND (COALESCE(origem,'') ILIKE ? OR COALESCE(destino,'') ILIKE ?) GROUP BY origem, destino ORDER BY viagens DESC`, [de, ate, like(q), like(q)]) },
  'vehicle-registration': { title: 'Relatório de cadastro e exclusão de veículos', periodo: true,
    cols: [['data','Data','datetime'],['acao','Ação'],['detalhes','Veículo'],['usuario','Usuário']], run: logsVeiculos(['Inclusão', 'Exclusão']) },
  'combustivel': { title: 'Consumo de combustível', periodo: true,
    cols: [['placa','Veículo'],['abastecimentos','Abastecimentos','number'],['litros','Litros','number'],['valor','Valor','money'],['km','Km rodados','km'],['km_l','Km/L','number'],['custo_km','Custo/km','money']],
    run: ({ de, ate, q }) => query(`SELECT v.placa, COUNT(d.id) abastecimentos, ${R1('SUM(d.litros)')} litros, SUM(d.valor) valor, k.km,
      ${R2('k.km / NULLIF(SUM(d.litros),0)')} km_l, ${R2('SUM(d.valor) / NULLIF(k.km,0)')} custo_km
      FROM despesas d JOIN veiculos v ON v.id = d.veiculo_id
      LEFT JOIN (SELECT veiculo_id, ${R1('SUM(km)')} km FROM viagens WHERE ${PER('inicio')} GROUP BY veiculo_id) k ON k.veiculo_id = v.id
      WHERE d.tipo='Combustível' AND ${PER('d.data')} AND v.placa ILIKE ? GROUP BY v.id, v.placa, k.km ORDER BY valor DESC`, [de, ate, de, ate, like(q)]) },
  'chips-nao-utilizados': { title: 'Chips não utilizados',
    cols: [['iccid','ICCID'],['numero','Linha'],['operadora','Operadora'],['status','Status'],['data_ativacao','Ativação','date']],
    run: ({ q }) => query(`SELECT c.iccid, c.numero, o.nome operadora, c.status, c.data_ativacao FROM chips c LEFT JOIN operadoras o ON o.id = c.operadora_id
      WHERE NOT EXISTS (SELECT 1 FROM equipamentos e WHERE e.chip_id = c.id) AND (c.iccid ILIKE ? OR COALESCE(c.numero,'') ILIKE ?) ORDER BY c.id`, [like(q), like(q)]) },
  'usuario-sem-veiculos': { title: 'Clientes sem veículos',
    cols: [['nome','Cliente'],['cpf_cnpj','CPF/CNPJ'],['modalidade','Modalidade'],['telefone','Telefone'],['status','Status']],
    run: ({ q }) => query(`SELECT nome, cpf_cnpj, modalidade, telefone, status FROM pessoas p WHERE NOT EXISTS (SELECT 1 FROM veiculos v WHERE v.pessoa_id = p.id)
      AND nome ILIKE ? ORDER BY nome`, [like(q)]) },
  'eventos': { title: 'Relatório de eventos', periodo: true, cols: evCols, run: ev(null) },
  'comandos': { title: 'Relatório de comandos', periodo: true,
    cols: [['data_envio','Envio','datetime'],['placa','Veículo'],['comando','Comando'],['parametros','Parâmetros'],['status','Status'],['data_resposta','Resposta','datetime'],['usuario','Usuário']],
    run: ({ de, ate, q }) => query(`SELECT c.*, v.placa FROM comandos c LEFT JOIN veiculos v ON v.id = c.veiculo_id WHERE ${PER('c.data_envio')}
      AND (COALESCE(v.placa,'') ILIKE ? OR c.comando ILIKE ?) ORDER BY c.data_envio DESC`, [de, ate, like(q), like(q)]) },
  'ancora': { title: 'Relatório de âncoras', periodo: true, cols: evCols, run: ev(['Violação de âncora']) },
  'online': { title: 'Veículos online', cols: offCols, run: offline(`${HORAS} <= 0.5`) },
  'offline-1': { title: 'Offline até 24h', cols: offCols, run: offline(`${HORAS} > 0.5 AND ${HORAS} <= 24`) },
  'offline-2': { title: 'Offline até 36h', cols: offCols, run: offline(`${HORAS} > 24 AND ${HORAS} <= 36`) },
  'offline-3': { title: 'Offline há mais de 36h', cols: offCols, run: offline(`(v.ultima_conexao IS NULL OR ${HORAS} > 36)`) },
  'log': { title: 'Relatório de log', periodo: true,
    cols: [['data','Data','datetime'],['usuario','Usuário'],['acao','Ação'],['entidade','Módulo'],['registro_id','Registro','number'],['detalhes','Detalhes']],
    run: ({ de, ate, q }) => query(`SELECT * FROM logs WHERE ${PER('data')} AND (COALESCE(usuario,'') ILIKE ? OR COALESCE(entidade,'') ILIKE ? OR COALESCE(detalhes,'') ILIKE ?)
      ORDER BY id DESC LIMIT 5000`, [de, ate, like(q), like(q), like(q)]) },
  'entrada-saida': { title: 'Relatório de sensores', periodo: true, cols: evCols, run: ev(['Ignição ligada', 'Ignição desligada', 'Bateria violada', 'Botão de pânico', 'Bloqueio', 'Desbloqueio']) },
  'comissao-vendedor': { title: 'Relatório de comissão consultor', periodo: true,
    cols: [['consultor','Consultor'],['contratos','Contratos no período','number'],['mensal','Receita mensal vendida','money'],['pct','Comissão %','number'],['comissao','Comissão calculada','money'],['pendente','Comissões pendentes','money']],
    run: ({ de, ate, q }) => query(`SELECT c.nome consultor, COUNT(k.id) contratos, COALESCE(SUM(k.valor_mensal),0) mensal, c.comissao_pct pct,
      ${R2('COALESCE(SUM(k.valor_mensal),0) * COALESCE(c.comissao_pct,0) / 100')} comissao,
      (SELECT COALESCE(SUM(valor),0) FROM comissoes m WHERE m.consultor_id = c.id AND m.status='Pendente') pendente
      FROM consultores c LEFT JOIN contratos k ON k.consultor_id = c.id AND ${PER('k.data_inicio')} WHERE c.nome ILIKE ? GROUP BY c.id, c.nome, c.comissao_pct ORDER BY mensal DESC`, [de, ate, like(q)]) },
  'jornada-motorista': { title: 'Relatório jornada de motorista', periodo: true,
    cols: [['dia','Dia','date'],['motorista','Motorista'],['inicio','Início da jornada','datetime'],['fim','Fim da jornada','datetime'],['direcao','Horas de direção','number'],['km','Km','km'],['alerta','Situação']],
    run: ({ de, ate, q }) => query(`SELECT t.inicio::date dia, m.nome motorista, MIN(t.inicio) inicio, MAX(t.fim) fim,
      ${R2(`SUM(${HRS('t.fim', 't.inicio')})`)} direcao, ${R1('SUM(t.km)')} km,
      CASE WHEN SUM(${HRS('t.fim', 't.inicio')}) > 10 THEN 'Excedeu 10h' ELSE 'Regular' END alerta
      FROM viagens t JOIN motoristas m ON m.id = t.motorista_id WHERE ${PER('t.inicio')} AND m.nome ILIKE ?
      GROUP BY 1, m.id, m.nome ORDER BY 1 DESC, motorista`, [de, ate, like(q)]) },
  'tratativas': { title: 'Relatório de tratativas', periodo: true,
    cols: [['data','Data/hora','datetime'],['cliente','Cliente'],['usuario','Usuário'],['placa','Veículo'],['tipo','Tipo / evento'],['tratativa','Tratativa'],['previsao','Previsão de reconexão','date']],
    run: ({ de, ate, q }) => query(`SELECT * FROM (
        SELECT e.data, p.nome cliente, NULL::text usuario, v.placa, e.tipo, e.tratativa, NULL::date previsao FROM eventos e LEFT JOIN veiculos v ON v.id = e.veiculo_id LEFT JOIN pessoas p ON p.id = v.pessoa_id
          WHERE e.tratado = 1 AND ${PER('e.data')}
        UNION ALL SELECT l.data, p.nome, l.criado_por, v.placa, l.tipo, l.titulo || COALESCE(': ' || l.descricao,''), l.previsao_reconexao FROM linha_tempo l LEFT JOIN veiculos v ON v.id = l.veiculo_id
          LEFT JOIN pessoas p ON p.id = l.pessoa_id WHERE ${PER('l.data')}
      ) x WHERE COALESCE(placa,'') ILIKE ? OR COALESCE(tratativa,'') ILIKE ? OR COALESCE(cliente,'') ILIKE ? ORDER BY data DESC`, [de, ate, de, ate, like(q), like(q), like(q)]) },
  'historico-destinatarios': { title: 'Histórico de notificações a destinatários', periodo: true,
    cols: [['data','Data','datetime'],['canal','Canal'],['destinatario','Destinatário'],['mensagem','Mensagem'],['status','Status']],
    run: ({ de, ate, q }) => query(`SELECT * FROM mensagens WHERE ${PER('data')} AND (destinatario ILIKE ? OR COALESCE(mensagem,'') ILIKE ?) ORDER BY data DESC`, [de, ate, like(q), like(q)]) },

  // Financeiro / contratos
  'clientes-sem-financeiro': { title: 'Clientes sem financeiro',
    cols: [['nome','Cliente'],['modalidade','Modalidade'],['veiculos','Veículos','number'],['telefone','Telefone'],['status','Status']],
    run: ({ q }) => query(`SELECT p.nome, p.modalidade, (SELECT COUNT(*) FROM veiculos v WHERE v.pessoa_id = p.id) veiculos, p.telefone, p.status FROM pessoas p
      WHERE p.status='Ativo' AND NOT EXISTS (SELECT 1 FROM contas_receber r WHERE r.pessoa_id = p.id AND r.status != 'Cancelado') AND p.nome ILIKE ? ORDER BY p.nome`, [like(q)]) },
  'veiculos-sem-financeiro': { title: 'Veículos sem financeiro',
    cols: [['placa','Placa'],['veiculo','Veículo'],['cliente','Cliente'],['ultima_conexao','Última conexão','datetime']],
    run: ({ q }) => query(`SELECT v.placa, v.marca || ' ' || COALESCE(v.modelo,'') veiculo, p.nome cliente, v.ultima_conexao FROM veiculos v LEFT JOIN pessoas p ON p.id = v.pessoa_id
      WHERE v.status='Ativo' AND NOT EXISTS (SELECT 1 FROM contratos k WHERE k.pessoa_id = v.pessoa_id AND k.status='Ativo') AND (v.placa ILIKE ? OR COALESCE(p.nome,'') ILIKE ?)
      ORDER BY v.placa`, [like(q), like(q)]) },
  'inadimplentes': { title: 'Relatório de inadimplentes',
    cols: [['cliente','Cliente'],['cpf_cnpj','CPF/CNPJ'],['veiculos','Veículos','number'],['telefone','Telefone'],['qtd','Títulos vencidos','number'],['total','Valor em aberto','money'],['desde','Vencido desde','date'],['dias','Dias de atraso','number']],
    run: ({ q }) => query(`SELECT p.nome cliente, p.cpf_cnpj, (SELECT COUNT(*) FROM veiculos v WHERE v.pessoa_id = p.id) veiculos, p.telefone, COUNT(r.id) qtd, SUM(r.valor) total, MIN(r.vencimento) desde,
      ${TODAY} - MIN(r.vencimento) dias FROM contas_receber r JOIN pessoas p ON p.id = r.pessoa_id
      WHERE r.status='Aberto' AND r.vencimento < ${TODAY} AND p.nome ILIKE ? GROUP BY p.id, p.nome, p.cpf_cnpj, p.telefone ORDER BY total DESC`, [like(q)]) },
  // Só lista: o bloqueio é enviado por um operador, que confere se o veículo está parado em local seguro
  'bloquear-inadimplentes': { title: 'Veículos a bloquear por inadimplência',
    cols: [['placa','Veículo'],['cliente','Cliente'],['telefone','Telefone'],['desde','Vencido desde','date'],['dias','Dias de atraso','number'],['limite','Limite (dias)','number'],['velocidade','Velocidade','number'],['ultima_conexao','Última conexão','datetime']],
    run: ({ q }) => query(`SELECT v.placa, p.nome cliente, p.telefone, d.desde, ${TODAY} - d.desde dias, COALESCE(p.bloqueio_dias,0) limite, v.velocidade, v.ultima_conexao
      FROM veiculos v LEFT JOIN grupos_veiculo g ON g.id = v.grupo_id AND g.bloquear_inadimplente = 1 JOIN pessoas p ON p.id = CASE WHEN g.dono_id IS NOT NULL THEN g.dono_id ELSE v.pessoa_id END
      JOIN (SELECT pessoa_id, MIN(vencimento) desde FROM contas_receber WHERE status = 'Aberto' AND vencimento < ${TODAY} GROUP BY 1) d ON d.pessoa_id = p.id
      WHERE v.status = 'Ativo' AND COALESCE(v.bloqueado,0) = 0 AND (p.habilitar_bloqueio = 1 OR g.id IS NOT NULL) AND ${TODAY} - d.desde >= COALESCE(p.bloqueio_dias,0)
      AND (v.placa ILIKE ? OR p.nome ILIKE ?) ORDER BY dias DESC`, [like(q), like(q)]) },
  'saldo-bancos': { title: 'Saldo dos bancos',
    cols: [['nome','Banco'],['agencia','Agência'],['conta','Conta'],['inicial','Saldo inicial','money'],['entradas','Recebimentos','money'],['saidas','Pagamentos','money'],['transf','Transferências','money'],['saldo','Saldo calculado','money'],['origem','Origem do saldo']],
    run: async ({ q }) => {
      await contaAsaas.sincronizarTodos();
      return (await query(`SELECT b.nome, b.agencia, b.conta, COALESCE(b.saldo_inicial,0) inicial, b.integracao, b.saldo_real_em, b.sinc_erro,
          CASE WHEN b.integracao IS NOT NULL THEN (SELECT COALESCE(SUM(valor),0) FROM movimentos_banco WHERE banco_id = b.id AND valor > 0)
            ELSE (SELECT COALESCE(SUM(COALESCE(valor_pago,valor)),0) FROM contas_receber WHERE banco_id = b.id AND status='Pago') END entradas,
          CASE WHEN b.integracao IS NOT NULL THEN (SELECT COALESCE(-SUM(valor),0) FROM movimentos_banco WHERE banco_id = b.id AND valor < 0)
            ELSE (SELECT COALESCE(SUM(COALESCE(valor_pago,valor)),0) FROM contas_pagar WHERE banco_id = b.id AND status='Pago') END saidas,
          CASE WHEN b.integracao IS NOT NULL THEN 0
            ELSE (SELECT COALESCE(SUM(CASE WHEN destino_id = b.id THEN valor ELSE -valor END),0) FROM transferencias_banco WHERE b.id IN (origem_id, destino_id)) END transf
        FROM bancos b WHERE b.nome ILIKE ? ORDER BY b.nome`, [like(q)])).map(({ integracao, saldo_real_em, sinc_erro, ...b }) => ({ ...b,
        saldo: Math.round((b.inicial + b.entradas - b.saidas + b.transf) * 100) / 100,
        origem: !integracao ? 'Lançamentos' : sinc_erro ? `Asaas (erro: ${sinc_erro})`
          : `Asaas${saldo_real_em ? ', atualizado em ' + String(saldo_real_em).slice(0, 16).replace(/^(\d{4})-(\d{2})-(\d{2})/, '$3/$2/$1') : ''}` }));
    } },
  'planilha-receber': { title: 'Planilha de contas a receber (cliente × mês, no ano da data final)', periodo: true,
    cols: [['cliente','Cliente'], ...['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'].map((m, i) => ['m' + (i + 1), m, 'money']), ['total','Total','money']],
    run: ({ ate, q }) => query(`SELECT COALESCE(p.nome,'Sem cliente') cliente, ${Array.from({ length: 12 }, (_, i) => `SUM(CASE WHEN EXTRACT(MONTH FROM r.vencimento) = ${i + 1} THEN r.valor ELSE 0 END) m${i + 1}`).join(', ')}, SUM(r.valor) total
      FROM contas_receber r LEFT JOIN pessoas p ON p.id = r.pessoa_id WHERE r.status <> 'Cancelado' AND EXTRACT(YEAR FROM r.vencimento) = ?::int AND COALESCE(p.nome,'') ILIKE ? GROUP BY p.id, p.nome ORDER BY 1`, [ate.slice(0, 4), like(q)]) },
  'estoque-saldo': { title: 'Saldo de itens por estoque',
    cols: [['estoque','Estoque'],['item','Item'],['categoria','Categoria'],['disponivel','Disponível','number'],['transito','Saindo em trânsito','number'],['minimo','Mínimo','number'],['custo','Custo médio','money'],['valor','Valor em estoque','money'],['situacao','Situação']],
    run: ({ q }) => query(`SELECT e.nome estoque, i.nome item, c.nome categoria, SUM(m.qtd_saldo) disponivel,
        (SELECT COALESCE(SUM(t.quantidade),0) FROM transferencias_item t WHERE t.item_id = i.id AND t.origem_id = e.id AND t.status = 'Pendente') transito,
        i.minimo, i.custo_medio custo, ${R2('SUM(m.qtd_saldo) * COALESCE(i.custo_medio,0)')} valor,
        CASE WHEN SUM(m.qtd_saldo) <= 0 THEN 'Zerado' WHEN SUM(m.qtd_saldo) < COALESCE(i.minimo,0) THEN 'Abaixo do mínimo' ELSE 'Regular' END situacao
      FROM movimentos_estoque m JOIN itens_estoque i ON i.id = m.item_id JOIN estoques e ON e.id = m.estoque_id LEFT JOIN categorias_item c ON c.id = i.categoria_id
      WHERE i.nome ILIKE ? OR e.nome ILIKE ? GROUP BY e.id, e.nome, i.id, i.nome, c.nome, i.minimo, i.custo_medio ORDER BY 1, 2`, [like(q), like(q)]) },
  'estoque-consumo': { title: 'Consumo de itens em OS', periodo: true,
    cols: [['os','OS'],['item','Item'],['quantidade','Quantidade','number'],['custo','Custo médio','money'],['valor','Valor','money']],
    run: ({ de, ate, q }) => query(`SELECT o.numero os, i.nome item, -SUM(m.qtd_saldo) quantidade, ${R2('AVG(COALESCE(m.custo_unitario,0))')} custo, ${R2('-SUM(m.qtd_saldo * COALESCE(m.custo_unitario,0))')} valor
      FROM movimentos_estoque m JOIN itens_estoque i ON i.id = m.item_id LEFT JOIN ordens_servico o ON o.id = m.ordem_id
      WHERE m.tipo IN ('Consumo OS','Estorno OS') AND ${PER('m.data')} AND (i.nome ILIKE ? OR COALESCE(o.numero,'') ILIKE ?) GROUP BY o.id, o.numero, i.id, i.nome ORDER BY o.id DESC`, [de, ate, like(q), like(q)]) },
  'estoque-responsaveis': { title: 'Itens em mãos de responsáveis',
    cols: [['pessoa','Responsável'],['item','Item'],['series','Séries entregues'],['quantidade','Em mãos','number'],['ultima','Última entrega','datetime']],
    run: ({ q }) => query(`SELECT * FROM (SELECT p.nome pessoa, i.nome item, string_agg(DISTINCT CASE WHEN m.tipo = 'Entrega a responsável' THEN m.serie END, ', ') series,
        SUM(CASE WHEN m.tipo = 'Entrega a responsável' THEN m.quantidade ELSE -m.quantidade END) quantidade, MAX(CASE WHEN m.tipo = 'Entrega a responsável' THEN m.data END) ultima
      FROM movimentos_estoque m JOIN pessoas p ON p.id = m.responsavel_id JOIN itens_estoque i ON i.id = m.item_id
      WHERE m.tipo IN ('Entrega a responsável','Devolução de responsável','Baixa por extravio') AND p.nome ILIKE ? GROUP BY p.id, p.nome, i.id, i.nome) x WHERE quantidade > 0 ORDER BY 1, 2`, [like(q)]) },
  'faturamento': { title: 'Relatório de faturamento', periodo: true,
    cols: [['mes','Mês'],['titulos','Títulos','number'],['faturado','Faturado','money'],['recebido','Recebido','money'],['aberto','Em aberto','money']],
    run: ({ de, ate }) => query(`SELECT to_char(vencimento,'MM/YYYY') mes, COUNT(*) titulos, SUM(valor) faturado,
      SUM(CASE WHEN status='Pago' THEN COALESCE(valor_pago,valor) ELSE 0 END) recebido, SUM(CASE WHEN status='Aberto' THEN valor ELSE 0 END) aberto
      FROM contas_receber WHERE status != 'Cancelado' AND ${PER('vencimento')} GROUP BY 1, to_char(vencimento,'YYYY-MM') ORDER BY to_char(vencimento,'YYYY-MM')`, [de, ate]) },
  'vendas': { title: 'Relatório de vendas', periodo: true,
    cols: [['data_inicio','Data','date'],['numero','Contrato'],['cliente','Cliente'],['servico','Serviço'],['consultor','Consultor'],['modalidade','Modalidade'],['valor_mensal','Mensalidade','money']],
    run: ({ de, ate, q }) => query(`SELECT k.data_inicio, k.numero, p.nome cliente, s.nome servico, c.nome consultor, k.modalidade, k.valor_mensal FROM contratos k
      LEFT JOIN pessoas p ON p.id = k.pessoa_id LEFT JOIN servicos s ON s.id = k.servico_id LEFT JOIN consultores c ON c.id = k.consultor_id
      WHERE ${PER('k.data_inicio')} AND (COALESCE(p.nome,'') ILIKE ? OR COALESCE(c.nome,'') ILIKE ?) ORDER BY k.data_inicio DESC`, [de, ate, like(q), like(q)]) },
  'resumo': { title: 'Resumo financeiro', periodo: true,
    cols: [['tipo','Tipo'],['categoria','Categoria'],['previsto','Previsto','money'],['realizado','Realizado','money'],['pendente','Pendente','money']],
    run: ({ de, ate }) => query(`SELECT * FROM (
        SELECT 'Receita' tipo, COALESCE(c.nome,'Sem categoria') categoria, SUM(r.valor) previsto,
          SUM(CASE WHEN r.status='Pago' THEN COALESCE(r.valor_pago,r.valor) ELSE 0 END) realizado, SUM(CASE WHEN r.status='Aberto' THEN r.valor ELSE 0 END) pendente
          FROM contas_receber r LEFT JOIN categorias_financeiras c ON c.id = r.categoria_id WHERE r.status!='Cancelado' AND ${PER('r.vencimento')} GROUP BY 2
        UNION ALL SELECT 'Despesa', COALESCE(c.nome,'Sem categoria'), SUM(r.valor), SUM(CASE WHEN r.status='Pago' THEN COALESCE(r.valor_pago,r.valor) ELSE 0 END),
          SUM(CASE WHEN r.status='Aberto' THEN r.valor ELSE 0 END)
          FROM contas_pagar r LEFT JOIN categorias_financeiras c ON c.id = r.categoria_id WHERE r.status!='Cancelado' AND ${PER('r.vencimento')} GROUP BY 2
      ) x ORDER BY tipo DESC, previsto DESC`, [de, ate, de, ate]) },
  'extrato': { title: 'Extrato bancário', periodo: true,
    cols: [['data','Data','date'],['banco','Banco'],['descricao','Descrição'],['entrada','Entrada','money'],['saida','Saída','money'],['saldo','Saldo','money']],
    run: async ({ de, ate, q }) => {
      await contaAsaas.sincronizarTodos();
      const linhas = await query(`SELECT * FROM (
        SELECT r.data_pagamento data, b.nome banco, r.descricao, COALESCE(r.valor_pago,r.valor) entrada, 0::double precision saida, NULL tipo FROM contas_receber r LEFT JOIN bancos b ON b.id = r.banco_id
          WHERE r.status='Pago' AND ${PER('r.data_pagamento')} AND COALESCE(b.nome,'') ILIKE ? AND NOT COALESCE(${VINCULADO('r.banco_id')}, FALSE)
        UNION ALL SELECT p.data_pagamento, b.nome, p.descricao, 0, COALESCE(p.valor_pago,p.valor), NULL FROM contas_pagar p LEFT JOIN bancos b ON b.id = p.banco_id
          WHERE p.status='Pago' AND ${PER('p.data_pagamento')} AND COALESCE(b.nome,'') ILIKE ? AND NOT COALESCE(${VINCULADO('p.banco_id')}, FALSE)
        UNION ALL SELECT t.data, b.nome, 'Transferência enviada ' || COALESCE(t.descricao,''), 0, t.valor, NULL FROM transferencias_banco t JOIN bancos b ON b.id = t.origem_id
          WHERE ${PER('t.data')} AND b.nome ILIKE ? AND b.integracao IS NULL
        UNION ALL SELECT t.data, b.nome, 'Transferência recebida ' || COALESCE(t.descricao,''), t.valor, 0, NULL FROM transferencias_banco t JOIN bancos b ON b.id = t.destino_id
          WHERE ${PER('t.data')} AND b.nome ILIKE ? AND b.integracao IS NULL
        UNION ALL SELECT m.data, b.nome, m.descricao, GREATEST(m.valor,0)::double precision, GREATEST(-m.valor,0)::double precision, m.tipo FROM movimentos_banco m JOIN bancos b ON b.id = m.banco_id
          WHERE ${PER('m.data')} AND b.nome ILIKE ? AND b.integracao IS NOT NULL
        ) x ORDER BY data`, [de, ate, like(q), de, ate, like(q), de, ate, like(q), de, ate, like(q), de, ate, like(q)]);
      // Lançamento do Asaas: "Asaas · tipo — descrição"
      for (const l of linhas) { if (l.tipo) { const n = contaAsaas.nomeTipo(l.tipo); l.descricao = `Asaas · ${n}${l.descricao && l.descricao !== n ? ' — ' + l.descricao : ''}`; } delete l.tipo; }
      return saldoAcumulado(linhas, x => x.entrada - x.saida);
    } },
  'fluxo-caixa': { title: 'Fluxo de caixa', periodo: true,
    cols: [['data','Data','date'],['entradas_prev','Entradas previstas','money'],['saidas_prev','Saídas previstas','money'],['entradas','Entradas realizadas','money'],['saidas','Saídas realizadas','money'],['saldo','Saldo acumulado','money']],
    run: async ({ de, ate }) => saldoAcumulado(await query(`SELECT data, SUM(ep) entradas_prev, SUM(sp) saidas_prev, SUM(er) entradas, SUM(sr) saidas FROM (
          SELECT vencimento data, valor ep, 0::double precision sp, 0::double precision er, 0::double precision sr FROM contas_receber WHERE status='Aberto' AND ${PER('vencimento')}
          UNION ALL SELECT data_pagamento, 0, 0, COALESCE(valor_pago,valor), 0 FROM contas_receber WHERE status='Pago' AND ${PER('data_pagamento')}
          UNION ALL SELECT vencimento, 0, valor, 0, 0 FROM contas_pagar WHERE status='Aberto' AND ${PER('vencimento')}
          UNION ALL SELECT data_pagamento, 0, 0, 0, COALESCE(valor_pago,valor) FROM contas_pagar WHERE status='Pago' AND ${PER('data_pagamento')}
        ) x GROUP BY data ORDER BY data`, [de, ate, de, ate, de, ate, de, ate]),
      x => x.entradas_prev - x.saidas_prev + x.entradas - x.saidas) },
  'proximos-vencer': { title: 'Contratos próximos a vencer (60 dias)',
    cols: [['numero','Contrato'],['cliente','Cliente'],['telefone','Telefone'],['data_fim','Fim','date'],['dias','Dias restantes','number'],['valor_mensal','Mensalidade','money']],
    run: ({ q }) => query(`SELECT k.numero, p.nome cliente, p.telefone, k.data_fim, k.data_fim - ${TODAY} dias, k.valor_mensal
      FROM contratos k LEFT JOIN pessoas p ON p.id = k.pessoa_id WHERE k.status='Ativo' AND k.data_fim BETWEEN ${TODAY} AND ${TODAY} + 60
      AND (k.numero ILIKE ? OR COALESCE(p.nome,'') ILIKE ?) ORDER BY k.data_fim`, [like(q), like(q)]) },
  'contratos-30-dias': { title: 'Contratos vencendo em 30 dias',
    cols: [['numero','Contrato'],['cliente','Cliente'],['telefone','Telefone'],['data_fim','Fim','date'],['dias','Dias restantes','number'],['valor_mensal','Mensalidade','money']],
    run: ({ q }) => query(`SELECT k.numero, p.nome cliente, p.telefone, k.data_fim, k.data_fim - ${TODAY} dias, k.valor_mensal
      FROM contratos k LEFT JOIN pessoas p ON p.id = k.pessoa_id WHERE k.status='Ativo' AND k.data_fim BETWEEN ${TODAY} AND ${TODAY} + 30
      AND (k.numero ILIKE ? OR COALESCE(p.nome,'') ILIKE ?) ORDER BY k.data_fim`, [like(q), like(q)]) },
  'proximas-a-vencer': { title: 'Planilha de contas a receber (próximos 30 dias)',
    cols: [['vencimento','Vencimento','date'],['cliente','Cliente'],['telefone','Telefone'],['descricao','Descrição'],['valor','Valor','money']],
    run: ({ q }) => query(`SELECT r.vencimento, p.nome cliente, p.telefone, r.descricao, r.valor FROM contas_receber r LEFT JOIN pessoas p ON p.id = r.pessoa_id
      WHERE r.status='Aberto' AND r.vencimento BETWEEN ${TODAY} AND ${TODAY} + 30 AND (r.descricao ILIKE ? OR COALESCE(p.nome,'') ILIKE ?) ORDER BY r.vencimento`, [like(q), like(q)]) },
  'nota-faturada': { title: 'Relatório de notas faturadas', periodo: true,
    cols: [['numero','Número'],['data_emissao','Emissão','date'],['tomador','Tomador'],['empresa','Emissora'],['valor','Valor','money'],['iss','ISS estimado','money']],
    run: ({ de, ate, q }) => query(`SELECT n.numero, n.data_emissao, p.nome tomador, e.razao_social empresa, n.valor, ${R2('n.valor * COALESCE(s.aliquota_iss,0) / 100')} iss
      FROM notas_fiscais n LEFT JOIN pessoas p ON p.id = n.pessoa_id LEFT JOIN empresas e ON e.id = n.empresa_id LEFT JOIN servicos_nfs s ON s.id = n.servico_nfs_id
      WHERE n.status='Emitida' AND ${PER('n.data_emissao')} AND COALESCE(p.nome,'') ILIKE ? ORDER BY n.data_emissao DESC`, [de, ate, like(q)]) },

  // Atendimentos / assistência / manutenção / sinistros
  'produtividade': { title: 'Relatório de produtividade', periodo: true,
    cols: [['usuario','Usuário'],['abertos','Atendimentos','number'],['resolvidos','Resolvidos','number'],['taxa','% resolvidos','number'],['tempo_medio','Tempo médio (h)','number']],
    run: ({ de, ate }) => query(`SELECT COALESCE(u.nome,'Sem responsável') usuario, COUNT(*) abertos, COUNT(*) FILTER (WHERE a.status IN ('Resolvido','Fechado')) resolvidos,
      ${R1(`100.0 * COUNT(*) FILTER (WHERE a.status IN ('Resolvido','Fechado')) / COUNT(*)`)} taxa,
      ${R1(`AVG(CASE WHEN a.data_fechamento IS NOT NULL THEN ${HRS('a.data_fechamento', 'a.data_abertura')} END)`)} tempo_medio
      FROM atendimentos a LEFT JOIN usuarios u ON u.id = a.responsavel_id WHERE ${PER('a.data_abertura')} GROUP BY 1 ORDER BY abertos DESC`, [de, ate]) },
  'nps': { title: 'Atendimentos (NPS)', periodo: true,
    cols: [['protocolo','Protocolo'],['data_abertura','Data','datetime'],['cliente','Cliente'],['assunto','Assunto'],['nota_nps','Nota','number'],['classificacao','Classificação']],
    run: ({ de, ate, q }) => query(`SELECT a.protocolo, a.data_abertura, p.nome cliente, a.assunto, a.nota_nps,
      CASE WHEN a.nota_nps >= 9 THEN 'Promotor' WHEN a.nota_nps >= 7 THEN 'Neutro' ELSE 'Detrator' END classificacao
      FROM atendimentos a LEFT JOIN pessoas p ON p.id = a.pessoa_id WHERE a.nota_nps IS NOT NULL AND ${PER('a.data_abertura')}
      AND (COALESCE(p.nome,'') ILIKE ? OR a.assunto ILIKE ?) ORDER BY a.data_abertura DESC`, [de, ate, like(q), like(q)]) },
  'historico-assistencias': { title: 'Histórico de inclusões em assistência', periodo: true,
    cols: [['data','Data','datetime'],['acao','Ação'],['detalhes','Veículo'],['usuario','Usuário']], run: logsVeiculos(null) },
  'veiculos-assistencia': { title: 'Veículos com assistência',
    cols: [['placa','Placa'],['veiculo','Veículo'],['cliente','Cliente'],['plano','Plano'],['valor_mensal','Mensalidade','money']],
    run: ({ q }) => query(`SELECT v.placa, v.marca || ' ' || COALESCE(v.modelo,'') veiculo, p.nome cliente, a.nome plano, a.valor_mensal FROM veiculos v
      JOIN planos_assistencia a ON a.id = v.plano_assistencia_id LEFT JOIN pessoas p ON p.id = v.pessoa_id WHERE v.placa ILIKE ? OR COALESCE(p.nome,'') ILIKE ? ORDER BY v.placa`, [like(q), like(q)]) },
  'plano-manutencao': { title: 'Relatório de plano de manutenção',
    cols: [['plano','Plano'],['placa','Veículo'],['tipo','Tipo'],['km_atual','Km atual','km'],['proximo_km','Próximo km','km'],['proxima_data','Próxima data','date'],['situacao','Situação']],
    run: ({ q }) => query(`SELECT m.nome plano, v.placa, m.tipo, v.odometro km_atual, m.ultimo_km + m.intervalo_km proximo_km,
      m.ultima_data + m.intervalo_dias::int proxima_data,
      CASE WHEN (m.intervalo_km IS NOT NULL AND v.odometro >= m.ultimo_km + m.intervalo_km) OR (m.intervalo_dias IS NOT NULL AND m.ultima_data + m.intervalo_dias::int < ${TODAY}) THEN 'Vencido'
           WHEN (m.intervalo_km IS NOT NULL AND v.odometro >= m.ultimo_km + m.intervalo_km * 0.9) THEN 'Próximo' ELSE 'Em dia' END situacao
      FROM planos_manutencao m LEFT JOIN veiculos v ON v.id = m.veiculo_id WHERE COALESCE(v.placa,'') ILIKE ? OR m.nome ILIKE ? ORDER BY situacao DESC`, [like(q), like(q)]) },
  'sinistros-criados': { title: 'Relatório de sinistros', periodo: true,
    cols: [['protocolo','Protocolo'],['data','Data','datetime'],['placa','Veículo'],['tipo','Tipo'],['categoria','Categoria'],['local','Local'],['status','Status']],
    run: ({ de, ate, q }) => query(`SELECT s.protocolo, s.data, v.placa, t.nome tipo, c.nome categoria, s."local", s.status FROM sinistros s LEFT JOIN veiculos v ON v.id = s.veiculo_id
      LEFT JOIN tipos_sinistro t ON t.id = s.tipo_id LEFT JOIN categorias_ocorrencia c ON c.id = s.categoria_id
      WHERE ${PER('s.data')} AND (COALESCE(v.placa,'') ILIKE ? OR COALESCE(s."local",'') ILIKE ?) ORDER BY s.data DESC`, [de, ate, like(q), like(q)]) },
};

function makeReports() {
  const r = express.Router();
  r.get('/reports', (req, res) => res.json(Object.fromEntries(Object.entries(REPORTS).map(([k, v]) => [k, { title: v.title, cols: v.cols, periodo: !!v.periodo }]))));
  r.get('/reports/:key', async (req, res) => {
    const rep = Object.hasOwn(REPORTS, req.params.key) ? REPORTS[req.params.key] : null;
    if (!rep) throw new HttpError(404, 'Relatório não encontrado');
    const valid = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
    const d = nowDate();
    const de = valid(req.query.de) ? req.query.de : fmtDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 30));
    const ate = valid(req.query.ate) ? req.query.ate : today();
    const rows = await rep.run({ de, ate, q: String(req.query.q || '') });
    res.json({ title: rep.title, cols: rep.cols, periodo: !!rep.periodo, de, ate, rows });
  });
  return r;
}

module.exports = { makeReports, REPORTS };
