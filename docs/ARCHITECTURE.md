# Arquitetura — Gumô Núcleo

> **Produto:** Gumô Núcleo (`gumo-nucleo`) · **Categoria:** HQ Interno (`visibility: "internal"`)  
> **Produção:** `https://nucleo.gumovibetech.com.br` · **Health:** `https://nucleo.gumovibetech.com.br/api/health`  
> **Repositório:** `mooyadev/gumo-nucleo` · **Responsável:** `gustavo@gumovibetech.com.br`

---

## 1. Visão Geral

O **Gumô Núcleo** é a central operacional interna e exclusiva do fundador da **Gumô Vibe Tech**. Construído em **JavaScript puro (`.js`)**, **Next.js 15 (App Router)** e **React 19**, roda na borda da **Cloudflare Workers** via `@opennextjs/cloudflare` com persistência em **Cloudflare D1** (`gumo-nucleo-db`, binding `DB`) e armazenamento de mídia em **Cloudflare R2** (`gumo-nucleo-assets`, binding `ASSETS_BUCKET`), além de experiência **PWA Mobile-First** instalável em Android e iOS.

---

## 2. Stack e Infraestrutura

| Camada | Tecnologia | Localização |
| --- | --- | --- |
| Framework web | Next.js 15 (App Router) + React 19 | `app/`, `components/` |
| Runtime de borda | Cloudflare Workers (`keep_vars: true`) via `@opennextjs/cloudflare` | `wrangler.jsonc`, `open-next.config.ts` |
| Banco relacional | Cloudflare D1 (`binding: DB`, `SCHEMA_VERSION = 7`, zero `PRAGMA `) | `lib/db.js` |
| Armazenamento de arquivos | Cloudflare R2 (`binding: ASSETS_BUCKET`) | `lib/assets-engine.js`, `app/api/assets/` |
| Autenticação | Google OAuth 2.0 + allowlist `ALLOWED_EMAILS` + cookie `HttpOnly` HMAC-SHA256 | `lib/auth-core.js`, `lib/auth.js`, `app/api/auth/` |
| Criptografia de licenças | Ed25519 via Web Crypto API (tokens assinados Web + Desktop) | `lib/licenses-crypto.js`, `lib/licenses-engine.js` |
| Financeiro & Pix | Cálculo real de MRR/Lucro + Pix BR Code EMV puro | `lib/metrics.js`, `lib/pix.js`, `lib/clients-engine.js` |
| Inteligência Artificial | Gemini Interactions API v1 + retry 503/429 + Markdown seguro | `lib/gumo-ia.js`, `lib/markdown.js`, `components/gumo-ia-drawer.js` |
| PWA Mobile-First | Manifest, ícones PNG 04A, Service Worker network-only para `/api/*`, offline fallback | `public/manifest.webmanifest`, `public/sw.js`, `public/offline.html`, `components/pwa-register.js` |
| Monitoramento 24h & Celular | Cron Trigger `*/15 * * * *` (`worker-entry.mjs` → `scheduled`) + ntfy/Resend + API de Widget Android | `lib/monitor.js`, `lib/notify-mobile.js`, `worker-entry.mjs`, `components/monitor-panel.js` |
| Governança & CI | Manifesto + Gumô Guard + GitHub Actions + Webhook `/api/registry/sync` | `gumo.manifest.json`, `scripts/gumo-guard.mjs`, `lib/governance-engine.js` |

---

## 3. Módulos Entregues (Ondas 1 a 5 + PWA + Blocos 1 e 3 + v1.2.0 a v1.5.0)

| Onda / Bloco | Rota(s) | Capacidades |
| --- | --- | --- |
| **Onda 1 — Fundação & Cockpit** | `/`, `/login`, `/infra`, `POST /api/uptime/check`, `/api/products`, `/api/infra-costs` | Login 50/50 com canvas cinético 04A, tema Dark H2 + Claro sem flash, 4 KPIs reais (MRR, Infra, Lucro Líquido, Saúde), monitoramento de uptime (timeout 5s) com sincronização automática de versão, CRUD de Produtos e Custos de Infra, Busca Global (`⌘K`). |
| **Onda 2 — Motor de Licenças Ed25519** | `/licencas`, `/api/licenses/*`, `/api/licenses/verify`, `/api/licenses/public-key` | Emissão de licenças Web e Desktop assinadas em Ed25519, auto-bind de `machine_id`, revogação/reativação, extensão, trilha de auditoria (`license_events`), snippets de integração e testador ao vivo. |
| **Onda 3 — Clientes, MRR, Pix & Propostas** | `/clientes`, `/proposta/[slug]` (atalho `/p/[slug]`, com rastreamento de abertura + ntfy), `/api/clients`, `/api/invoices`, `/api/pix-config`, `/api/proposals/*` | Carteira real de clientes (zero seed fictício), MRR real (`monthly` + `yearly / 12`), geração em lote de faturas com Pix BR Code EMV, baixa de pagamentos e portal público de propostas comerciais com aceite e conversão em cliente ativo. |
| **Onda 4 — Brand Kit R2 & Estúdio de Conteúdo** | `/ativos`, `/conteudo`, `/api/assets/*`, `/api/content/*` | Upload, organização por produto/categoria e download de ativos de marca em Cloudflare R2 (`ASSETS_BUCKET`) + pipeline editorial de conteúdo com gerador de brief v2.7 (`formatMuseBrief`). |
| **Onda 5 — Pilotos & Radar (Córtex de ideias, Pilotos, Radar, Simulador) & Gumô IA** | `/cortex` (menu "Pilotos & Radar"), `/api/cortex/*`, `POST /api/ai/chat` | Córtex de ideias com score determinístico Impacto × Esforço, triagem de feedbacks de pilotos (com gerador de prompt estruturado), Radar de Concorrentes, Simulador de Precificação (MRR/ARR/Margem/Break-even) e gaveta contextual **Gumô IA** com Markdown seguro e retry 503/429. |
| **PWA Mobile-First** | `/manifest.webmanifest`, `/sw.js`, `/offline.html` | App instalável em Android e iOS (`apple-touch-icon`, `display: standalone`), bottom navigation fixa (`Cockpit`, `Clientes`, `Conteúdo`, `Pilotos`), gaveta IA `100dvh` e cabeçalhos `public/_headers`. |
| **Bloco 1 — Governança & Auto-Sync** | `GET /api/health`, `POST /api/uptime/check`, `gumo.manifest.json`, `scripts/gumo-guard.mjs` | Endpoint público de health sem dados privados, sincronização automática da coluna `version` no D1 ao checar `health_url` JSON (com fallback gracioso para HTML/texto), domínios `*.gumovibetech.com.br` e guardrails automatizados no CI. |
| **Bloco 3 — IDP, Telemetria IA & 1-Clique** | `POST /api/registry/sync`, `/api/governance/ai-usage`, `POST /api/clients/[id]/provision`, `/infra`, `/clientes` | Webhook autenticado para sync de repositórios GitHub (`repo_registry_sync`), semáforo de Drift e painel de consumo Gumô IA (`ai_telemetry_snapshots`, alerta `>= 80%`) em `/infra`, contexto de governança na Gumô IA e fluxo comercial 1-clique para emissão de licença Ed25519 ou provisionamento de tenant + cota IA. |
| **v1.2.0 — Monitoramento 24h, Celular & Widget** | `/infra` (aba Monitoramento & Celular), `GET /api/widget/status`, `GET /api/monitor/status`, `POST /api/monitor/run`, `POST /api/monitor/test-alert`, `POST /api/internal/monitor/cron` | Checagem automática a cada 15 min de Site, Flow, Bid e Docs (timeout 8s, `up`/`degraded`/`down`), histórico de 7 dias em `monitor_checks`, alertas anti-spam (queda imediata, lembrete a cada 60 min, recuperação e resumo diário 08:00 AMT) via ntfy + e-mail crítico Resend e JSON compacto para widgets Android (KWGT). |
| **v1.2.1 — Widget visual** | `/widget?token=` | Página full-bleed sem sessão para o app Web Widget do Android (04A + pill de status, grid 2x2 dos sistemas, MRR, Gumô IA e Uptime 24h, auto-refresh de 5 min, horário em `America/Cuiaba`), fora do grupo `(app)` e com bypass no Service Worker. |
| **v1.3.0 — Provisionamento real Flow + Bid & Telemetria Unificada** | `/clientes`, `/infra`, `/proposta/[slug]`, `lib/provisioning-engine.js`, `lib/catalog.js` | Provisionamento 1-clique real no Flow (`POST /api/internal/provision-tenant` com multi-empresa e cota IA) e no Bid, telemetria de IA unificada por ID estável (`tenant_ref`), propostas públicas com slug aleatório criptográfico e guarda atômica, exclusão segura de clientes sem cobranças pagas, modal de confirmação v2.7 e tema Claro/Escuro/Automático no perfil. |
| **v1.4.0 — Autopreenchimento por CNPJ** | `GET /api/cnpj/[cnpj]`, `lib/cnpj-lookup.js`, `components/cnpj-lookup-field.js` | Consulta backend autenticada em cascata (BrasilAPI → Minha Receita → CNPJ.ws, timeout 4s cada) com cache de 24h e normalização (inclui `contato_sugerido` via QSA/MEI) para cadastro em `/clientes` e modal de provisionamento. |
| **v1.5.0 — Contato da Receita + Google Maps** | `POST /api/cnpj/[cnpj]/google-places`, `lib/google-places.js`, `components/cnpj-lookup-field.js` | `email_sugerido`/`telefone_sugerido` da Receita aparecem como sugestão com aviso do contador e botão "Usar este contato" (nunca autopreenchidos). Telefone comercial opcional via Google Places API (New) Text Search, só sob demanda, com `GOOGLE_PLACES_API_KEY` (secret do Worker), trava de 30 consultas/dia em D1 (`google_places_daily_quota`: só dia + contador), zero cache do resultado (`no-store`) e atribuição "Fonte: Google Maps". |
| **v1.5.0 — Saúde dos Pilotos (Health Score)** | `/` (Cockpit), `lib/pilot-health.js`, `components/pilot-health-card.js`, `lib/governance-engine.js` | O sync de 15 min (`GET /api/internal/ai-usage` do Flow e do Bid) grava `activity[]` em `pilot_activity` (uma linha por produto + tenant; só datas e contagem). O Cockpit cruza com os clientes provisionados (`[Tenant Flow provisionado: #id]` / `[Tenant Bid provisionado: id]`) e mostra Ativo (≤ 3 dias), Atenção (4–7 dias ou onboarding < 48 h sem ação), Em risco (> 7 dias ou 0 ações após 48 h) e Sem dados, em risco primeiro, com WhatsApp do contato. Selos com ícone + texto e contraste ≥ 4.5:1. |
| **v1.5.0 — Hardening dos endpoints públicos** | `/proposta/[slug]`, `POST /api/proposals/public/[slug]/respond`, `POST /api/licenses/verify` | `lib/public-rate-limit.js` limita por hash de IP (tabela `public_rate_limits`, sob demanda); `lib/proposal-response.js` avisa o aceite/recusa por ntfy e monta o botão de contato com `COMMERCIAL_WHATSAPP` (ou e-mail). O link público mostra só o nome de quem respondeu. |

---

## 4. Modelo de Dados (Cloudflare D1 — `SCHEMA_VERSION = 7`)

Migrations idempotentes controladas exclusivamente via tabela `app_meta` (**zero `PRAGMA `**) com deduplicação de concorrência em cold start (`initializedDbs` / `inFlightMigrations`), além de migrações de integridade aditivas (`app_meta.integrity_revision` em `lib/integrity-migrations.js` para índices `UNIQUE` em `proposals.slug` e `licenses.license_key`):

- **v1:** `app_meta`, `products`, `infra_costs`
- **v2:** `licenses`, `license_events`
- **v3:** `clients`, `invoices`, `proposals`
- **v4:** `brand_assets`, `content_items`
- **v5:** `ideas`, `pilot_feedbacks`, `competitors`, `pricing_scenarios`
- **v6:** `repo_registry_sync`, `ai_telemetry_snapshots`
- **v7:** `monitor_checks` (índice `(service_id, checked_at DESC)`, retenção 7 dias), `monitor_alerts` (estado anti-spam + data do último resumo diário)
- **Integridade rev. 3 (sem mudar `SCHEMA_VERSION`):** `proposals.first_viewed_at` / `last_viewed_at` / `view_count` e `proposal_view_hits` (debounce de 60 s por proposta + hash do IP) para o rastreamento de abertura das propostas (ADR-012)

**Revisão de catálogo (dados, não schema):** depois das migrations, `syncProductCatalog` (`lib/catalog.js`) aplica uma vez por banco as correções do catálogo oficial, controladas por `app_meta.catalog_revision` (`CATALOG_REVISION = 3`; revisão 2 = cores oficiais v2.7 por produto; revisão 3 = versões mínimas Flow `v1.9.0` e Bid `v4.3.0` sem rebaixar versão maior detectada): Gumô Bid (`bid.gumovibetech.com.br`, `mooyadev/gumo-lances-web`), Gumô Docs (`docs.gumovibetech.com.br`, `mooyadev/gumo-docs`) e Gumô IA (sem o repo arquivado `mooyadev/gumo-cortex`). Para uma nova correção de catálogo, incremente `CATALOG_REVISION` em vez de `SCHEMA_VERSION`.

---

## 5. Identidade Visual e Proteções

- **Paleta v2.7 (H2):** `#09090F` / `#12131F` / `#7C3AED` / `#06B6D4`.
- **Wordmark oficial:** `BrandWordmarkNucleo` — **Gumô** (`700`, circunflexo do `ô` em `#7C3AED`) + **Núcleo** (`300`, cor neutra), sem selo `HQ`; usado por `BrandLogoNucleo` na sidebar, drawer mobile e login.
- **Símbolo oficial 04A:** 4 paths exatos em `components/brand-marks.js`, `app/icon.svg`, `public/favicon.svg`, `components/login-kinetic-canvas.js` e `public/offline.html`.
- **Marca Gumô IA:** `BrandIconGumoIA` em `components/brand-marks.js`.
- **Segurança:** zero `PRAGMA `, zero `dangerouslySetInnerHTML`, proteção SSRF (`isSafeHttpsUrl`) no monitor de uptime e validação estrita de `ALLOWED_EMAILS`.

---

## 6. Monitoramento Automático 24h (v1.2.0)

```text
Cron Trigger (*/15 * * * *)
  └─ worker-entry.mjs → scheduled(event, env, ctx)
       └─ fetch in-process: POST /api/internal/monitor/cron (Bearer NUCLEO_SYNC_TOKEN)
            └─ lib/monitor.js → runMonitorCycle()
                 ├─ probeService() x4 em paralelo (timeout 8s)
                 ├─ monitor_checks (INSERT + retenção 7 dias) e products.version
                 ├─ monitor_alerts → decideAlert() / shouldSendDailySummary()
                 └─ lib/notify-mobile.js → ntfy (NTFY_TOPIC_URL) + Resend (RESEND_API_KEY, só críticos)
```

- **Por que um wrapper:** o `@opennextjs/cloudflare` gera `.open-next/worker.js` apenas com `fetch`. O `worker-entry.mjs` reexporta o `fetch` e os Durable Objects do OpenNext e adiciona `scheduled`. Como o cron chama a própria rota Next.js in-process, o contexto Cloudflare, o D1 e as migrations via `app_meta` são os mesmos de qualquer requisição.
- **Secrets:** `NUCLEO_SYNC_TOKEN` (obrigatório para o cron e fallback permanente para integrações internas; `FLOW_PROVISION_TOKEN` e `BID_PROVISION_TOKEN` são apenas overrides opcionais), `NTFY_TOPIC_URL`, `NTFY_TOKEN` (opcional), `RESEND_API_KEY` e `RESEND_FROM` (opcionais), `WIDGET_TOKEN` (widget Android).
- **Rotas sem sessão protegidas por token:** `GET /api/widget/status` e a página visual `/widget` (v1.2.1, app Web Widget Android 4x2/4x3, mesma validação `resolveWidgetAccess`) (`WIDGET_TOKEN`, somente leitura do D1, nunca disparam checagens externas) e `POST /api/internal/monitor/cron` (`NUCLEO_SYNC_TOKEN`). Ambas são *fail-closed* e comparam tokens em tempo constante.

