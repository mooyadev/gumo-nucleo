import Link from "next/link";

export function WavePlaceholder({
  wave,
  section,
  title,
  description,
  deliverables = [],
  architectureNote = "",
}) {
  return (
    <div>
      <div className="page-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <span className="pill pill-accent mono">{wave}</span>
            <span className="pill mono">{section}</span>
          </div>
          <h1 className="page-title">{title}</h1>
          <p className="page-subtitle">{description}</p>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link href="/" className="btn">
            ← Voltar ao Cockpit
          </Link>
          <Link href="/infra" className="btn btn-primary">
            Abrir Playbooks &amp; Infra
          </Link>
        </div>
      </div>

      <section className="wave-hero-card">
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
          <span className="pill pill-cyan mono">Módulo Reservado</span>
          <span className="mono" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
            Ativação programada na {wave}
          </span>
        </div>

        <h2 className="section-title" style={{ fontSize: 19, marginBottom: 6 }}>
          Escopo planejado para {title}
        </h2>
        <p className="section-desc" style={{ maxWidth: 720 }}>
          A rota já está provisionada no shell autenticado, na navegação lateral e na busca global
          (⌘K) para garantir evolução incremental sem 404 ou quebra de arquitetura.
        </p>

        <div className="wave-list">
          {deliverables.map((item) => (
            <div key={item.title} className="wave-list-item">
              <strong>{item.title}</strong>
              <span style={{ color: "var(--text-secondary)" }}>{item.detail}</span>
            </div>
          ))}
        </div>

        {architectureNote && (
          <div className="alert-banner is-info" style={{ marginBottom: 0 }}>
            <strong>Nota de arquitetura:</strong> {architectureNote}
          </div>
        )}
      </section>
    </div>
  );
}
