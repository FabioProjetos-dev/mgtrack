# MG-TRACK — Rastreamento Veicular e Gestão

Sistema web construído a partir de [mg-track-sistema.md](mg-track-sistema.md): mesmo menu, rotas e módulos.
O visual segue o modelo do Gestão Locadora: menu preto com destaque vermelho, fundo cinza-claro e cartões brancos (`public/css/app.css`).
Hospedagem na **Vercel** com banco **PostgreSQL** (Neon ou Supabase). O banco começa **vazio**: só são criados o usuário administrador e as 5 categorias de OS do sistema atual.

O MG-TRACK é **vendido como serviço** (mesma lógica de revenda do Gestão Locadora): qualquer empresa cria a conta pelo site,
usa grátis por alguns dias e depois paga a assinatura com Pix. Cada empresa só enxerga os próprios dados.

| Página | Endereço |
|---|---|
| Site (landing page) | `/` |
| Cadastro com teste grátis | `/cadastro.html` |
| Planos e pagamento Pix | `/planos.html` |
| Termo de Uso | `/termos.html` |
| Sistema (login) | `/app.html` |
| Portal do cliente da empresa | `/cliente.html` |

## Publicar na Vercel + Neon

1. Em [vercel.com](https://vercel.com), entre com o GitHub e clique em **Add New → Project**. Importe o repositório `FabioProjetos-dev/mgtrack`. Em *Framework Preset*, deixe **Other**. **Ainda não faça o deploy.**
2. Em **Environment Variables**, adicione:
   - `ADMIN_PASSWORD`: senha do administrador (login `admin`, ou o que você definir em `ADMIN_LOGIN`).
   - `INTEGRATION_TOKEN`: um token longo e aleatório para a API dos rastreadores (opcional).
   - `APP_URL`: endereço de produção (ex.: `https://mgtrack.vercel.app`), usado nos links de assinatura de contrato pelo celular (opcional).
3. Clique em **Deploy**.
4. No projeto, abra a aba **Storage → Create Database → Neon (Postgres)**. Escolha a região **São Paulo (sa-east-1)** e conecte ao projeto. A Vercel cria a variável `DATABASE_URL` sozinha.
5. Vá em **Deployments → ⋯ → Redeploy** para que o app passe a usar o banco.
6. Acesse o link do projeto e entre com `admin` e a senha definida. As tabelas são criadas no primeiro acesso.
7. Troque a senha em **Minha Conta**.

**Usando Supabase em vez de Neon:** em Supabase → *Project Settings → Database → Connection string*, copie a string do **Transaction pooler** (porta 6543). Na Vercel, cadastre-a como `DATABASE_URL`.

> As variáveis `ADMIN_LOGIN` e `ADMIN_PASSWORD` só valem na **primeira** inicialização, enquanto o banco ainda não tem usuários.

## Dashboard de Gestão

Abre com a **central de operações** (`public/js/operacao.js`, dados de `/api/dashboard/operacao`, atualizados a cada 30 segundos):
indicadores, gráficos de pizza, alertas não tratados, rastreadores online por operadora e por modelo, tabela de rastreadores com detalhe e comandos,
ordens de serviço do dia, clientes (mensalidade, atraso e saúde dos equipamentos) e ativações x cancelamentos de contratos.
Depois vêm vendas, aniversariantes, ordens de serviço por mês e saúde dos equipamentos.

## Integração com a Gestão Locadora (LeandroLoc)

No **Dashboard de Gestão**, o interruptor **MG-TRACK | Gestão Locadora** troca o rastreamento pelo próprio sistema da locadora, aberto dentro do MG-TRACK. Lá se cria, altera e exclui tudo (veículos, clientes, contratos, financeiro, manutenções), como no site da locadora. Cada pessoa entra com o **próprio usuário da Gestão Locadora** e valem as permissões dela; o login fica salvo no navegador. O botão **Abrir em nova aba** abre o mesmo sistema fora do MG-TRACK.

1. **Gestor**: em **Configurações**, informe o **Endereço da Gestão Locadora** (ex.: `https://www.gestaolocadora.com.br`). No painel da plataforma da locadora, informe o endereço do MG-TRACK.
2. **Empresa, para ligar o rastreamento** (km e aba Rastreamento de lá): na Gestão Locadora, em **Configurações → Rastreamento — MG-TRACK**, gere a chave. No MG-TRACK, escolha **Gestão Locadora** no dashboard, clique em **Colar a chave** e cole. A chave não é preciso para usar o sistema da locadora aqui dentro.
3. **Gestor, para cuidar da plataforma da locadora**: o mesmo interruptor aparece em **Empresas clientes** e abre o painel da plataforma (empresas, planos, pagamentos) com o login do dono.

A Gestão Locadora só aceita ser aberta dentro dos endereços do MG-TRACK listados no `frame-ancestors` dela (`server.js` e `vercel.json` do LeandroLoc: `sistema.mgtrack.com.br`, `www.gestaolocadora.com.br`, `mgtrack.vercel.app`, `mgtrack-fabio-s-dev1.vercel.app` e o beta `mgtrack-git-beta-fabio-s-dev1.vercel.app`). Domínio novo do MG-TRACK: inclua lá também, senão a janela fica em branco.

O LeandroLoc busca em `GET /api/integracao/leandroloc/veiculos` os km dos veículos, ligados pela placa, para os contratos e avisos por km. Os km são a distância total calculada pelo Traccar (`totalDistance`); rastreadores que usam só `/api/integracao/posicoes` não são medidos. A chave fica cifrada como a do Asaas. Código: `src/leandroloc.js`, `src/leandroloc-frota.js` e `public/js/locadora.js`.

Pela aba **Rastreamento** do LeandroLoc, a locadora vê a posição dos veículos, cadastra, altera e remove veículos, troca o rastreador e bloqueia/desbloqueia. Tudo é gravado aqui pelas rotas `/api/integracao/leandroloc/frota`, com a chave da conta, e aparece em Comandos e nos logs como "Nome (Gestão Locadora)". Valem o limite de veículos do plano e a cobrança por veículo. O que é feito no MG-TRACK não é levado para o cadastro do LeandroLoc.

## Validar antes de publicar (beta → main)

| Branch | Onde aparece |
|---|---|
| `beta` | Preview na Vercel, para validar |
| `main` | Produção |

1. Cada alteração vai para a branch `beta`. A Vercel gera o Preview sozinha (**Deployments** → branch `beta`).
2. Depois de validada, a `beta` é juntada à `main`, e a Vercel publica em produção.

Para o Preview abrir com banco, a `DATABASE_URL` (e as demais variáveis) precisa estar marcada também para **Preview** em *Settings → Environment Variables*. Se for o mesmo banco da produção, **o que for alterado no beta altera os dados reais**.

Para um endereço fixo, vá em *Settings → Domains*, adicione um domínio (ex.: `beta.seudominio.com.br`) e associe-o à branch `beta`. Configure o webhook do Asaas só pelo endereço de produção.

## Desenvolvimento local

```bash
npm install
cp .env.example .env   # opcional: coloque a DATABASE_URL do Neon/Supabase
npm run dev            # http://localhost:3000
```

Sem `DATABASE_URL`, o servidor local usa um Postgres embutido (PGlite) gravado em `data/pg`, sem precisar instalar nada.
`npm run reset` **apaga todas as tabelas** do banco configurado e recria a estrutura vazia.

## Venda de acesso (teste grátis + assinatura Pix)

- **Cadastro** (`/cadastro.html`): cria a **conta** da empresa e o usuário administrador (login = e-mail) e já entra no sistema.
  O teste dura `DIAS_TESTE` dias (padrão 7, o dia do cadastro conta) no plano mais completo, sem limites.
- **Planos** editados no painel do gestor (tabela `planos`; na primeira execução vêm de `src/planos.js` ou de `PLANOS_JSON`).
  A diferença entre eles é o limite de veículos e de usuários; um plano pode ser "sob consulta" (sem Pix, só WhatsApp).
- **Fim do teste / assinatura vencida**: a API responde `402` e o sistema leva para `/planos.html`. Só ficam liberados ver a situação e pagar.
  Os dados continuam guardados.
- **Pagamento** (mesma lógica do LeandroLoc): Pix pelo Asaas, 1 mês por cobrança. O servidor confere o código Pix (CRC, valor e nome do recebedor)
  antes de mostrar o QR Code. A liberação só acontece depois de consultar a cobrança na API do Asaas (o webhook é só o aviso), uma única vez
  mesmo com avisos repetidos, e soma 1 mês ao maior entre hoje e o vencimento atual.
- **Conta do dono**: os dados que já existiam e o usuário `admin` ficam na conta interna "MG-TRACK", que não vence e não paga.

### Painel do gestor

Como no LeandroLoc, o acesso é decidido pelo login: quem tem acesso de gestor (usuários da conta do dono; o `admin` já tem e
`ADMIN_RESET=1` também devolve esse acesso) entra direto no **Painel do Gestor** e vê só o menu do painel; o usuário comum vê só o sistema.
Mesmas funções do painel da plataforma do LeandroLoc:

| Página | O que faz |
|---|---|
| Empresas clientes | Resumo (ativas, receita recorrente, em teste, vencendo, vencidas, bloqueadas), filtros, criar empresa com o primeiro administrador, editar plano/vencimento/limites, renovar 1–12 meses, bloquear/liberar, excluir com todos os dados (digitando o nome) e gerenciar usuários (criar, redefinir senha, ativar/desativar, excluir) |
| Planos | Criar, editar, ocultar e excluir os planos do site |
| Financeiro | Financeiro próprio da gestão (tabelas `gf_*`, separadas do financeiro operacional das contas): contas a receber (ligadas a uma empresa cliente) e a pagar (ligadas a um fornecedor) com parcelamento, baixa com juros/multa sugeridos, desconto e pagamento parcial, estorno, cancelar/reabrir e recibo; caixa e bancos com saldo, extrato e transferências; conta Asaas vinculada (saldo e extrato lidos do banco, pode usar a mesma chave de Pagamentos); categorias e fornecedores. Multa, juros e dados do recibo ficam em Configurações |
| Equipamentos | Os equipamentos da conta do dono e **Transferir para empresa**: passa rastreadores (com o chip, opcional) do seu estoque para a conta de uma empresa cliente, com saldo por modelo e histórico |
| Pagamentos | Chave de API e ambiente do Asaas (campo na tela), ligar/desligar o Pix, testar conexão, configurar o webhook automaticamente, reiniciar o recebedor, cobranças geradas e registro de segurança |
| Termo de uso / Aceites | Editar o termo (correção ou nova versão, que obriga todos os usuários das empresas a aceitar de novo) e ver os aceites com data, IP e navegador |
| Textos / Cores e imagens do site | Textos da página inicial, cores e logo/imagem principal |
| Administradores | Quem acessa o painel (criar, dar acesso a um usuário da sua conta, desativar, remover) |
| Configurações | Contato de suporte, WhatsApp, cadastro aberto/fechado e dias de teste |

Vídeo aulas e novidades globais do LeandroLoc não foram trazidas.
As configurações do painel valem sobre as variáveis `DIAS_TESTE`, `CADASTRO_ABERTO`, `WHATSAPP_SUPORTE` e `SUPORTE_CONTATO` (que ficam como valor inicial).

**Configuração do Asaas** (pode ser a mesma conta do LeandroLoc), igual ao LeandroLoc, pela tela:

1. Entre como gestor e abra **Painel do Gestor → Pagamentos**.
2. Escolha o ambiente, cole a **chave de API** (Asaas → Integrações → Chaves de API), marque **Pagamento online ativo** e salve
   (pede a sua senha). A chave é conferida no Asaas e guardada cifrada; nunca volta para o navegador.
3. Com o site publicado, clique em **Configurar webhook automaticamente**. Isso cria no Asaas um webhook **novo**
   (`/api/asaas/webhook`, com token gerado aqui) e não altera o webhook do LeandroLoc.
   As cobranças usam a referência `mgtrack:fatura:N`, então cada sistema ignora as cobranças do outro.
4. Sem o webhook o pagamento também é liberado: a tela do Pix consulta a cobrança a cada 5 segundos.

A chave é cifrada com `ASAAS_SECRET` (opcional) ou, sem ela, com a `DATABASE_URL`. Produção exige um desses com 32+ caracteres
(na Vercel com Neon/Supabase conectado isso já acontece). Se o valor mudar, informe a chave de novo.

### Isolamento entre contas (para quem mexe no código)

Todas as tabelas de dados têm `conta_id`. Toda requisição com login roda num contexto com a conta da sessão (`src/db.js`):

- **Leituras**: cada tabela citada na SQL é trocada por uma CTE de mesmo nome filtrada pela conta, então as consultas continuam escritas normalmente.
  Como a CTE não tem chave primária, o `GROUP BY` precisa listar todas as colunas não agregadas (`GROUP BY v.id, v.placa`).
- **Gravações** (`INSERT`/`UPDATE`/`DELETE`) numa tabela de dados precisam citar `conta_id`, senão são bloqueadas. Use `insert`/`update` de `src/crud.js`, que já fazem isso.
- Login, cadastro, webhook, integração dos rastreadores e sincronização do Traccar rodam como sistema (`querySistema` / `comoSistema`).
- O IMEI e o login são únicos em todo o sistema.

## Integração com rastreadores

### Traccar (recomendado)

Os rastreadores (GT06/J16, Suntech etc.) se conectam a um servidor [Traccar](https://www.traccar.org) próprio, instalado numa VPS. O MG-TRACK conversa com ele assim:

| O quê | Como |
|---|---|
| **Posições** | O MG-TRACK busca a última posição de todos os aparelhos em `GET /api/positions` do Traccar, no máximo a cada 15 s, enquanto alguém usa o monitoramento, o header ou o dashboard. Assim a Vercel não recebe uma chamada por posição. |
| **Eventos** | O Traccar envia cada evento para `POST /api/integracao/traccar/eventos` (ignição, alarmes como SOS, corte de energia ou jammer, cercas, excesso de velocidade e resposta de comandos). |
| **Comandos** | Bloquear, desbloquear, solicitar posição, reiniciar, configurar intervalo e personalizado saem na hora por `POST /api/commands/send`. Quando o protocolo não tem o tipo (o GT06 não tem "solicitar posição"), é enviado o texto equivalente (`WHERE#`, `RESET#`, `TIMER,s,s#`). Se o aparelho estiver desconectado, o comando fica **Pendente** no Traccar e sai quando ele reconectar. A resposta do aparelho marca o comando como **Confirmado**. |
| **Cadastro** | Ao cadastrar um equipamento, o dispositivo é criado no Traccar pelo IMEI. Ao vinculá-lo a um veículo, o dispositivo recebe a placa como nome e o limite de velocidade do veículo. |

**Configuração**

1. Na Vercel, cadastre as variáveis:
   - `TRACCAR_URL`, por exemplo `http://IP:8082`;
   - `TRACCAR_TOKEN`, gerado no Traccar em *Configurações → Preferências → Token*;
   - `INTEGRATION_TOKEN`.

   Depois faça o redeploy.
2. No Traccar, em `/opt/traccar/conf/traccar.xml`, inclua as linhas abaixo e rode `systemctl restart traccar`:
   ```xml
   <entry key='event.forward.url'>https://SEU-PROJETO.vercel.app/api/integracao/traccar/eventos</entry>
   <entry key='event.forward.header'>Authorization: Bearer MESMO_VALOR_DO_INTEGRATION_TOKEN</entry>
   ```
3. Cadastre o **Equipamento** (IMEI) e vincule-o ao **Veículo**.
4. Para conferir, abra `/api/traccar/status` logado no sistema. A resposta mostra se a conexão está ok e quantos dispositivos e veículos foram sincronizados.

### Outro gateway (API genérica)

Qualquer outro servidor de comunicação pode enviar posições diretamente:

```http
POST /api/integracao/posicoes
Authorization: Bearer <INTEGRATION_TOKEN>
Content-Type: application/json

[{ "imei": "864000000000001", "lat": -19.92, "lng": -43.94, "velocidade": 62, "ignicao": true,
   "odometro": 15230.5, "data": "2026-11-24 15:30:00", "evento": "Botão de pânico" }]
```

- O `imei` precisa estar cadastrado em **Equipamentos** e vinculado a um **Veículo**.
- `data` é opcional e usa o horário de Brasília. `evento` também é opcional e aceita os tipos do cadastro de eventos.
- A mudança de ignição e o excesso de velocidade (acima do limite do veículo) viram eventos automaticamente.
- A resposta traz os **comandos pendentes** de cada veículo, que passam a "Enviado". Depois de executar um comando, informe o resultado em `POST /api/integracao/comandos/{id}/resposta` com `{ "status": "Confirmado" }` ou `{ "status": "Falhou" }`.

## Funcionalidades

- **Nome e logo da empresa** no menu lateral: em **Minha Conta → Empresa**, qualquer usuário da empresa troca o nome e envia o logo (PNG ou JPEG, até 1 MB, guardado no banco em `contas_logo`). Sem logo, aparece o "MG" padrão; o painel do gestor continua com a marca MG-TRACK.
- **Layout** do documento: header com contadores, sidebar recolhível com busca, paleta `#2B3643` / `#364150` / `#36C6D3`. Também funciona no celular.
- **Menu lateral** na ordem do layout de referência: Dashboard de Gestão, Veículos no Mapa, Atendimentos, Instalação, Clientes, Veículos, Equipamentos, Chips, Financeiro, Contratos, Nota Fiscal, Assistência Veicular, Manutenções, Sinistros, Vistorias, Check List, Relatórios, Anúncios, Vídeo Aulas, Novidades e Configurações. Cada grupo começa pelos submenus do layout (ex.: Atendimentos → Chamados abertos, Em atendimento, Histórico, Pesquisa de satisfação) e depois traz as demais telas do sistema. Vários submenus são a mesma lista com um filtro de situação (`f` em `public/js/menu.js`, aceita lista de valores). Relatórios abre por categoria: Operacionais, Financeiros, Instalações e Exportações.
- **Dashboards** de Gestão (cards, conectividade, vendas, OS, saúde dos equipamentos, aniversariantes), Financeiro (Financeiro → Dashboard), de Atendimentos (Atendimentos → Dashboard) e do consultor (Contratos → Dashboard do consultor).
- **Cadastros novos**: Modelos de veículo (Veículos → Modelos), Modelos de rastreador (Equipamentos → Modelos), Planos de dados (Chips) e Vídeo Aulas (título, categoria Instalação ou Plataforma e link do vídeo; o botão **Assistir** abre o vídeo em outra aba).
- **Monitoramento** em mapa e em grade, com cercas, comandos e tratamento de eventos.
- **Cadastros** de todos os módulos do menu, com pesquisa, filtros, ordenação, paginação, exportação CSV e impressão.
- **Regras de negócio**:
  - a OS finalizada de instalação ou retirada vincula ou desvincula o equipamento do veículo;
  - a transferência move o equipamento de estoque;
  - o contrato gera as parcelas (veja **Contratos e assinatura pelo celular**);
  - na conta a receber é possível dar baixa, gerar cobrança e criar a nota fiscal;
  - toda alteração fica registrada no log de auditoria.
- **49 relatórios**, agenda de OS, estoque por técnico, comandos em massa e para equipamentos offline, câmeras, novidades e minha conta.

### Banco vinculado ao Asaas (saldo e extrato automáticos)

Mesma lógica da Gestão Locadora. Em **Financeiro → Banco**, o botão **Conta Asaas** (ícone de corrente) da linha do banco liga esse banco a uma conta Asaas da empresa:

1. No Asaas, abra **Integrações → Chaves de API**, gere a chave (começa com `$aact_prod_`) e cole na janela. Ao vincular, são importados os lançamentos dos últimos 12 meses.
2. Ao abrir **Saldo dos bancos** e **Extrato**, o saldo e os lançamentos novos vêm sozinhos do Asaas (no máximo a cada 5 minutos). O botão **Atualizar agora** força a leitura.
3. Neste banco valem só os lançamentos do Asaas: contas pagas e transferências lançadas nele deixam de somar no saldo e no extrato dele, porque o dinheiro já aparece no extrato do Asaas. A transferência continua contando no outro banco, se ele for manual. O saldo inicial é calculado e não é editado à mão.
4. **Desvincular** apaga o extrato importado e o banco volta a ser manual, com o mesmo saldo de hoje.

Só lemos os dados (`GET /finance/balance` e `GET /financialTransactions`): nada é movimentado no Asaas. A chave fica cifrada e nunca volta ao navegador. A mesma conta Asaas não pode ser vinculada em dois bancos da empresa.
O financeiro do gestor (**Caixa e bancos**) usa o mesmo código (`src/conta-asaas.js`). Extrato em `movimentos_banco`; vínculo nas colunas extras de `bancos`.

### Pessoas, pedidos e estoque

- **Cadastro de pessoa por categoria**: as abas e os campos mudam conforme o *Comportamento do cadastro* da categoria (Pessoas → Categoria), e não pelo nome dela.
  As 14 categorias padrão são criadas na primeira vez que a conta abre o cadastro.
- **Ficha da pessoa** (clique na linha da lista): menu lateral com dados cadastrais, veículos, usuários, pedidos, linha do tempo, motoristas, cartão de crédito
  (só os 4 últimos dígitos), arquivos (até 3 MB, no banco), financeiro e ordens de serviço. Cada item permite criar, editar e excluir, já ligado à pessoa.
  Pessoa com veículos, contas, pedidos, contratos ou OS não pode ser excluída: use o status Inativo.
- **Portal do cliente** (`/cliente.html`): veículos no mapa e faturas, só leitura. O login fica em `acessos_cliente`, separado dos usuários do sistema.
  A senha provisória é aleatória, aparece uma vez e é trocada no primeiro acesso.
- **Pedidos**: geram as parcelas em Contas a receber (a soma dos itens é o valor de cada parcela) e o contrato a partir de modelos com `{{VARIAVEL}}`
  (aceita também os campos do editor de modelos, como `{{contratante.nome}}`).
- **Estoques**: itens com custo médio, movimentos e transferências. A transferência de equipamento entre estoques também só vale depois do aceite.
- **Listas**: filtros, escolha de colunas, copiar, CSV, impressão, ações em lote e cadastro em lote por planilha CSV.
- **Inadimplência**: a tela de Cobrança e o relatório de veículos a bloquear; o bloqueio é sempre confirmado por uma pessoa.

### Contratos e assinatura pelo celular

Mesma lógica de contratos do LeandroLoc (menu **Contratos**):

- **Novo contrato**: cliente, serviço, modelo, início, cobrança (mensal, bimestral, trimestral, semestral, anual, quinzenal ou semanal), valor por período,
  quantidade de parcelas ou **prazo indeterminado**, 1º vencimento, taxa de instalação e veículos. A janela mostra o resumo das parcelas antes de salvar.
  Ao criar, o contrato recebe o número `C00001`, gera as parcelas em Contas a receber (e a taxa de instalação) e abre o documento.
  No prazo indeterminado as parcelas são criadas sozinhas, sempre 30 dias à frente, até o contrato ser encerrado.
- **Ficha do contrato** (clique na linha): resumo, parcelas (receber, editar, cobrança avulsa), veículos, **Editar**, **Renovar** (mais parcelas),
  **Encerrar / rescindir** (cancela as parcelas futuras e lança multa), suspender, reativar e excluir (só sem parcela paga).
  Cliente, início, cobrança, valor e parcelas não mudam depois de criado o contrato.
- **Contrato e assinatura**: documento gerado do modelo, com a assinatura padrão da empresa. **Coletar assinatura pelo celular** gera um QR Code e um link
  (WhatsApp, copiar) de uso único que vale 30 minutos; o cliente abre `/assinar.html`, lê o contrato, marca "Li e concordo" e assina com o dedo, com o
  celular deitado. A tela do sistema fecha sozinha quando a assinatura chega. Fica guardada uma cópia do documento assinado com o código SHA-256, IP e data.
  Também dá para **baixar o PDF** para assinar à mão ou pelo gov.br e **importar o contrato assinado** (PDF ou foto, até 3 MB), imprimir, editar o texto
  só daquele contrato e remover a assinatura.
- **Modelos de contrato**: vários modelos, um padrão; editor com os campos `{{contratante.nome}}`, `{{contrato.valor}}`, `{{tabela_veiculos}}`... (os obrigatórios
  não saem do texto), `# título`, `## cláusula`, `{{clausula}}` numera sozinho, `**negrito**`, trechos `{{#campo}}...{{/campo}}`. Importa contrato do Word (.docx),
  trocando nomes e valores pelos campos. Cláusulas adicionais, multa, juros e cidade do foro valem para todos os modelos.
- **Assinatura da empresa**: desenhar na tela, enviar foto (o fundo branco some) ou assinar pelo celular. Entra em todos os contratos como CONTRATADA.
- Os links do celular usam o endereço de `APP_URL` (ou `SITE_URL`) quando definido; senão, o endereço aberto no navegador. Na Vercel, defina `APP_URL`
  com o domínio de produção para o cliente não cair no endereço de pré-visualização.

## Estrutura

```
api/index.js         Função serverless da Vercel (atende /api/*)
server.js            Servidor local
src/app.js           App Express: sessão (cookie httpOnly, scrypt), bloqueio por vencimento, rotas
src/db.js            Conexão Postgres/PGlite, migração automática, isolamento por conta e usuário inicial
src/sessao.js        Sessões e situação da conta (teste, vencida, suspensa)
src/assinatura.js    Site público, cadastro, assinatura, pagamento Pix e webhook do Asaas
src/asaas.js         Cliente do Asaas e liberação do acesso após o pagamento
src/pix.js           Conferência do Pix copia e cola e geração do QR Code
src/planos.js        Planos de assinatura (tabela planos e planos iniciais)
src/termos.js        Texto inicial do Termo de Uso
src/gestor.js        API do painel do gestor (/api/gestor/*)
src/financeiro-gestor.js  Financeiro da gestão (/api/gestor/financeiro/*)
src/conta-asaas.js   Banco vinculado ao Asaas: saldo e extrato automáticos (bancos das empresas e financeiro do gestor)
src/plataforma.js    Configurações e Termo de Uso salvos no painel
src/site.js          Textos, cores e imagens do site público
src/schema.js        Esquema único das entidades → tabelas, API e formulários
src/crud.js          API REST genérica, regras de negócio e ações
src/regras.js        Regras por entidade (pessoa, pedido, estoque, arquivos, importação, cobrança)
src/contratos.js     Contratos: parcelas, renovar, encerrar, documento, modelos e assinatura (inclui a página pública /api/assinar)
src/contrato-modelo.js  Texto padrão do contrato, campos e montagem do documento
src/importar-modelo.js  Converte um contrato do Word (.docx) em modelo; src/docx.js lê o .docx
src/portal.js        API do portal do cliente (/api/cliente/*)
src/dashboard.js     Dashboards, header e monitoramento
src/reports.js       Relatórios
src/integration.js   API para os rastreadores e eventos do Traccar
src/traccar.js       Cliente do Traccar: posições, comandos e dispositivos
public/              Front-end (HTML/CSS/JS puro, servido pela CDN da Vercel): app.html (sistema), cliente.html (portal), assinar.html (assinatura pelo celular) e site público
```

Para incluir um campo ou módulo, edite `src/schema.js`. A coluna é criada sozinha no próximo acesso.

## Pendências para produção

- Aplicar as permissões e os horários por grupo (hoje os cadastros existem, mas todos os usuários veem tudo).
- Integrar os gateways de verdade: boleto/Pix, NFS-e da prefeitura, Serasa, SMS, WhatsApp, e-mail e push, tokenização de cartão e assinatura digital. Hoje eles só ficam registrados no sistema.
- Preencher os campos entre colchetes do Termo de Uso e revisar os preços dos planos (Painel do Gestor).
