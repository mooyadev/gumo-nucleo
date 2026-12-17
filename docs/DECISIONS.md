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
