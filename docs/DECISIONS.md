# Decisões Arquiteturais (ADRs) — Gumô Núcleo

Registro das principais decisões técnicas adotadas no **Gumô Núcleo** (`mooyadev/gumo-nucleo`).

---

## ADR-001 — Cloudflare Workers + D1 + R2 com `keep_vars: true` e zero `PRAGMA `

- **Contexto:** O HQ interno centraliza banco relacional e arquivos de Brand Kit com custo zero no Free Tier Cloudflare.
- **Decisão:** Operar via `@opennextjs/cloudflare` com D1 (`binding: DB`), R2 (`binding: ASSETS_BUCKET`) e `keep_vars: true` em `wrangler.jsonc` para preservar secrets configurados no dashboard em cada deploy.
- **Consequências:**
  - Comandos `PRAGMA ` são proibidos e versionamento de schema (`SCHEMA_VERSION = 5`) ocorre exclusivamente via tabela `app_meta` com deduplicação por isolate.
  - `scripts/gumo-guard.mjs` e testes de regressão bloqueiam qualquer alteração acidental em `wrangler.jsonc` ou reintrodução de `PRAGMA `.

---

## ADR-002 — Autenticação exclusiva via Google OAuth + Allowlist + Cookie HMAC-SHA256

- **Contexto:** O Núcleo contém dados estratégicos, finanças reais e chaves de assinatura de licenças.
- **Decisão:** Implementar autenticação sem dependências pesadas usando Google OAuth 2.0, allowlist estrita (`ALLOWED_EMAILS`) e sessões stateless assinadas com HMAC-SHA256 via Web Crypto API (`lib/auth-core.js`).
- **Consequências:** Baixíssima latência em cada requisição na borda e isolamento total de rotas internas.

---

## ADR-003 — Licenciamento Web & Desktop com Ed25519 (Web Crypto API)

- **Contexto:** Produtos Web e Desktop precisam validar licenças de forma criptograficamente verificável, inclusive offline no Desktop.
- **Decisão:** Assinar payloads de licença com par de chaves Ed25519 (`lib/licenses-crypto.js`), publicando a chave pública em `GET /api/licenses/public-key` e a verificação online/auto-bind de `machine_id` em `POST /api/licenses/verify`.
- **Consequências:** Validação segura, auditável em `license_events` e compatível com clientes offline.

---

## ADR-004 — Finanças 100% reais (zero seed financeiro fictício) + Pix EMV puro

- **Contexto:** O Cockpit executivo precisa refletir o MRR e o Lucro Líquido reais da operação desde o primeiro dia.
- **Decisão:** Não semear clientes, faturas nem propostas fictícias na Migration v3; implementar geração de Pix BR Code EMV/CRC16-CCITT em JS puro (`lib/pix.js`).
- **Consequências:** Indicadores executivos confiáveis e cobranças Pix nativas sem dependências externas.

---

## ADR-005 — PWA Mobile-First com Service Worker conservador

- **Contexto:** O fundador precisa consultar o Cockpit, clientes, conteúdo e Córtex no celular como aplicativo instalado, sem risco de vazar dados autenticados em cache.
- **Decisão:** Servir `public/manifest.webmanifest` e `public/sw.js` fazendo cache apenas de assets estáticos públicos e da tela `public/offline.html`, mantendo bypass total (`network-only`) para `/api/*`, `/login` e páginas autenticadas.
- **Consequências:** Experiência instalável fluida em Android e iOS sem comprometer privacidade nem frescor dos dados D1.

---

## ADR-006 — `/api/health` público e Auto-Sync de Versão no Cockpit (Bloco 1)

- **Contexto:** Manter versões de múltiplos produtos manualmente no D1 gera defasagem entre produção e Cockpit.
- **Decisão:**
  - Expor `GET /api/health` no padrão da família Gumô (`{ status, product, version, domain, timestamp }`) sem expor qualquer dado interno.
  - Evoluir `POST /api/uptime/check` (`lib/health.js` + `recordProductUptime` em `lib/db.js`) para ler de forma limitada (máximo 8 KB) o corpo HTTP do `health_url` de cada produto, extrair `version` quando o JSON trouxer semver válida e sincronizar automaticamente a coluna `version` no D1 — mantendo fallback gracioso se o endpoint retornar HTML, texto ou JSON inválido.
- **Consequências:** Catálogo do Cockpit sempre atualizado com a versão real em produção sem risco de estouro de memória no Worker ao sondar páginas HTML.

---

## ADR-007 — Portal Interno de Governança (IDP), Telemetria IA e Provisionamento 1-Clique (Bloco 3)

- **Contexto:** Com múltiplos repositórios em produção e clientes usando o add-on Gumô IA no Gumô Flow, o fundador precisa enxergar drift de versão (GitHub `main` vs. `/api/health`), monitorar o consumo mensal de IA por empresa e provisionar vendas concluídas sem alternar manualmente entre telas.
- **Decisão:**
  - Introduzir Migration D1 v6 (`repo_registry_sync` e `ai_telemetry_snapshots`, zero `PRAGMA `).
  - Expor `POST /api/registry/sync` autenticado via `Authorization: Bearer <REGISTRY_SYNC_TOKEN>` (comparação em tempo constante, *fail-closed*) e `POST /api/governance/ai-usage` para sincronizar telemetria agregada do Gumô Flow (`NUCLEO_SYNC_TOKEN`).
  - Consolidar o semáforo de Drift e alertas de cota (`>= 80%`) na aba **Docs & Governança** de `/infra`, injetando ambos os snapshots na Gumô IA (`lib/gumo-ia.js`).
  - Expor `POST /api/clients/[id]/provision` (`lib/provisioning-engine.js`) para emissão 1-clique de licença Ed25519 (Gumô Bid/Desktop) ou provisionamento de tenant + cota Gumô IA (Gumô Flow) diretamente a partir de `/clientes`.
- **Consequências:** Visibilidade operacional e de custos IA em tempo real, governança orientada a dados na Gumô IA e redução do atrito entre fechamento de venda e entrega ao cliente.

---

## ADR-008 — Monitoramento 24h com Cron Trigger, ntfy e API de Widget (v1.2.0)

- **Contexto:** O fundador precisa saber no celular, sem abrir o Núcleo, quando Site, Flow, Bid ou Docs caem, sem ser inundado por alertas repetidos, e quer um widget Android com o estado do ecossistema.
- **Decisão:**
  - Introduzir Migration D1 v7 (`monitor_checks`, `monitor_alerts`, zero `PRAGMA `) e o motor puro `lib/monitor.js` (dependências injetáveis para testes).
  - Agendar via Cloudflare Cron Trigger (`*/15 * * * *`) usando `worker-entry.mjs` como `main` do Worker, envolvendo `.open-next/worker.js`. O handler `scheduled` reaproveita `POST /api/internal/monitor/cron` in-process (protegido por `NUCLEO_SYNC_TOKEN`), em vez de duplicar a inicialização do D1 fora do Next.js. A mesma rota serve de fallback para agendadores externos.
  - Notificar via ntfy (push gratuito, sem app próprio) e e-mail Resend apenas para quedas. Anti-spam por estado persistido: alerta só na transição para `down`, lembrete após 60 min, recuperação na volta e resumo diário único às 08:00 AMT.
  - Expor `GET /api/widget/status` com token dedicado (`WIDGET_TOKEN`, Bearer ou `?token=` porque KWGT não envia headers com facilidade), comparação SHA-256 em tempo constante e leitura apenas do D1.
- **Consequências:** Alertas confiáveis com no máximo ~15 min de atraso, sem spam, e widget sem sessão OAuth. O token na query string pode aparecer em logs de acesso; por isso ele é exclusivo do widget, revogável com `wrangler secret put WIDGET_TOKEN` e só libera dados agregados (status, MRR, % IA).

---

## ADR-009 — Revisão de catálogo via `app_meta.catalog_revision` e KPI de saúde só com monitoráveis

- **Contexto:** O catálogo em produção ainda mostrava "Gumô Lances" sem URL (o Gumô Bid real roda em `bid.gumovibetech.com.br`), não tinha o Gumô Docs e apontava o Gumô IA para o repo arquivado `mooyadev/gumo-cortex`. O seed só roda na criação do banco, então corrigir `INITIAL_PRODUCTS_SEED` não alcança bancos existentes. Além disso, o KPI "Saúde dos Produtos" dividia os produtos online pelo total do catálogo, penalizando produtos planejados sem URL.
- **Decisão:**
  - Criar uma revisão de dados separada do schema: `syncProductCatalog` em `lib/catalog.js`, controlada por `app_meta.catalog_revision`, roda após as migrations e mantém `SCHEMA_VERSION = 7` (zero `PRAGMA `). Cada correção localiza a linha por id, slug, repo ou host da URL (evita duplicar produtos criados à mão em `/infra`), atualiza os campos oficiais ou insere a linha, e só troca o slug se não houver colisão com a restrição `UNIQUE`.
  - Manter os ids legados (`prod-gumo-lances`, `prod-gumo-cortex`) nas linhas existentes, para não quebrar referências de monitoramento e governança.
  - Calcular a fração de saúde como `online / monitoráveis` (produtos com `health_url` HTTPS) e mostrar planejados e produtos sem URL como detalhe.
- **Consequências:** Bancos novos e existentes convergem para o mesmo catálogo sem intervenção manual. Uma edição manual feita antes da revisão nos campos de Bid/Docs/IA é sobrescrita uma única vez; edições posteriores são preservadas. Novas correções de catálogo incrementam `CATALOG_REVISION`.

## ADR-010 — Contato da Receita como sugestão e Google Places sem cache, com trava diária

- **Contexto:** O e-mail/telefone cadastrados na Receita Federal muitas vezes são do escritório de contabilidade, e eram autopreenchidos no cadastro de cliente. Para achar o telefone comercial real, a Google Places API (New) ajuda, mas os Termos de Uso da Google Maps Platform proíbem armazenar o conteúdo retornado (exceto `place_id`) e exigem atribuição; a cota gratuita do Text Search Enterprise é de 1.000 chamadas/mês.
- **Decisão:**
  - `GET /api/cnpj/[cnpj]` passa a expor `email_sugerido` e `telefone_sugerido` (aditivos; `email`/`telefone` continuam). Em `/clientes` eles não entram mais no autopreenchimento: aparecem com o aviso "Dados da Receita — confirme se não é o contato do contador." e o botão "Usar este contato".
  - `POST /api/cnpj/[cnpj]/google-places` (sessão obrigatória) monta a busca no servidor só a partir dos dados públicos da Receita (sem texto livre), com a chave `GOOGLE_PLACES_API_KEY` em header e FieldMask mínimo. Acionado apenas pelo botão "Buscar telefone comercial (Google Maps)".
  - Trava rígida de 30 consultas/dia (fuso de Brasília; 30 × 31 = 930 < 1.000) em uma tabela D1 própria `google_places_daily_quota (day_key, count)`, criada sob demanda com `CREATE TABLE IF NOT EXISTS` (sem `PRAGMA`, `SCHEMA_VERSION` segue `7`). A vaga é reservada antes da chamada com `UPDATE … WHERE count < 30` (atômico); erro também consome. Sem D1 ou sem chave, não chama o Google (*fail-closed*).
  - Nada do resultado do Places vai para D1, KV, Cache API ou armazenamento do navegador: a resposta sai com `Cache-Control: no-store`, fica só no estado React da tela e sempre exibe "Fonte: Google Maps". Não há botão para gravar o telefone do Places no formulário; a pessoa pode ligar ou copiar.
- **Consequências:** O cadastro deixa de herdar o contato do contador sem querer, e o custo do Google fica limitado a zero na cota gratuita. Cada clique no botão consome uma das 30 vagas do dia, mesmo repetindo o mesmo CNPJ (não há cache por regra de ToS). Mesmo `lib/google-places.js` replicado no Flow e no Bid.

## ADR-011 — Health Score dos pilotos a partir da telemetria do Flow e do Bid

- **Contexto:** O fundador precisa ver no Cockpit quais clientes piloto estão usando o Flow/Bid de verdade. A telemetria existente (`GET /api/internal/ai-usage`) só trazia consumo de IA, e só das empresas que usaram IA no mês.
- **Decisão:**
  - Flow (ADR-016 de lá) e Bid (ADR-007 de lá) passam a mandar, no mesmo endpoint e com o mesmo `NUCLEO_SYNC_TOKEN`, um `activity[]` aditivo com todas as empresas: `onboarded_at`, `last_activity_at`, `last_activity_kind` e `actions_7d` (pedido/produto no Flow; licitação/proposta no Bid), calculados com subconsultas nos índices `(empresa, updated_at)`.
  - O Núcleo grava só a última foto em `pilot_activity` (chave primária `(product_id, tenant_ref)`, criada na revisão 2 da migração de integridade — `SCHEMA_VERSION` segue `7`, zero `PRAGMA`). O Cockpit faz duas leituras pequenas: clientes `gumo-flow`/`gumo-bid` não `churned` (índice `idx_clients_product_slug`) e `pilot_activity` (limite 1000 linhas); o cruzamento é em memória.
  - Regras: Ativo até 3 dias; Atenção de 3 a 7 dias, ou onboarding há menos de 48 h sem ação; Em risco acima de 7 dias, ou nenhuma ação com onboarding há 48 h ou mais. Sem atividade enviada pelo produto → "Sem dados" (nunca um score inventado). Ordem: Em risco → Atenção → Sem dados → Ativo; dentro do status, quem está parado há mais tempo primeiro.
  - Acessibilidade: cada status tem ícone + texto (Em risco, Atenção, Sem dados, Ativo; ícones em `components/icons.js`) e cores próprias com contraste ≥ 4.5:1 sobre o fundo real nos temas escuro e claro (verificado em teste). Os tokens `--success`/`--warning` do tema claro ficam abaixo de 4.5:1 em texto pequeno e não são usados no selo.
- **Consequências:** Enquanto o Flow e o Bid não forem publicados com o `activity[]`, os pilotos aparecem como "Sem dados". O score é tão novo quanto o último sync (15 min). Produtos antigos do Flow, sem `updated_at`, só contam quando forem editados.

## ADR-012 — Rastreamento de abertura das propostas com debounce por IP-hash e alerta ntfy

- **Contexto:** O fundador envia propostas por link (`/proposta/[slug]`) e não sabia se o prospect abriu, nem quantas vezes — o melhor momento para fazer follow-up.
- **Decisão:**
  - A contagem acontece na renderização do Server Component da página pública (não na API JSON nem no aceite), em `trackPublicProposalView`, que nunca lança: falha de rastreamento não derruba a página do prospect.
  - Debounce de 60 s por (proposta, `ip_hash`) com um único upsert condicional em `proposal_view_hits` (`ON CONFLICT … DO UPDATE … WHERE last_seen_at <= now − 60 s`) conferindo `meta.changes`: aberturas simultâneas ou F5 contam uma vez. O contador sobe com `UPDATE … RETURNING view_count`, então o número da notificação é o real. Linhas de debounce com mais de 24 h são limpas de forma oportunista.
  - O IP vira SHA-256 de `SESSION_SECRET:ip` (nunca gravado em claro — LGPD). Ignorados: User-Agent vazio ou de bot/preview de link (os mensageiros abrem a URL para montar o card), prefetch (`next-router-prefetch`, `Sec-Purpose`) e o fundador autenticado no mesmo domínio.
  - Push via `notifyMobile` (ntfy) em `ctx.waitUntil`; prioridade `high` só na 1ª abertura.
  - Colunas novas entram pela revisão 3 da migração de integridade (`SCHEMA_VERSION` segue `7`, zero `PRAGMA`). `updated_at` não muda ao visualizar.
  - Atalho `/p/[slug]` reexporta a mesma página (link curto para WhatsApp); `/proposta/[slug]` continua válido para links já enviados.
- **Consequências:** Prospects atrás do mesmo NAT dentro de 60 s contam como uma visualização. Um bot com User-Agent de navegador comum ainda pode contar. O tempo de leitura (duração na página) não é medido — só abertura, primeira e última visualização.

## ADR-013 — Hardening dos endpoints públicos: limite por IP em hash, só o nome no link e contato configurável

- **Contexto:** a auditoria pós-sprint apontou que o link da proposta expunha o e-mail de quem respondeu, que os POST públicos não tinham limite e que o botão de WhatsApp abria sem destinatário.
- **Decisão:**
  - `toPublicProposalView` devolve só o nome de quem respondeu; o valor completo continua em `proposals.accepted_by`.
  - Limite em janela fixa por ação + hash do IP, contado em um único `INSERT … ON CONFLICT … RETURNING`. Se o D1 falhar, a requisição passa.
  - `licenses/verify` responde **503** ao passar do limite, não 429: versões publicadas do Gumô Bid marcam a licença como inativa em qualquer 4xx. O limite é folgado porque todos os clientes do Bid chegam pelo mesmo IP.
  - O número comercial vem de `COMMERCIAL_WHATSAPP`, no painel da Cloudflare. Sem ele, a página oferece e-mail.
- **Consequências:** quem está atrás do mesmo NAT divide o limite de 10 respostas a cada 10 minutos. `COMMERCIAL_WHATSAPP` precisa ser configurado em produção para o botão de WhatsApp aparecer.
