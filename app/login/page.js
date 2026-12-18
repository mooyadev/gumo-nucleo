import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { BrandLogoNucleo } from "@/components/brand-marks";
import { LoginKineticCanvas } from "@/components/login-kinetic-canvas";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Login · Central Interna",
};

const ERROR_MESSAGES = {
  unauthorized_email: {
    title: "Acesso restrito ao fundador",
    description:
      "O e-mail autenticado não está na allowlist interna da Gumô Vibe Tech. Utilize a conta oficial autorizada.",
  },
  oauth_not_configured: {
    title: "Google OAuth não configurado",
    description:
      "Defina GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e SESSION_SECRET nas variáveis do Worker ou em .dev.vars.",
  },
  invalid_state: {
    title: "Sessão de autenticação expirada",
    description:
      "A validação de segurança (CSRF state) falhou ou expirou. Tente continuar com Google novamente.",
  },
  oauth_cancelled: {
    title: "Autenticação cancelada",
    description: "O login com Google foi interrompido antes da conclusão.",
  },
  oauth_failed: {
    title: "Falha ao autenticar com Google",
    description:
      "Não foi possível concluir a troca de credenciais OAuth. Verifique as URIs autorizadas no Google Cloud Console.",
  },
};

export default async function LoginPage({ searchParams }) {
  const user = await getUser();
  if (user) {
    redirect("/");
  }

  const params = (await searchParams) || {};
  const errorKey = typeof params.error === "string" ? params.error : "";
  const attemptedEmail = typeof params.attempted === "string" ? params.attempted : "";
  const errorInfo = errorKey ? ERROR_MESSAGES[errorKey] || ERROR_MESSAGES.oauth_failed : null;

  return (
    <main className="login-shell">
      <section className="login-left" aria-label="Autenticação da Central Interna">
        <div className="login-header-bar">
          <BrandLogoNucleo size={32} />
          <span className="login-env-tag">USO INTERNO · v2.7</span>
        </div>

        <div className="login-card-core">
          <div className="login-eyebrow">
            <span className="login-eyebrow-dot" aria-hidden="true" />
            <span>Gumô Vibe Tech · Central Interna</span>
          </div>

          <h1 className="login-title">Central Interna</h1>
          <p className="login-subtitle">
            Cockpit operacional exclusivo para monitorar produtos, custos de infraestrutura e
            governança da fábrica de software.
          </p>

          {errorInfo && (
            <div className="login-error-box" role="alert">
              <span className="login-error-title">{errorInfo.title}</span>
              <span>{errorInfo.description}</span>
              {attemptedEmail && (
                <div className="mono" style={{ marginTop: 6, fontSize: 12, opacity: 0.9 }}>
                  Conta recusada: {attemptedEmail}
                </div>
              )}
            </div>
          )}

          <a href="/api/auth/google" className="login-google-btn">
            <span className="login-google-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                <path
                  d="M21.805 12.23c0-.68-.06-1.36-.18-2.02H12v3.83h5.5a4.71 4.71 0 0 1-2.04 3.09v2.56h3.3c1.93-1.78 3.045-4.4 3.045-7.46Z"
                  fill="#4285F4"
                />
                <path
                  d="M12 22c2.76 0 5.08-.91 6.77-2.48l-3.3-2.56c-.92.62-2.09.99-3.47.99-2.67 0-4.93-1.8-5.74-4.22H2.85v2.64A10.22 10.22 0 0 0 12 22Z"
                  fill="#34A853"
                />
                <path
                  d="M6.26 13.73A6.13 6.13 0 0 1 5.94 12c0-.6.11-1.18.32-1.73V7.63H2.85A10.22 10.22 0 0 0 1.78 12c0 1.65.4 3.21 1.07 4.37l3.41-2.64Z"
                  fill="#FBBC05"
                />
                <path
                  d="M12 6.05c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.07 2.99 14.76 2 12 2a10.22 10.22 0 0 0-9.15 5.63l3.41 2.64c.81-2.42 3.07-4.22 5.74-4.22Z"
                  fill="#EA4335"
                />
              </svg>
            </span>
            <span>Continuar com Google</span>
          </a>

          <div className="login-allowlist-note">
            <strong>Proteção por allowlist estrita:</strong> apenas contas autorizadas pelo
            fundador conseguem emitir sessão assinada (HMAC-SHA256) neste painel.
          </div>
        </div>

        <footer className="login-footer">
          <span>© Gumô Vibe Tech</span>
          <span className="mono">Cloudflare Workers · D1</span>
        </footer>
      </section>

      <section className="login-right" aria-label="Identidade visual cinética 04A">
        <LoginKineticCanvas />
      </section>
    </main>
  );
}
