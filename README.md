# Gumô Núcleo — Central Interna da Gumô Vibe Tech

Central operacional interna e exclusiva do fundador da **Gumô Vibe Tech**, construída em **JavaScript puro (`.js`)**, Next.js (App Router), React 19, `@opennextjs/cloudflare` e Cloudflare D1.

## Onda 1 — Fundação & Cockpit

- **Identidade Visual v2.7 (Paleta H2):** Modo Escuro nativo (`#09090F` / `#12131F` / `#7C3AED` / `#06B6D4`) + alternância para Modo Claro salva em cookie `gumo_theme` renderizado no SSR sem flash branco.
- **Marcas SVG Oficiais:** `BrandLogoNucleo` (símbolo **04A Modular Engine**), `BrandIconGumoIA` (símbolo modular **G** + estrela de 4 pontas), `app/icon.svg` e `public/favicon.svg`.
- **Autenticação Exclusiva:** Google OAuth 2.0 leve (`/api/auth/google`, `/api/auth/google/callback`, `/api/auth/logout`) com allowlist estrita (`ALLOWED_EMAILS`, padrão `gumovibetech@gmail.com`) e cookie `HttpOnly` assinado via **HMAC-SHA256** (Web Crypto API).
- **Login 50/50:** Coluna esquerda `#12131F` com botão Google + coluna direita `#09090F` com `<canvas>` 60fps dot-matrix cinético e símbolo **04A** animado (clique para repetir).
- **Shell & Produtividade:** Sidebar responsiva (drawer oculto no mobile `<= 900px`), estado otimista `pendingPath`, skeleton Paleta H2 (`app/(app)/loading.js`), Busca Global (`⌘K`) e drawer contextual **Gumô IA**.
- **D1 & Cockpit Executivo:** Migrações idempotentes automáticas em `lib/db.js` (tabela `app_meta` + cache por isolate), 4 KPIs reais, monitoramento de uptime (`POST /api/uptime/check` com timeout de 5s) e CRUD completo em `/infra`.

## Configuração Cloudflare Workers & D1

1. Crie o banco D1 e copie o `database_id` gerado para `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create gumo-nucleo-db
   ```
2. Copie `.env.example` para `.dev.vars` (desenvolvimento local) ou configure como Secrets no painel da Cloudflare Workers:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `SESSION_SECRET` (mínimo 32 caracteres aleatórios)
   - `ALLOWED_EMAILS` (padrão: `gumovibetech@gmail.com`)
   - `GEMINI_API_KEY` *(opcional — ativa respostas ao vivo no drawer Gumô IA)*
   - `NUCLEO_SYNC_TOKEN` *(obrigatório para o monitoramento automático a cada 15 min via Cron Trigger)*
   - `NTFY_TOPIC_URL` / `NTFY_TOKEN` *(push no celular via ntfy — token opcional)*
   - `COMMERCIAL_WHATSAPP` *(opcional — número com DDD do botão de contato em `/proposta/[slug]`; sem ele, o botão abre e-mail)*
   - `RESEND_API_KEY` / `RESEND_FROM` *(opcional — e-mail crítico de queda para `gustavo@gumovibetech.com.br`)*
   - `WIDGET_TOKEN` *(token do widget Android em `GET /api/widget/status`)*
3. Cadastre no Google Cloud Console a URI de redirecionamento autorizado:
   - Local: `http://localhost:3000/api/auth/google/callback`
   - Produção: `https://nucleo.gumovibetech.com.br/api/auth/google/callback`

## Validação Local

```bash
node --test tests/onda1.test.mjs
```