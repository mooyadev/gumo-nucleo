# Changelog — Gumô Núcleo

Todas as entregas relevantes do **Gumô Núcleo** (`mooyadev/gumo-nucleo`) registradas com base no histórico real do repositório.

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
