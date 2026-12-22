# Changelog — Gumô Núcleo

Todas as entregas relevantes do **Gumô Núcleo** (`mooyadev/gumo-nucleo`) registradas com base no histórico real do repositório.

---

## [Não lançado]

### Alterado
- **Interface sem emojis:** `✓`, `✕`, `↗`, `↻` e os símbolos da Saúde dos Pilotos viram ícones SVG em traço fino (`components/icons.js`). Regra permanente no `AGENTS.md`.
- **Alertas do monitoramento** sem emojis no título e no texto; serviço lento aparece como "(lento)" no resumo diário. O JSON de `GET /api/widget/status` não mudou.

---

## [1.5.0] — 2026-12-22 (Hardening, propostas rastreadas e saúde dos pilotos)

Fecha tudo o que estava em "[Não lançado]" desde a v1.4.0 e o hardening da auditoria pós-sprint (ADR-013).

### Segurança
- **Proposta pública não mostra mais o e-mail** de quem respondeu: só o nome. O painel interno continua com o e-mail.
- **Limite por IP nos POST públicos** (`lib/public-rate-limit.js`): 10 respostas de proposta a cada 10 min e 120 verificações de licença por minuto. O IP só é guardado como SHA-256 com `SESSION_SECRET`, na tabela `public_rate_limits`, criada sob demanda.

### Corrigido
- **Contato na proposta:** o WhatsApp abria sem destinatário. Agora usa `COMMERCIAL_WHATSAPP`; sem número configurado, o botão abre e-mail para o suporte.
- **Celular:** o formulário de aprovação fica em 1 coluna até 640px.

### Alterado
- **Push ntfy também no aceite e na recusa**, em segundo plano e sem o e-mail do cliente.
- **Sync dos pilotos** grava com `db.batch`, 100 empresas por vez.
- `package-lock.json` versionado: instalação reproduzível com `npm ci`.
- `1.5.0` em `package.json`, `package-lock.json`, `gumo.manifest.json` e `lib/health.js`. Testes em `tests/hardening-v150.test.mjs`.

### Rastreamento de abertura das propostas comerciais

- **Abertura do link público:** cada acesso real a `/proposta/[slug]` (e ao novo atalho curto `/p/[slug]`) incrementa `view_count` e grava `first_viewed_at` / `last_viewed_at`. Debounce atômico de 60 s por (proposta, hash SHA-256 do IP com sal do servidor — IP nunca em claro) em `proposal_view_hits`; ignora bots e geradores de preview (WhatsApp, Slack, Telegram, Googlebot, headless, curl…), prefetch do navegador/Next e o fundador com sessão válida. Visualizar não altera `updated_at` (a lista não reordena) e nada disso aparece no portal público (`lib/proposal-views.js`, `lib/proposal-tracking-server.js`, ADR-012).
- **Push ntfy imediato:** "Prospect X abriu sua proposta comercial (visualização #N)" — prioridade alta na 1ª abertura, normal nas seguintes; enviado em `ctx.waitUntil`, sem atrasar a página do prospect.
- **`/clientes` → Propostas:** badge de status (Enviada · não aberta / Vista · N× / Aceita / Recusada / Rascunho), linha do tempo Enviada → Vista (X vezes) → Aceita (com data no hover), última visualização e botão "Copiar link" (link curto `/p/<slug>`) com feedback instantâneo "Copiado!".
- Migração de integridade revisão 3: colunas `first_viewed_at`, `last_viewed_at`, `view_count INTEGER DEFAULT 0` (e `accepted_at`, se faltar) em `proposals` + tabela `proposal_view_hits`. `SCHEMA_VERSION` segue `7`, zero `PRAGMA`.
- Testes em `tests/proposal-views.test.mjs`.

### Saúde dos Pilotos (Health Score de uso)

- **Cockpit — card "Saúde dos Pilotos":** clientes provisionados no Flow e no Bid com status **Em risco** (> 7 dias sem atividade, ou 0 ações após 48 h de onboarding), **Atenção** (4–7 dias, ou onboarding < 48 h sem ação), **Ativo** (≤ 3 dias) ou **Sem dados**; mostra empresa, produto, última atividade, ações na semana e botão de WhatsApp do contato. Em risco primeiro. Ícone + texto em cada status e contraste ≥ 4.5:1 nos dois temas (`components/pilot-health-card.js`, `lib/pilot-health.js`, ADR-011).
- **Sync de 15 min:** `syncProductAiUsage` grava o `activity[]` aditivo do Flow/Bid em `pilot_activity` (uma linha por produto + tenant, só datas e contagem). Versões antigas do Flow/Bid continuam funcionando (nada é gravado).
- Migração de integridade revisão 2 (`pilot_activity`); `SCHEMA_VERSION` segue `7`.
- Testes em `tests/pilot-health.test.mjs`.

### Ajustes de provisionamento Flow e cadastro por CNPJ

- **Provisionamento Flow — nova empresa em conta existente:** `provisionClientOnFlow` passa a ler `ownerExisted` e `companyAccessEmailSent` da resposta de `POST /api/internal/provision-tenant`. Com `companyAccessEmailSent = true`, `/clientes` informa que a nova empresa foi adicionada à conta existente e que o aviso foi enviado por e-mail (no lugar de "Convite não enviado (já tinha senha…)"). Mensagens centralizadas em `lib/provision-messages.js`.
- **`/clientes` (novo/editar):** o campo `CPF / CNPJ` (com "Buscar CNPJ" e selo de situação) passa a ser o 1º campo do formulário, acima de `Empresa / Nome do Cliente`.
- **`GET /api/cnpj/[cnpj]`:** novo campo normalizado `contato_sugerido` (aditivo aos 15 existentes) — 1º sócio/administrador do QSA (`qsa` na BrasilAPI/Minha Receita, `socios` no CNPJ.ws) ou, sem QSA, o nome do MEI sem o prefixo numérico da razão social, em Title Case. Preenche `Nome do Contato` em `/clientes` apenas quando vazio.
- Testes em `tests/onda3-integracoes.test.mjs` e `tests/cnpj.test.mjs`. Sem migração; `SCHEMA_VERSION` segue `7`.

### Contato da Receita e telefone comercial pelo Google Maps
- **`GET /api/cnpj/[cnpj]`:** novos campos `email_sugerido` e `telefone_sugerido` (aditivos). Em `/clientes`, e-mail e telefone da Receita deixam de ser autopreenchidos: aparecem como sugestão com o aviso "Dados da Receita — confirme se não é o contato do contador." e o botão de 1 clique "Usar este contato".
- **`POST /api/cnpj/[cnpj]/google-places` (sessão obrigatória):** telefone comercial via Google Places API (New) Text Search, só pelo botão "Buscar telefone comercial (Google Maps)". Secret `GOOGLE_PLACES_API_KEY` no Worker; trava rígida de 30 consultas/dia em D1 (`google_places_daily_quota`, só dia + contador); resultado nunca gravado (`Cache-Control: no-store`) e exibido com "Fonte: Google Maps" (`lib/google-places.js`, ADR-010).
- Testes em `tests/google-places.test.mjs`. `SCHEMA_VERSION` segue `7` (tabela de contador criada sob demanda).

## [1.4.0] — 2026-12-19 (Autopreenchimento de dados empresariais por CNPJ)

### Adicionado
- **`GET /api/cnpj/[cnpj]` (sessão obrigatória):** a consulta passa sempre pelo backend (nunca direto do navegador). Valida os 14 dígitos e os dígitos verificadores antes de qualquer chamada externa (400 em pt-BR se inválido).
  - Cascata de 3 provedores gratuitos com timeout de 4 s cada: BrasilAPI → Minha Receita → CNPJ.ws. Só avança em erro de rede, timeout, 429, 5xx ou resposta ilegível; um 404 real (CNPJ inexistente) encerra com 404; todos falhando → 503 amigável.
  - Cache de 24 h dos CNPJs encontrados (Cache API da Cloudflare + memória do isolate) e `Cache-Control: private, max-age=86400`; 404/503 não entram no cache.
  - Resposta normalizada igual nos 3 provedores: `cnpj`, `razao_social`, `nome_fantasia`, `situacao_cadastral`, `email`, `telefone`, `cep`, `logradouro`, `numero`, `complemento`, `bairro`, `cidade`, `uf`, `cnae_principal`, `source` (`lib/cnpj-lookup.js`, `lib/cnpj-format.js`).
- **Campo de CNPJ com busca (`components/cnpj-lookup-field.js`):** máscara automática, botão "Buscar CNPJ", busca automática com debounce ao completar 14 dígitos válidos, spinner discreto e selo da situação cadastral (verde `ATIVA`, amarelo `SUSPENSA`/`INAPTA`, vermelho `BAIXADA`/`NULA`). Preenche só os campos vazios; o que já foi digitado só muda pela ação "Atualizar com os dados da Receita". Falha mostra aviso suave e tudo segue liberado para preenchimento manual.
  - **`/clientes` (novo/editar):** CPF/CNPJ com máscara de CPF até 11 dígitos (CPF nunca dispara a busca); com CNPJ preenche empresa, e-mail e telefone vazios.
  - **Modal de provisionamento (Bid e Flow):** o CNPJ sugere o nome da empresa/tenant.
- Testes em `tests/cnpj.test.mjs` (dígitos verificadores, normalização dos 3 provedores, cascata com mock de `fetch`, cache e mesclagem).

### Alterado
- Versão sincronizada para `1.4.0` em `package.json`, `gumo.manifest.json` e `lib/health.js`. Sem migração no D1; `SCHEMA_VERSION` segue `7`.

## [1.3.0] — 2026-12-18 (Onda 3: provisionamento real Flow + Bid, telemetria unificada, propostas seguras e menu de perfil)

### Provisionamento 1-clique real
- **Gumô Flow de verdade (`mode: "flow_tenant"`):** `provisionClientOnFlow` em `lib/provisioning-engine.js` chama `POST ${FLOW_URL || "https://flow.gumovibetech.com.br"}/api/internal/provision-tenant` (Flow v1.9.0) com `Authorization: Bearer <FLOW_PROVISION_TOKEN || NUCLEO_SYNC_TOKEN>`, `AbortSignal.timeout(15000)`, `tenantName`, `ownerName`, `ownerEmail`, `cnpj`, `ai_monthly_limit` e `sendInviteEmail`. Só é sucesso quando o Flow responde `ok` com o `companyId` real: então o cliente recebe `[Tenant Flow provisionado: #<companyId> · <e-mail> · Cota Gumô IA: N msgs/mês]` (`parseFlowProvisionInfo`) e a cota entra travada na telemetria. Falha, timeout ou resposta sem `companyId` não grava nada no Núcleo.
- **Modo padrão alinhado entre servidor e tela:** `resolveDefaultProvisionMode` — `gumo-flow` → `flow_tenant`, `gumo-bid` → `bid_tenant`, demais → `license`. A rota resolve sempre os tokens (`BID_PROVISION_TOKEN`/`FLOW_PROVISION_TOKEN` são overrides opcionais; `NUCLEO_SYNC_TOKEN` segue como fallback) via `resolveProvisionToken`.
- **Licença do Gumô Bid sai como `web`** (`licenses-crypto.js`): o Bid é 100% nuvem desde a v4.0.0. O slug legado `gumo-lances` continua `desktop` só para verificar chaves `LANC`.
- **Modal 1-clique do Flow:** empresa, CNPJ, responsável, e-mail, cota mensal da Gumô IA e convite; a mensagem de sucesso só aparece com a confirmação do Flow (`#companyId`, convite enviado ou não).

### Telemetria Gumô IA unificada (Flow + Bid) e cron
- **ID estável:** `ai_telemetry_snapshots` ganha `tenant_ref` (company_id do Flow / tenant_id do Bid), `limit_scope`, `limit_source` e `limit_locked`. A linha é encontrada por (produto, ID, mês) — renomear a empresa não duplica, e linhas antigas gravadas por nome são adotadas. O índice único por nome vira único por ID.
- **Cota do provisionamento preservada:** a sincronização atualiza o consumo, mas não sobrescreve `messages_limit` travado no provisionamento (nem nos meses seguintes). Lê `limit_scope`/`limit_source` do Flow v1.9.0.
- **Gumô Bid incluído:** `syncAllAiUsage` lê `GET /api/internal/ai-usage` do Flow e do Bid (`FLOW_AI_USAGE_URL` / `BID_AI_USAGE_URL` opcionais); falha num produto não impede o outro. Painel `/infra`: "Sincronizar agora (Flow + Bid)", ID por empresa e marca "provisionada".
- **Cron de 15 min:** `runMonitorCycle` grava a versão de cada serviço com `recordProductUptime` (agora em `lib/product-uptime.js`, compartilhado com `/api/uptime/check`), mantendo `products.version` e a `live_version` da governança sempre atuais, e sincroniza o uso de IA do Flow e do Bid.
- **Catálogo (`catalog_revision = 3`):** Gumô Flow `v1.9.0` e Gumô Bid `v4.3.0`, sem rebaixar versão maior já detectada. `SCHEMA_VERSION` segue `7`.

### Segurança & confiabilidade
- **Proposta pública `/proposta/[slug]`:** slug sempre com sufixo aleatório criptográfico (`crypto.getRandomValues`, 10 caracteres, sem viés), proposta vencida (`valid_until` anterior a hoje em Brasília) não aceita resposta (HTTP 410 `PROPOSAL_EXPIRED`, página mostra "Proposta vencida") e a resposta usa guarda atômica `WHERE id = ? AND status = ?` + validade, conferindo `meta.changes` (respostas simultâneas → só uma grava; a outra recebe 409).
- **UNIQUE em `proposals.slug` e `licenses.license_key`** por migração aditiva idempotente (`app_meta.integrity_revision`, `lib/integrity-migrations.js`), sem `PRAGMA ` e sem mudar `SCHEMA_VERSION = 7`.
- **Excluir cliente sem cobranças órfãs:** cobranças em aberto são excluídas junto; cliente com cobrança **paga** não é excluído (HTTP 409 — marque como "Cancelado (churn)" para preservar a receita); propostas ficam, desvinculadas. O modal mostra o impacto (`GET /api/clients/[id]`) e avisa que licença e tenants no Flow/Bid continuam ativos.

### Paridade visual v2.7 & UX
- **Wordmark vetorial:** `BrandWordmarkNucleo` em SVG com os mesmos paths do "Gumô" de Flow e Bid e o circunflexo geométrico `#7C3AED` — não desalinha enquanto a fonte carrega; "Núcleo" em 400.
- **Modal de confirmação v2.7 (`components/confirm-dialog.js`)** no lugar de todos os `window.confirm` (clientes, cobranças, propostas, produtos, custos, ideias, feedbacks, concorrentes, cenários, brand kit e pautas): `role="alertdialog"`, foco preso, Esc e clique fora cancelam.
- **Menu de perfil na sidebar:** o rodapé vira um botão de perfil com menu (Tema **Claro / Escuro / Automático** e **Sair**). O Automático acompanha o aparelho em tempo real e renderiza sem flash pelo cookie `gumo_scheme` (`lib/theme.js`).
- Removida a definição duplicada de `.table-wrap` em `app/globals.css`.

### Mantido (travas)
- `app/layout.js` segue com `<link>` do Google Fonts (sem `next/font/google`); `/widget` segue aceitando `?token=` (e Bearer na API); `NUCLEO_SYNC_TOKEN` é o fallback de todas as integrações internas; `wrangler.jsonc` intocado.
- Versão sincronizada para `1.3.0` em `package.json`, `gumo.manifest.json` e `lib/health.js`.
- Testes: `tests/onda3-integracoes.test.mjs`.

### Polimento visual, cores v2.7 e limpeza de copy
- **Cores oficiais v2.7 no catálogo (`catalog_revision = 2`):** Site `#7C3AED`, Flow `#2563EB`, Bid `#10B981`, Docs `#64748B`, IA `#06B6D4`, Radar `#D97706`, Hive `#DB2777`. Aplicadas no seed e, via `lib/catalog.js` (`OFFICIAL_PRODUCT_ACCENTS`), uma única vez nos bancos que já estão na revisão 1. A revisão 1 não é reaplicada, então edições manuais posteriores são preservadas. `SCHEMA_VERSION` segue `7`, zero `PRAGMA `.
- **Cockpit organizado em dois grupos:** "Em produção" (Flow, Site, Bid, Docs) em grid 2×2 e "Pilotos & Roadmap" (IA, Radar, Hive) em 3 colunas; 1 coluna no mobile. Sem card órfão.
- **Linha Uptime | Latência | Último check:** colunas com largura do conteúdo e quebra segura (`flex-wrap`, pill `nowrap`); o badge "Aguardando check" não encosta mais no "—".
- **KPI Saúde dos Produtos:** legenda com contagem dinâmica por status dos produtos sem monitor (`buildUnmonitoredLegend` em `lib/metrics.js`), ex.: "2 planejados · 1 piloto".
- **Excluir cobrança Pix (`/clientes` → Cobranças Pix):** `DELETE /api/invoices/[id]` (sessão obrigatória, 404 quando não existe, devolve KPIs recalculados) + `deleteInvoice` em `lib/clients-engine.js`. Botão "Excluir" com confirmação, removendo a linha e atualizando "Recebido no Mês" / "A Receber" na hora. Funciona também para cobranças órfãs de cliente removido.
- **Copy sem jargão interno:** Cockpit ("Custos mensais + anuais ÷ 12", "Clientes ativos (mensal + anual ÷ 12)" com "Abrir carteira →" sem quebra), Clientes (sem "Onda 2" e sem `app_meta.pix_config`), Licenças ("emitidas no total", "gerado automaticamente no servidor"), Brand Kit ("Ciano Elétrico · Assistente IA"), Conteúdo (sem "prontos para o Muse") e Pilotos & Radar ("Banco de Ideias", "Total de Ideias"; rota `/cortex` mantida).
- **Nomes legados:** o slug de licença `gumo-lances` passa a se chamar "Gumô Bid (legado)" (mantido só para verificar chaves `LANC` já emitidas) e sai do formulário de emissão (`ISSUABLE_LICENSE_PRODUCTS`); o Testador da API mostra nome + slug. `gumo-cortex` aparece como "Gumô IA". Cores de Radar/Hive alinhadas também em licenças e clientes.
- Suíte `tests/polish-visual-pix.test.mjs` (migração de cores, legenda do KPI, DELETE de cobrança e copy).

### Corrigido (build)
- **Build do Next.js 15 quebrado por `next/font` (`TypeError: Cannot read properties of null (reading '1')` em `JetBrains_Mono`, `vercel/next.js#99114`):** `app/layout.js` deixa de importar `next/font/google` e carrega `Plus Jakarta Sans` (300–800) e `JetBrains Mono` (400–600) por `<link rel="preconnect">` + `<link rel="stylesheet">` do Google Fonts no `<head>`. `--font-sans` e `--font-mono` agora são definidas em `:root` de `app/globals.css` (`"Plus Jakarta Sans", sans-serif` e `"JetBrains Mono", monospace`).

### Adicionado
- **Provisionamento 1-clique no Gumô Bid (`/clientes`):** ação **"Provisionar no Gumô Bid"** na carteira, no detalhe/edição do cliente e no modal 1-clique (`mode: "bid_tenant"` em `POST /api/clients/[id]/provision` + `provisionClientOnBid` em `lib/provisioning-engine.js`), chamando `POST ${env.BID_URL || "https://bid.gumovibetech.com.br"}/api/internal/provision-tenant` autenticado com `Authorization: Bearer <NUCLEO_SYNC_TOKEN>` e `AbortSignal.timeout(15000)`, com feedback claro em pt-BR, selo **"Provisionado no Bid"** responsivo (mobile `390×844` e desktop) e suíte `tests/provision-bid.test.mjs`.

### Corrigido
- **Wordmark oficial `Gumô Núcleo` (paridade com Gumô Flow/Bid):** sidebar, drawer mobile e login usam o símbolo 04A sem moldura (4 paths exatos, arcos em `#FFFFFF` no escuro / `#09090F` no claro, L em `#7C3AED`) + `BrandWordmarkNucleo`: **Gumô** em `700` com o circunflexo do `ô` em Violeta Royal `#7C3AED` e **Núcleo** em `300` na cor neutra. Selo `HQ` removido (`showBadge`/`.brand-hq-badge`). O avatar do rodapé mostra o 04A quando não há foto do Google.
- **Catálogo de produtos (D1) corrigido também em bancos existentes:** nova revisão de catálogo em `lib/catalog.js` (`app_meta.catalog_revision`, idempotente, sem alterar `SCHEMA_VERSION = 7` e zero `PRAGMA `). **Gumô Bid** (`v4.2.1`, `mooyadev/gumo-lances-web`, `https://bid.gumovibetech.com.br` + `/api/health`, substitui a linha legada "Gumô Lances"), **Gumô Docs** incluído (`v1.0.0`, `mooyadev/gumo-docs`, `https://docs.gumovibetech.com.br`) e **Gumô IA** sem referência ao repo arquivado `mooyadev/gumo-cortex`. A linha existente é localizada por id/slug/repo/host da URL para não duplicar produtos cadastrados manualmente; o slug só muda se não colidir. Bid e Docs ganham o botão **Ping**.
- **KPI Saúde dos Produtos:** a fração usa só produtos monitoráveis (com `health_url` HTTPS), ex.: `4/4 online`; planejados (Radar, Hive) e produtos sem URL aparecem apenas como detalhe ("2 planejados · 1 sem URL"). `calculateProductHealthSummary` ganha `plannedCount` e `unmonitoredCount`, e `uncheckedCount` deixa de contar produtos sem URL.
- **Cockpit:** removida a duplicação "Testar Uptime Agora" / "Atualizar checks"; fica uma única ação **"↻ Testar uptime agora"** na seção Saúde dos Produtos.
- **Navegação:** rótulo legado "Córtex & Pilotos" → **"Pilotos & Radar"** (sidebar, breadcrumb, título da página e atalho "Pilotos" na barra inferior mobile). A rota `/cortex` continua a mesma.
- **`⌘K` no mobile/toque:** o badge do atalho fica oculto em `(hover: none)`, `(pointer: coarse)` e telas `≤ 900px`; em desktop não-Mac ele mostra `Ctrl K`.
- **Cron 24h ↔ catálogo:** `syncDetectedVersions` compara `health_url` ignorando a barra final, para o Docs (`https://docs.gumovibetech.com.br/` no monitor) atualizar a linha do catálogo.
- **Brand Kit:** swatches e filtro de produto exibem "Gumô Bid" e "Gumô IA" no lugar de "Gumô Lances"/"Gumô Córtex" (slugs mantidos para não perder arquivos no R2).
- Suíte `tests/catalog-brand.test.mjs` (migração de banco legado, idempotência, slug UNIQUE, KPI `4/4`, wordmark e navegação).
- **`/widget` compacto para 4x2 (AnyWidget/Android):** o app abre a página na altura inteira do celular (~800px), e o layout full-screen (`position: fixed; inset: 0`, fonte em `vh` e grid com `flex: 1`/`1fr`) esticava os 4 cards para fora do recorte. Agora o card fica ancorado no topo com altura natural (~165px: `height: auto`, `padding: 10px 12px`, `gap: 8px`, fonte fixa de 12px, grid `auto auto`, cards com `padding: 7px 10px`). Cabeçalho, Site/Flow/Bid/Docs e o rodapé MRR/Gumô IA/Uptime cabem inteiros nos primeiros 180px, com `body` em `#09090F` e sem scroll (via `body:has(.gw-root)`).

---

## [1.2.1] — Página visual `/widget` para Web Widget Android

### Adicionado
- **Rota visual `app/widget/page.js` (`force-dynamic`):** página full-bleed, sem sidebar ou navbar, para o app Web Widget do Android (4x2 / 4x3, sem scroll). Mostra o símbolo 04A (4 paths exatos, L `#7C3AED`) + `Gumô Núcleo`, a pill de status geral (esmeralda/âmbar/vermelho), o horário da última checagem em `America/Cuiaba`, o grid 2x2 de Site/Flow/Bid/Docs (status, versão e latência) e um rodapé com MRR, Gumô IA (%) e Uptime 24h (%). Atualiza sozinha a cada 5 min (`meta refresh`) e o toque abre `https://nucleo.gumovibetech.com.br`.
- **Acesso exclusivo por `?token=`:** usa a mesma regra de `GET /api/widget/status` (`resolveWidgetAccess` → `isValidSecretToken`, SHA-256 em tempo constante, *fail-closed*). Sem token válido, aparece só o card "Acesso restrito — token inválido", e o D1 nem é consultado. A rota fica fora do grupo `(app)`, então não exige login Google, e usa `referrer: no-referrer` para o token não vazar ao abrir links.
- `lib/widget-view.js`: view-model puro (pill, horário em Cuiabá, ordem do grid e formatação BRL/%).
- `getWidgetStatusPayload` em `lib/monitor.js`, compartilhado entre o endpoint JSON e a página visual.
- Atalho em `/infra` → **Monitoramento & Celular** → **Widget no Android**: URL visual `https://nucleo.gumovibetech.com.br/widget?token=SEU_WIDGET_TOKEN` copiável em 1 clique, junto com a URL JSON.
- Suíte `tests/widget-page.test.mjs`.

### Alterado
- `public/sw.js`: `/widget` entra na lista de bypass do Service Worker (nunca é interceptado nem cacheado).
- `tests/monitor-widget.test.mjs` passa a validar a sincronização de versão `1.2.x` sem fixar o patch.
- Versão sincronizada para `1.2.1` em `package.json`, `gumo.manifest.json` e `lib/health.js` (`GET /api/health`).

---

## [1.2.0] — Monitoramento Automático 24h, Notificações no Celular (ntfy/Resend) e API de Widget Android

### Adicionado
- **Migration D1 v7 (`SCHEMA_VERSION = 7`, zero `PRAGMA `):** tabelas `monitor_checks` (`id`, `service_id`, `service_name`, `url`, `status`, `http_status`, `latency_ms`, `version`, `error_message`, `checked_at`, índice `(service_id, checked_at DESC)`) e `monitor_alerts` (`service_id`, `last_status`, `last_alert_at`, `last_daily_summary_date`), definidas em `MONITOR_SCHEMA_STATEMENTS` (`lib/monitor.js`).
- **Motor de monitoramento (`lib/monitor.js`):** checa em paralelo `site`, `flow`, `bid` e `docs` (timeout 8s), classifica `up` (HTTP 200 e < 2500 ms), `degraded` (HTTP 200 e >= 2500 ms) ou `down`, grava em `monitor_checks` com retenção de 7 dias e sincroniza a versão detectada em `products`/`repo_registry_sync`.
- **Alertas sem spam:** queda (`up`/`degraded` → `down`) com prioridade `urgent` + e-mail crítico via Resend (se `RESEND_API_KEY`), lembrete a cada 60 min enquanto continuar fora, recuperação `"✅ <Serviço> voltou ao ar"` e resumo diário às 08:00 AMT (12:00 UTC), 1x por dia, com `x/4 online`, latências, versões, uptime 24h e % de uso da Gumô IA.
- **Disparo para o celular (`lib/notify-mobile.js`):** ntfy via `NTFY_TOPIC_URL` (+ `NTFY_TOKEN` opcional) com headers `Title` (RFC 2047 para emoji/acentos), `Priority`, `Tags` e `Click`; falha graciosa com aviso claro quando não configurado.
- **Cron Trigger a cada 15 min:** `triggers.crons: ["*/15 * * * *"]` em `wrangler.jsonc` e novo entry `worker-entry.mjs` envolvendo `.open-next/worker.js` com handler `scheduled`, que chama in-process `POST /api/internal/monitor/cron` (protegido por `NUCLEO_SYNC_TOKEN`). A mesma rota pode ser acionada por um agendador externo.
- **APIs:** `GET /api/widget/status` (token `WIDGET_TOKEN` via Bearer ou `?token=`, comparação constant-time, 401 sem token válido, JSON compacto para KWGT), `GET /api/monitor/status`, `POST /api/monitor/run` e `POST /api/monitor/test-alert` (sessão Núcleo).
- **Aba "Monitoramento & Celular" em `/infra` (`components/monitor-panel.js`):** cards ao vivo dos 4 sistemas (bolinha verde/amarela/vermelha, versão, latência, uptime 24h e histórico), botões **Verificar agora** e **Testar notificação no celular**, e card **Widget no Android** com URL copiável.
- **Suíte `tests/monitor-widget.test.mjs`:** transições `up → down → up`, cooldown de 60 min, resumo diário 1x/dia, payload ntfy, autenticação do widget (401/200), formato do JSON, retenção de 7 dias e guardrails v1.2.0.

### Alterado
- Todas as rotas `app/api/**/route.js` passam a declarar `export const dynamic = "force-dynamic"`; o `gumo-guard` agora bloqueia rotas sem essa declaração e valida que `main` do `wrangler.jsonc` aponta para um arquivo existente.
- `tests/governanca.test.mjs` deixa de fixar a versão `1.1.0`/`SCHEMA_VERSION = 6` e passa a validar a sincronização manifesto/package/health.
- Versão sincronizada para `1.2.0` em `package.json`, `gumo.manifest.json` e `lib/health.js` (`GET /api/health`).

---

## [1.1.0] — Bloco 3: Portal Interno de Governança (IDP), Telemetria Gumô IA e Fluxo Comercial 1-Clique

### Adicionado
- **Migration D1 v6 (`SCHEMA_VERSION = 6`, zero `PRAGMA `):** criadas as tabelas `repo_registry_sync` (`id`, `product_id`, `repo`, `manifest_version`, `live_version`, `commit_sha`, `changelog_excerpt`, `guardrails_ok`, `synced_at`) e `ai_telemetry_snapshots` (`id`, `product_id`, `tenant_name`, `month_key`, `messages_used`, `messages_limit`, `captured_at`).
- **Webhook de Sync Automático (`POST /api/registry/sync`):** protegido por `Authorization: Bearer <REGISTRY_SYNC_TOKEN>` (fail-closed HTTP `401`), registra merges da `main` em `repo_registry_sync` e atualiza a versão/referência do produto correspondente em `products`.
- **Nova aba "Docs & Governança" em `/infra`:** semáforo de **Drift** (`manifest_version` vs. `live_version` com badges **Sincronizado**, **Drift detectado** e **Sem sync**), links diretos para `docs/ARCHITECTURE.md` e `docs/CHANGELOG.md` no GitHub, status dos guardrails CI e bloco **"Consumo Gumô IA no Mês"** com botão **"Sincronizar uso do Flow"** (`POST /api/governance/ai-usage`) e alerta visual quando clientes atingirem `>= 80%` da cota (`200 msgs/mês`).
- **Contexto de Governança na Gumô IA (`lib/gumo-ia.js`):** injeção automática de `repo_registry_sync` e `ai_telemetry_snapshots` no snapshot executivo e `system_instruction` da Gumô IA.
- **Fluxo Comercial "1 Clique para Vender" em `/clientes` (`POST /api/clients/[id]/provision` + `lib/provisioning-engine.js`):** ação rápida **"Emitir Licença / Provisionar"** nos clientes ativos e após marcar cliente/cobrança/proposta como Ativo (Pago), emitindo licença Ed25519 vinculada (Gumô Bid / Gumô Lances / Web) ou registrando provisionamento de tenant + cota mensal Gumô IA (Gumô Flow), além de pré-preenchimento via query params em `/licencas`.
- **Suíte `tests/governanca.test.mjs`:** cobertura para `/api/registry/sync`, detecção de drift, telemetria IA, contexto da Gumô IA e provisionamento 1-clique.

### Corrigido
- Estabilizado o teste de adulteração de assinatura Ed25519 em `tests/onda2.test.mjs`, alterando deterministicamente um caractere do meio da assinatura Base64URL (evitando colisão nos bits de padding finais).

### Alterado
- Versão sincronizada para `1.1.0` em `package.json`, `gumo.manifest.json` e `lib/health.js`.

---

## [1.0.0] — Bloco 1: Governança, `/api/health`, Auto-Sync de Versão e Consolidação das 5 Ondas + PWA

### Governança, `/api/health` e Sincronização Automática (Bloco 1)
- Criado manifesto oficial `gumo.manifest.json` (`schemaVersion: "1.0"`, `id: "gumo-nucleo"`, `category: "hq-interno"`, `visibility: "internal"`, `version: "1.0.0"`, `accentHex: "#7C3AED"`, domínio `https://nucleo.gumovibetech.com.br`, responsável `gustavo@gumovibetech.com.br`).
- Criado `AGENTS.md` com as regras permanentes da Gumô Vibe Tech e documentação viva (`docs/ARCHITECTURE.md`, `docs/CHANGELOG.md`, `docs/DECISIONS.md`).
- Criados `scripts/gumo-guard.mjs` e `.github/workflows/gumo-guard.yml` validando manifesto vs `package.json`, bloqueando `PRAGMA `, `dangerouslySetInnerHTML` e `.workers.dev` hardcoded fora de testes/`legacy-fallback`, protegendo `wrangler.jsonc`, símbolo 04A, `BrandIconGumoIA` e PWA, além de rodar toda a suíte de testes.
- Padronizado `GET /api/health` (`app/api/health/route.js` + `lib/health.js`) retornando HTTP `200` JSON público `{ status, product, version, domain, timestamp }` sem expor dados privados.
- Atualizado o health-checker do Cockpit (`POST /api/uptime/check`, `lib/health.js`, `lib/db.js`, `components/cockpit-client.js`) para ler o JSON de cada `health_url` e sincronizar automaticamente a coluna `version` no D1 quando o endpoint reportar `version`, mantendo fallback gracioso para HTML/texto.
- Atualizados placeholders em `/infra` (`components/infra-manager.js`), fallback de `originUrl` em `/licencas` (`components/licenses-client.js`), seed inicial em `lib/db.js` e `README.md` para domínios oficiais `*.gumovibetech.com.br`.
- Adicionada suíte `tests/governance.test.mjs` cobrindo `/api/health`, `gumo.manifest.json` e o parse/sincronização automática de versão no D1.

### PWA & Experiência Mobile-First (PR #9)
- PWA instalável (Android + iOS) com `public/manifest.webmanifest`, ícones PNG reais 04A (`192`, `512`, `maskable-512`, `apple-touch-icon 180`), `public/sw.js` seguro (bypass total de `/api/*` e `/login`), fallback `public/offline.html`, `public/_headers`, bottom nav mobile e gaveta Gumô IA `100dvh`.

### Refino Gumô IA (PR #8)
- Renderizador Markdown declarativo seguro (`lib/markdown.js`) na gaveta Gumô IA (zero `dangerouslySetInnerHTML`) e retry automático em HTTP `503`/`429` transitórios.

### Onda 5 — Córtex & Pilotos, Radar, Simulador e Gumô IA (PR #7)
- Migration v5 (`ideas`, `pilot_feedbacks`, `competitors`, `pricing_scenarios`), `/cortex`, score determinístico Impacto × Esforço, gerador de prompt Antigravity, Simulador de Precificação e co-piloto contextual **Gumô IA** via Gemini Interactions API v1.

### Onda 4 — Brand Kit R2 & Estúdio de Conteúdo (PR #6)
- Migration v4 (`brand_assets`, `content_items`), binding R2 `ASSETS_BUCKET` (`gumo-nucleo-assets`), `/ativos` com upload/download R2 e `/conteudo` com gerador de brief v2.7.

### Onda 3 — Clientes, MRR Real, Pix e Propostas (PR #5)
- Migration v3 (`clients`, `invoices`, `proposals`), MRR real sem dados fictícios, faturamento em lote com Pix BR Code EMV puro e portal público `/proposta/[slug]`.

### Onda 2 — Motor de Licenças Ed25519 (PR #4)
- Migration v2 (`licenses`, `license_events`), criptografia Ed25519 via Web Crypto API, APIs públicas `/api/licenses/verify` e `/api/licenses/public-key` e painel `/licencas`.

### Onda 1 — Fundação & Cockpit (PRs #1, #2, #3)
- Fundação Next.js + OpenNext Cloudflare + D1 sem `PRAGMA ` (`app_meta`), Google OAuth + HMAC-SHA256, Paleta H2 v2.7, símbolo oficial 04A exato, `keep_vars: true` no `wrangler.jsonc`, Cockpit executivo e CRUD `/infra`.
