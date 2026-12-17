import { Symbol04A } from "@/components/brand-marks";
import { getReadyDb } from "@/lib/db";
import { resolveWidgetAccess } from "@/lib/monitor";
import { getMonitorEnv } from "@/lib/monitor-server";
import { WIDGET_REFRESH_SECONDS, buildWidgetViewModel } from "@/lib/widget-view";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Widget",
  robots: { index: false, follow: false },
  // O token viaja na URL: nunca enviar Referer ao abrir links externos
  referrer: "no-referrer",
};

const NUCLEO_URL = "https://nucleo.gumovibetech.com.br";

/**
 * Página visual para Web Widget Android (4x2 / 4x3), full-bleed e sem sessão.
 * Fora do grupo (app): sem login Google nem sidebar; acesso exclusivo por ?token= (WIDGET_TOKEN).
 */
export default async function WidgetPage({ searchParams }) {
  const params = (await searchParams) || {};
  const rawToken = Array.isArray(params.token) ? params.token[0] : params.token;
  const env = await getMonitorEnv();

  const access = await resolveWidgetAccess({
    token: typeof rawToken === "string" ? rawToken : "",
    widgetToken: env.WIDGET_TOKEN,
    getDb: getReadyDb,
  });

  if (!access.authorized) {
    return (
      <main className="gw-root gw-root-locked">
        <div className="gw-locked" role="alert">
          Acesso restrito — token inválido
        </div>
      </main>
    );
  }

  const view = buildWidgetViewModel(access.payload);

  return (
    <main className="gw-root">
      <meta httpEquiv="refresh" content={String(WIDGET_REFRESH_SECONDS)} />
      <a className="gw-link" href={NUCLEO_URL} target="_blank" rel="noopener noreferrer">
        <header className="gw-header">
          <span className="gw-brand">
            <Symbol04A size={18} className="gw-symbol" />
            <strong>Gumô Núcleo</strong>
          </span>
          <span className={`gw-pill is-${view.overallTone}`}>{view.overallLabel}</span>
          <time className="gw-time" dateTime={access.payload?.checked_at || undefined}>
            {view.checkedTime}
          </time>
        </header>

        {access.error && <p className="gw-error">{access.error}</p>}

        <section className="gw-grid" aria-label="Status dos sistemas">
          {view.services.map((service) => (
            <article key={service.id} className={`gw-card is-${service.tone}`}>
              <div className="gw-card-head">
                <span className={`gw-dot is-${service.tone}`} aria-hidden="true" />
                <span className="gw-name">{service.name}</span>
              </div>
              <div className="gw-meta">
                <span>{service.version}</span>
                <span>{service.latency}</span>
              </div>
            </article>
          ))}
        </section>

        <footer className="gw-footer">
          <span>
            MRR <b>{view.footer.mrr}</b>
          </span>
          <span>
            Gumô IA <b>{view.footer.ai}</b>
          </span>
          <span>
            Uptime 24h <b>{view.footer.uptime}</b>
          </span>
        </footer>
      </a>
    </main>
  );
}
