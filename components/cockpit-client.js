"use client";

import { useState } from "react";
import Link from "next/link";
import { PilotHealthCard } from "@/components/pilot-health-card";
import {
  calculateMonthlyInfraCents,
  calculateNetProfitCents,
  buildUnmonitoredLegend,
  calculateProductHealthSummary,
  formatBRLFromCents,
  isSafeHttpsUrl,
  toMonthlyCostCents,
} from "@/lib/metrics";
import { CheckIcon, ExternalLinkIcon, RefreshIcon } from "@/components/icons";

const PRODUCT_STATUS_LABELS = {
  producao: { label: "Produção", className: "pill-success" },
  piloto: { label: "Piloto", className: "pill-cyan" },
  desenvolvimento: { label: "Desenvolvimento", className: "pill-accent" },
  planejado: { label: "Planejado", className: "" },
  pausado: { label: "Pausado", className: "pill-warning" },
};

function getHealthBadge(product) {
  const hasUrl = isSafeHttpsUrl(product.health_url);
  if (!hasUrl) {
    return { label: "Sem monitor", className: "" };
  }

  const code = product.last_http_status;
  if (code === null || code === undefined || code === "") {
    return { label: "Aguardando check", className: "pill-warning" };
  }

  const numeric = Number(code);
  if (numeric >= 200 && numeric < 400) {
    return { label: `Online · ${numeric}`, className: "pill-success" };
  }
  if (numeric >= 400 && numeric < 600) {
    return { label: `Alerta · ${numeric}`, className: "pill-warning" };
  }
  return { label: "Offline / Timeout", className: "pill-danger" };
}

function formatCheckedAt(isoString) {
  if (!isoString) return "Nunca testado";
  try {
    const date = new Date(isoString);
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(date);
  } catch {
    return isoString;
  }
}

export function CockpitClient({
  initialProducts = [],
  initialInfraCosts = [],
  initialMrrCents = 0,
  activeClientsCount = 0,
  dbReady = true,
  dbError = null,
  pilotHealth = null,
}) {
  const [products, setProducts] = useState(initialProducts);
  const [checkingUptime, setCheckingUptime] = useState(false);
  const [uptimeFeedback, setUptimeFeedback] = useState("");
  const [copiedId, setCopiedId] = useState("");

  const mrrCents = Number.isFinite(Number(initialMrrCents))
    ? Math.max(0, Math.round(Number(initialMrrCents)))
    : 0;
  const infraMonthlyCents = calculateMonthlyInfraCents(initialInfraCosts);
  const netProfitCents = calculateNetProfitCents(mrrCents, infraMonthlyCents);
  const health = calculateProductHealthSummary(products);
  const healthAlertCount = health.offlineCount + health.degradedCount;
  const productionProducts = products.filter((p) => p.status === "producao");
  const roadmapProducts = products.filter((p) => p.status !== "producao");
  const unmonitoredLegend = buildUnmonitoredLegend(products);

  const activeInfraCount = initialInfraCosts.filter(
    (c) => String(c.status || "").toLowerCase() === "ativo"
  ).length;

  const handleCheckUptime = async (productId = "") => {
    if (checkingUptime) return;
    setCheckingUptime(true);
    setUptimeFeedback("");

    try {
      const res = await fetch("/api/uptime/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(productId ? { productId } : {}),
      });
      const data = await res.json();
      if (!res.ok) {
        setUptimeFeedback(data?.error || "Erro ao testar uptime.");
      } else {
        if (Array.isArray(data.products)) {
          setProducts(data.products);
        }
        const count = Number(data.checkedCount || 0);
        const synced = Number(data.syncedVersionsCount || 0);
        const syncSuffix =
          synced > 0
            ? ` (${synced} versão${synced > 1 ? "ões" : ""} sincronizada${synced > 1 ? "s" : ""})`
            : "";
        setUptimeFeedback(
          count > 0
            ? `Uptime verificado em ${count} produto${count > 1 ? "s" : ""}${syncSuffix} e gravado no D1.`
            : "Nenhum produto com health_url HTTPS configurada para testar."
        );
      }
    } catch {
      setUptimeFeedback("Falha de rede ao chamar /api/uptime/check.");
    } finally {
      setCheckingUptime(false);
    }
  };

  const handleCopyUrl = async (product) => {
    if (!product.prod_url) return;
    try {
      await navigator.clipboard.writeText(product.prod_url);
      setCopiedId(product.id);
      setTimeout(() => {
        setCopiedId((current) => (current === product.id ? "" : current));
      }, 1800);
    } catch {
      // Fallback silencioso se clipboard API não estiver disponível
    }
  };

  const renderProductCard = (product) => {
    const statusInfo = PRODUCT_STATUS_LABELS[product.status] || {
      label: product.status || "Planejado",
      className: "",
    };
    const healthBadge = getHealthBadge(product);
    const isCopied = copiedId === product.id;

    return (
      <article key={product.id} className="product-card">
        <div className="product-card-top">
          <div className="product-identity">
            <span
              className="product-accent-dot"
              style={{
                backgroundColor: product.accent || "#7C3AED",
                boxShadow: `0 0 12px ${product.accent || "#7C3AED"}80`,
              }}
              aria-hidden="true"
            />
            <div>
              <h3 className="product-name">{product.name}</h3>
              <div className="product-type">
                {product.type} · <span className="mono">{product.version}</span>
              </div>
            </div>
          </div>
          <span className={`pill ${statusInfo.className}`}>
            <span className="pill-dot" />
            {statusInfo.label}
          </span>
        </div>

        <div className="product-metrics-row">
          <div>
            <div className="metric-mini-label">Uptime</div>
            <div className="metric-mini-value">
              <span className={`pill ${healthBadge.className}`} style={{ padding: "2px 7px" }}>
                {healthBadge.label}
              </span>
            </div>
          </div>
          <div>
            <div className="metric-mini-label">Latência</div>
            <div className="metric-mini-value mono">
              {product.last_latency_ms != null ? `${product.last_latency_ms} ms` : "—"}
            </div>
          </div>
          <div>
            <div className="metric-mini-label">Último check</div>
            <div className="metric-mini-value mono" style={{ fontSize: 11 }}>
              {formatCheckedAt(product.last_checked_at)}
            </div>
          </div>
        </div>

        <div className="product-url-row">
          <span className="product-url-text mono">
            {product.prod_url || "URL de produção ainda não definida"}
          </span>
          {product.prod_url && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => handleCopyUrl(product)}
            >
              {isCopied ? <><CheckIcon /> Copiado</> : "Copiar"}
            </button>
          )}
        </div>

        <div className="product-card-actions">
          <span className="mono" style={{ fontSize: 11.5, color: "var(--text-tertiary)" }}>
            {product.repo || product.slug}
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            {product.prod_url && (
              <a
                href={product.prod_url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm"
              >
                Abrir <ExternalLinkIcon />
              </a>
            )}
            {isSafeHttpsUrl(product.health_url) && dbReady && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={checkingUptime}
                onClick={() => handleCheckUptime(product.id)}
              >
                Ping
              </button>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Cockpit Executivo</h1>
          <p className="page-subtitle">
            Visão consolidada da Gumô Vibe Tech — finanças reais, infraestrutura ativa e saúde em
            tempo real dos produtos.
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link href="/infra" className="btn">
            Gerenciar Produtos &amp; Infra
          </Link>
        </div>
      </div>

      {!dbReady && dbError && (
        <div className="alert-banner" role="status">
          <strong>Modo somente leitura (D1 pendente):</strong> {dbError}
        </div>
      )}

      {uptimeFeedback && (
        <div className="alert-banner is-info" role="status">
          {uptimeFeedback}
        </div>
      )}

      {/* 4 KPI Cards */}
      <section className="kpi-grid" aria-label="Indicadores executivos">
        <article className="kpi-card" style={{ "--kpi-accent": "#7C3AED" }}>
          <div className="kpi-label">
            <span>MRR Ativo</span>
            <span className="pill mono">
              {activeClientsCount} {activeClientsCount === 1 ? "ativo" : "ativos"}
            </span>
          </div>
          <div className="kpi-value mono">{formatBRLFromCents(mrrCents)}</div>
          <div className="kpi-meta">
            Clientes ativos (mensal + anual ÷ 12) ·{" "}
            <Link
              href="/clientes"
              style={{ color: "var(--accent)", fontWeight: 600, whiteSpace: "nowrap" }}
            >
              Abrir carteira →
            </Link>
          </div>
        </article>

        <article className="kpi-card" style={{ "--kpi-accent": "#06B6D4" }}>
          <div className="kpi-label">
            <span>Custo de Infra / Mês</span>
            <span className="pill mono">{activeInfraCount} ativos</span>
          </div>
          <div className="kpi-value mono">{formatBRLFromCents(infraMonthlyCents)}</div>
          <div className="kpi-meta">Custos mensais + anuais ÷ 12</div>
        </article>

        <article
          className="kpi-card"
          style={{ "--kpi-accent": netProfitCents >= 0 ? "#10B981" : "#EF4444" }}
        >
          <div className="kpi-label">
            <span>Lucro Líquido Real</span>
            <span className="pill mono">MRR − Infra</span>
          </div>
          <div
            className={`kpi-value mono ${netProfitCents >= 0 ? "is-positive" : "is-negative"}`}
          >
            {formatBRLFromCents(netProfitCents)}
          </div>
          <div className="kpi-meta">Resultado operacional líquido mensal atual</div>
        </article>

        <article className="kpi-card" style={{ "--kpi-accent": "#10B981" }}>
          <div className="kpi-label">
            <span>Saúde dos Produtos</span>
            <span className="pill mono">
              {health.monitoredCount} {health.monitoredCount === 1 ? "monitorado" : "monitorados"}
            </span>
          </div>
          <div className="kpi-value mono">
            {health.onlineCount}/{health.monitoredCount}{" "}
            <span className="kpi-value-suffix">online</span>
          </div>
          <div className="kpi-meta">
            {[
              healthAlertCount > 0
                ? `${healthAlertCount} em alerta`
                : health.monitoredCount > 0 && health.uncheckedCount === 0
                ? "Todos respondendo"
                : null,
              health.uncheckedCount > 0 ? `${health.uncheckedCount} aguardando check` : null,
              ...unmonitoredLegend,
            ]
              .filter(Boolean)
              .join(" · ") || "Nenhum produto com health_url configurada"}
          </div>
        </article>
      </section>

      {/* Saúde dos Pilotos (Health Score de uso — Flow + Bid) */}
      {dbReady && pilotHealth && <PilotHealthCard rows={pilotHealth.rows} error={pilotHealth.error} />}

      {/* Grid de Saúde dos Produtos */}
      <section aria-label="Saúde dos Produtos">
        <div className="section-header">
          <div>
            <h2 className="section-title">Saúde dos Produtos</h2>
            <p className="section-desc">
              Catálogo oficial do ecossistema Gumô com versão, latência e checagem ativa de uptime
              (timeout 5s).
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => handleCheckUptime()}
            disabled={checkingUptime || !dbReady}
          >
            {checkingUptime ? "Testando uptime..." : <><RefreshIcon /> Testar uptime agora</>}
          </button>
        </div>

        <div className="products-group">
          <div className="products-group-header">
            <h3 className="products-group-title">Em produção</h3>
            <span className="pill mono">{productionProducts.length}</span>
          </div>
          <div className="products-grid is-production">
            {productionProducts.map(renderProductCard)}
          </div>
        </div>

        {roadmapProducts.length > 0 && (
          <div className="products-group">
            <div className="products-group-header">
              <h3 className="products-group-title">Pilotos &amp; Roadmap</h3>
              <span className="pill mono">{roadmapProducts.length}</span>
            </div>
            <div className="products-grid is-roadmap">
              {roadmapProducts.map(renderProductCard)}
            </div>
          </div>
        )}
      </section>

      {/* Resumo de Custos Ativos */}
      <section className="card" aria-label="Resumo de custos de infraestrutura">
        <div className="section-header" style={{ marginBottom: 12 }}>
          <div>
            <h2 className="section-title">Custos de Infra &amp; Domínios</h2>
            <p className="section-desc">
              Resumo dos itens cadastrados no D1 que compõem o KPI mensal.
            </p>
          </div>
          <Link href="/infra" className="btn btn-sm">
            Editar em Playbooks &amp; Infra →
          </Link>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Serviço / Domínio</th>
                <th>Ciclo</th>
                <th>Valor Original</th>
                <th>Impacto Mensal</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {initialInfraCosts.map((item) => (
                <tr key={item.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{item.name}</div>
                    {item.renew_info && (
                      <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                        {item.renew_info}
                      </div>
                    )}
                  </td>
                  <td className="mono">{item.cycle}</td>
                  <td className="mono">{formatBRLFromCents(item.cost_cents)}</td>
                  <td className="mono" style={{ fontWeight: 600 }}>
                    {formatBRLFromCents(toMonthlyCostCents(item))}
                  </td>
                  <td>
                    <span
                      className={`pill ${
                        item.status === "ativo"
                          ? "pill-success"
                          : item.status === "pausado"
                          ? "pill-warning"
                          : ""
                      }`}
                    >
                      {item.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
