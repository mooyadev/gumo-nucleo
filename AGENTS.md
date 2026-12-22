# AGENTS.md — Regras Permanentes da Gumô Vibe Tech (`mooyadev/gumo-nucleo`)

Este documento define as diretrizes permanentes e inegociáveis para qualquer pessoa ou agente de IA que atue no repositório **`mooyadev/gumo-nucleo`** (**Gumô Núcleo** — Central operacional interna e exclusiva do fundador da **Gumô Vibe Tech**).

---

## 1. Arquitetura Híbrida Gumô Vibe Tech

- A Gumô Vibe Tech opera em **arquitetura híbrida**:
  - **Borda / Nuvem (Cloudflare Workers + OpenNext + D1 + R2):** central operacional, motor de licenças Ed25519, financeiro/MRR, Brand Kit em R2, Estúdio de Conteúdo e Córtex & Pilotos.
  - **Local-First / PWA Mobile-First:** aplicativo instalável (Android + iOS) com `public/manifest.webmanifest`, `public/sw.js` (network-first com fallback `/offline.html`), bottom navigation mobile e gaveta Gumô IA em `100dvh`.
- **Confidencialidade estrita:** o Gumô Núcleo é um sistema **interno** (`visibility: "internal"`). Apenas rotas explicitamente públicas (`/login`, `/proposta/[slug]` e seu atalho `/p/[slug]`, `/api/licenses/verify`, `/api/licenses/public-key`, `/api/proposals/public/[slug]` e `GET /api/health`) operam sem sessão; `GET /api/widget/status` e a página `/widget` (`WIDGET_TOKEN` via `?token=`) e `POST /api/internal/monitor/cron` (`NUCLEO_SYNC_TOKEN`) operam sem sessão mas exigem token validado em tempo constante (*fail-closed*); todas as demais exigem sessão HMAC-SHA256 válida dentro de `ALLOWED_EMAILS`.
- **Integrações internas (v1.3.0):** provisionamento 1-clique no Flow e no Bid (`POST /api/internal/provision-tenant`) e telemetria de IA (`GET /api/internal/ai-usage` do Flow e do Bid, também no cron de 15 min) usam `Authorization: Bearer`. `FLOW_PROVISION_TOKEN` / `BID_PROVISION_TOKEN` são apenas overrides opcionais — `NUCLEO_SYNC_TOKEN` é sempre o fallback e nunca pode ser removido. A página `/widget` mantém `?token=` (widget Android já configurado).
- **Health público sem vazamento:** `GET /api/health` responde HTTP `200` com `{ status, product, version, domain, timestamp }` e **ZERO** dados privados (sem clientes, MRR, licenças ou secrets).

---

## 2. Identidade Visual — Paleta Oficial v2.7 (Paleta H2)

Preserve rigorosamente os tokens oficiais da paleta **v2.7** (Modo Escuro nativo H2 + alternância para Modo Claro salva em cookie `gumo_theme` sem flash):

| Token / Cor | Hex | Uso |
| --- | --- | --- |
| `--bg` / `--noite` | `#09090F` | Fundo principal escuro e `theme_color` do PWA |
| `--surface` / `--noite-card` | `#12131F` | Superfície de cards, sidebar e painéis |
| `--claro` | `#F7F8FC` | Fundo do Modo Claro |
| `--accent` / `--violeta` | `#7C3AED` (`#C4B5FD` light) | **Acento oficial do Gumô Núcleo / Gumô Vibe Tech** |
| `--cyan` / `--ciano` | `#06B6D4` (`#67E8F9` light) | **Gumô IA** / badges de telemetria e estrela 4 pontas |
| `--azul-flow` | `#2563EB` | **Gumô Flow** |
| `--success` / `--esmeralda` | `#10B981` | **Gumô Bid** / uptime online e lucro positivo |
| `--warning` / `--ambar` | `#D97706` / `#F59E0B` | **Gumô Radar** / alertas |
| `--fucsia` | `#DB2777` | Token reservado da paleta v2.7 |

- **Tipografia oficial:** `Plus Jakarta Sans` (display/UI) e `JetBrains Mono` (KPIs, valores BRL, chaves Ed25519, URLs e versões).
- **Sem emojis na interface:** Proibido usar emojis Unicode na interface do produto (botões, badges, títulos, labels e estados vazios); usar sempre ícones SVG monocromáticos do design system (`components/icons.js`).

---

## 3. Símbolo Oficial 04A — 4 Paths Exatos (Intocáveis)

O símbolo modular **04A** (`viewBox="0 0 100 100"`) possui **exatamente 4 `<path>`**. Nunca simplifique, arredonde ou substitua sua geometria em `components/brand-marks.js`, `app/icon.svg`, `public/favicon.svg`, `components/login-kinetic-canvas.js`, `public/offline.html` ou nos ícones PWA:

1. **Quadrante superior esquerdo:**
   ```text
   M 0 45.50 A 45.50 45.50 0 0 1 45.50 0 L 45.50 18.50 A 27.00 27.00 0 0 0 18.50 45.50 Z
   ```
2. **Quadrante superior direito:**
   ```text
   M 100 0 A 45.50 45.50 0 0 1 54.50 45.50 L 54.50 27.00 A 27.00 27.00 0 0 0 81.50 0 Z
   ```
3. **Quadrante inferior esquerdo:**
   ```text
   M 0 54.50 A 45.50 45.50 0 0 1 45.50 100 L 27.00 100 A 27.00 27.00 0 0 0 0 73.00 Z
   ```
4. **Peça "L" inferior direita (`#7C3AED`):**
   ```text
   M 81.50 54.50 L 100 54.50 L 100 100 L 54.50 100 L 54.50 81.50 L 81.50 81.50 Z
   ```

---

## 4. `GumoIaMark` (`BrandIconGumoIA`), Markdown Seguro e Retry 503/429

- **Marca oficial da Gumô IA (`components/brand-marks.js` — `BrandIconGumoIA` / `GumoIaMark`):** preserve integralmente os 3 paths oficiais (`viewBox="0 0 36 36"`):
  - Arco modular do G (`currentColor`): `M27.6 10.4A12.5 12.5 0 1 0 22.8 29.5`
  - Peça modular em L (`#7C3AED`): `M20 18.2H29.5V25.2C29.5 27.6 27.6 29.5 25.2 29.5H23.8`
  - Estrela diamante de 4 pontas (`#06B6D4`): `M17.5 11.8L18.85 16.15L23.2 17.5L18.85 18.85L17.5 23.2L16.15 18.85L11.8 17.5L16.15 16.15L17.5 11.8Z`
- **Markdown seguro na gaveta IA:** renderização exclusivamente via parser declarativo (`lib/markdown.js` → React em `components/gumo-ia-drawer.js`), bloqueando links inseguros e com **ZERO `dangerouslySetInnerHTML`**.
- **Retry automático 503/429:** chamadas à Gemini Interactions API v1 (`lib/gumo-ia.js`) devem preservar o retry automático para HTTP `503` e `429` e o fallback seguro quando `GEMINI_API_KEY` não estiver configurada.

---

## 5. PWA Mobile-First (Intocável)

- Preserve integralmente `public/manifest.webmanifest`, `public/sw.js`, `public/offline.html`, `public/_headers`, `public/icons/*` (192, 512, maskable-512, apple-touch-icon 180), `components/pwa-register.js`, a barra inferior mobile (`mobile-bottom-nav`) e o drawer Gumô IA `100dvh`.
- Nunca cacheie respostas de `/api/*` nem rotas autenticadas sensíveis no Service Worker.

---

## 6. Domínios Oficiais e Sincronização do Ecossistema

- **Domínios oficiais:** utilize exclusivamente `*.gumovibetech.com.br` — produção oficial do Núcleo: `https://nucleo.gumovibetech.com.br` e health: `https://nucleo.gumovibetech.com.br/api/health`.
- **Bloqueio de `.workers.dev`:** é **proibido** manter URLs hardcoded `*.workers.dev` no código de produção, seeds, placeholders ou configuração (exceção apenas em testes ou linhas comentadas com `legacy-fallback`).
- **Auto-sync de versões no Cockpit:** `POST /api/uptime/check` lê o JSON de cada `health_url` e sincroniza automaticamente a coluna `version` no D1 quando presente, com fallback gracioso para endpoints que retornam HTML/texto.
- **Contato interno oficial:** `gustavo@gumovibetech.com.br` no manifesto. Preserve o fallback de autenticação `ALLOWED_EMAILS` (`DEFAULT_ALLOWED_EMAIL` em `lib/auth-core.js`) e o padrão Pix configurável para não quebrar o acesso do fundador.

---

## 7. Banco de Dados Cloudflare D1 e Segurança

- **ZERO `PRAGMA `:** é **estritamente proibido** executar `PRAGMA ` (ou `pragma_table_info`) em SQL, migrations ou JS/TS — Cloudflare D1 proíbe. Versione o schema exclusivamente via `app_meta` (`SCHEMA_VERSION = 7`).
- **ZERO `dangerouslySetInnerHTML`:** proibido em todo o repositório.
- **Sem dados financeiros fictícios em seed:** clientes, faturas e propostas iniciam zerados para preservar MRR e Lucro Líquido 100% reais.

---

## 8. Proteção de `wrangler.jsonc`

- **NUNCA** altere, renomeie ou remova:
  - `name: "gumo-nucleo"`
  - `keep_vars: true`
  - Binding D1 `DB` (`gumo-nucleo-db`)
  - Binding R2 `ASSETS_BUCKET` (`gumo-nucleo-assets`)
  - Binding `ASSETS` e `WORKER_SELF_REFERENCE`
- **Monitoramento 24h (v1.2.0):** preserve `main: "worker-entry.mjs"` (wrapper de `.open-next/worker.js` com handler `scheduled`) e `triggers.crons: ["*/15 * * * *"]`. O `worker-entry.mjs` só pode ter named exports que sejam handlers/classes (Durable Objects do OpenNext); constantes exportadas impedem o runtime do Workers de iniciar.

---

## 9. Governança de Git, Versões e CI

- **Fluxo obrigatório:** crie sempre uma branch descritiva a partir de `main` e abra **1 Pull Request** direcionado a `main`.
- **ZERO auto-merge:** **NUNCA** faça auto-merge, push direto ou `force-push` em `main`.
- **Sincronização de versão:** `gumo.manifest.json` (`version`), `package.json` (`version`) e `GET /api/health` (`version`) devem estar sempre idênticos.
- **Documentação viva:** mantenha `docs/ARCHITECTURE.md`, `docs/CHANGELOG.md` e `docs/DECISIONS.md` sincronizados com o código real.
- **CI Guard obrigatório:** toda mudança deve passar em `npm run guard`, `npm test` e no workflow `.github/workflows/gumo-guard.yml`.
