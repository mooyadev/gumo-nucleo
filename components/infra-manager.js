"use client";

import { useState } from "react";
import {
  calculateMonthlyInfraCents,
  formatBRLFromCents,
  parseBRLToCents,
  toMonthlyCostCents,
} from "@/lib/metrics";

const EMPTY_PRODUCT = {
  name: "",
  type: "SaaS",
  version: "v0.1.0",
  status: "planejado",
  accent: "#7C3AED",
  prod_url: "",
  health_url: "",
  repo: "",
};

const EMPTY_COST = {
  name: "",
  amountBrl: "0,00",
  cycle: "mensal",
  renew_info: "",
  status: "ativo",
};

export function InfraManager({
  initialProducts = [],
  initialInfraCosts = [],
  dbReady = true,
  dbError = null,
}) {
  const [activeTab, setActiveTab] = useState("products");
  const [products, setProducts] = useState(initialProducts);
  const [infraCosts, setInfraCosts] = useState(initialInfraCosts);

  const [newProduct, setNewProduct] = useState(EMPTY_PRODUCT);
  const [newCost, setNewCost] = useState(EMPTY_COST);
  const [editingProductId, setEditingProductId] = useState(null);
  const [editProductForm, setEditProductForm] = useState(null);
  const [editingCostId, setEditingCostId] = useState(null);
  const [editCostForm, setEditCostForm] = useState(null);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState({ type: "", text: "" });

  const monthlyInfraCents = calculateMonthlyInfraCents(infraCosts);

  const notify = (type, text) => setFeedback({ type, text });

  /* ---- CRUD Produtos ---- */
  const handleCreateProduct = async (e) => {
    e.preventDefault();
    if (!newProduct.name.trim() || busy) return;
    setBusy(true);
    notify("", "");

    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newProduct),
      });
      const data = await res.json();
      if (!res.ok) {
        notify("danger", data?.error || "Erro ao criar produto.");
      } else {
        setProducts((prev) => [...prev, data.product]);
        setNewProduct(EMPTY_PRODUCT);
        notify("info", `Produto “${data.product.name}” salvo no D1.`);
      }
    } catch {
      notify("danger", "Falha de rede ao salvar produto.");
    } finally {
      setBusy(false);
    }
  };

  const startEditProduct = (product) => {
    setEditingProductId(product.id);
    setEditProductForm({
      name: product.name,
      type: product.type,
      version: product.version,
      status: product.status,
      accent: product.accent || "#7C3AED",
      prod_url: product.prod_url || "",
      health_url: product.health_url || "",
      repo: product.repo || "",
    });
  };

  const handleSaveProduct = async (id) => {
    if (!editProductForm || busy) return;
    setBusy(true);
    notify("", "");

    try {
      const res = await fetch(`/api/products/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editProductForm),
      });
      const data = await res.json();
      if (!res.ok) {
        notify("danger", data?.error || "Erro ao atualizar produto.");
      } else {
        setProducts((prev) => prev.map((p) => (p.id === id ? data.product : p)));
        setEditingProductId(null);
        setEditProductForm(null);
        notify("info", `Produto “${data.product.name}” atualizado.`);
      }
    } catch {
      notify("danger", "Falha de rede ao atualizar produto.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProduct = async (product) => {
    if (busy) return;
    if (!window.confirm(`Excluir o produto “${product.name}” do catálogo D1?`)) return;

    setBusy(true);
    notify("", "");
    try {
      const res = await fetch(`/api/products/${encodeURIComponent(product.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        notify("danger", data?.error || "Erro ao excluir produto.");
      } else {
        setProducts((prev) => prev.filter((p) => p.id !== product.id));
        notify("info", `Produto “${product.name}” removido.`);
      }
    } catch {
      notify("danger", "Falha de rede ao excluir produto.");
    } finally {
      setBusy(false);
    }
  };

  /* ---- CRUD Custos de Infra ---- */
  const handleCreateCost = async (e) => {
    e.preventDefault();
    if (!newCost.name.trim() || busy) return;
    setBusy(true);
    notify("", "");

    try {
      const res = await fetch("/api/infra-costs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newCost.name,
          cost_cents: parseBRLToCents(newCost.amountBrl),
          cycle: newCost.cycle,
          renew_info: newCost.renew_info,
          status: newCost.status,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify("danger", data?.error || "Erro ao criar custo de infra.");
      } else {
        setInfraCosts((prev) => [...prev, data.infraCost]);
        setNewCost(EMPTY_COST);
        notify("info", `Custo “${data.infraCost.name}” salvo no D1.`);
      }
    } catch {
      notify("danger", "Falha de rede ao salvar custo de infra.");
    } finally {
      setBusy(false);
    }
  };

  const startEditCost = (cost) => {
    setEditingCostId(cost.id);
    setEditCostForm({
      name: cost.name,
      amountBrl: (Number(cost.cost_cents || 0) / 100).toFixed(2).replace(".", ","),
      cycle: cost.cycle || "mensal",
      renew_info: cost.renew_info || "",
      status: cost.status || "ativo",
    });
  };

  const handleSaveCost = async (id) => {
    if (!editCostForm || busy) return;
    setBusy(true);
    notify("", "");

    try {
      const res = await fetch(`/api/infra-costs/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editCostForm.name,
          cost_cents: parseBRLToCents(editCostForm.amountBrl),
          cycle: editCostForm.cycle,
          renew_info: editCostForm.renew_info,
          status: editCostForm.status,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify("danger", data?.error || "Erro ao atualizar custo.");
      } else {
        setInfraCosts((prev) => prev.map((c) => (c.id === id ? data.infraCost : c)));
        setEditingCostId(null);
        setEditCostForm(null);
        notify("info", `Custo “${data.infraCost.name}” atualizado.`);
      }
    } catch {
      notify("danger", "Falha de rede ao atualizar custo.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCost = async (cost) => {
    if (busy) return;
    if (!window.confirm(`Excluir o custo “${cost.name}” do D1?`)) return;

    setBusy(true);
    notify("", "");
    try {
      const res = await fetch(`/api/infra-costs/${encodeURIComponent(cost.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        notify("danger", data?.error || "Erro ao excluir custo.");
      } else {
        setInfraCosts((prev) => prev.filter((c) => c.id !== cost.id));
        notify("info", `Custo “${cost.name}” removido.`);
      }
    } catch {
      notify("danger", "Falha de rede ao excluir custo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Playbooks &amp; Infra</h1>
          <p className="page-subtitle">
            Gestão completa de Produtos do ecossistema Gumô e Custos de Infra &amp; Domínios
            persistidos no Cloudflare D1.
          </p>
        </div>
        <div className="pill pill-cyan mono" style={{ padding: "8px 14px", fontSize: 13 }}>
          Infra Mensal Ativa: {formatBRLFromCents(monthlyInfraCents)}
        </div>
      </div>

      {!dbReady && dbError && (
        <div className="alert-banner" role="status">
          <strong>D1 ainda não conectado:</strong> {dbError}
        </div>
      )}

      {feedback.text && (
        <div
          className={`alert-banner ${feedback.type === "danger" ? "is-danger" : "is-info"}`}
          role="status"
        >
          {feedback.text}
        </div>
      )}

      <div className="infra-tabs" role="tablist" aria-label="Seções de Playbooks & Infra">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "products"}
          className={`infra-tab ${activeTab === "products" ? "is-active" : ""}`}
          onClick={() => setActiveTab("products")}
        >
          Produtos ({products.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "costs"}
          className={`infra-tab ${activeTab === "costs" ? "is-active" : ""}`}
          onClick={() => setActiveTab("costs")}
        >
          Custos de Infra &amp; Domínios ({infraCosts.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "playbooks"}
          className={`infra-tab ${activeTab === "playbooks" ? "is-active" : ""}`}
          onClick={() => setActiveTab("playbooks")}
        >
          Playbooks Onda 1
        </button>
      </div>

      {/* TAB 1: PRODUTOS */}
      {activeTab === "products" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <form className="card" onSubmit={handleCreateProduct}>
            <h2 className="section-title" style={{ marginBottom: 14 }}>
              Novo Produto
            </h2>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="prod-name">Nome *</label>
                <input
                  id="prod-name"
                  className="input"
                  required
                  placeholder="Ex: Gumô Pulse"
                  value={newProduct.name}
                  onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="prod-type">Tipo</label>
                <input
                  id="prod-type"
                  className="input"
                  placeholder="SaaS, Agentes IA, Institucional..."
                  value={newProduct.type}
                  onChange={(e) => setNewProduct({ ...newProduct, type: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="prod-version">Versão</label>
                <input
                  id="prod-version"
                  className="input mono"
                  placeholder="v0.1.0"
                  value={newProduct.version}
                  onChange={(e) => setNewProduct({ ...newProduct, version: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="prod-status">Status</label>
                <select
                  id="prod-status"
                  className="select"
                  value={newProduct.status}
                  onChange={(e) => setNewProduct({ ...newProduct, status: e.target.value })}
                >
                  <option value="producao">Produção</option>
                  <option value="piloto">Piloto</option>
                  <option value="desenvolvimento">Desenvolvimento</option>
                  <option value="planejado">Planejado</option>
                  <option value="pausado">Pausado</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="prod-url">URL de Produção</label>
                <input
                  id="prod-url"
                  className="input mono"
                  placeholder="https://produto.gumovibetech.com.br"
                  value={newProduct.prod_url}
                  onChange={(e) => setNewProduct({ ...newProduct, prod_url: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="prod-health">Health URL (HTTPS para Uptime)</label>
                <input
                  id="prod-health"
                  className="input mono"
                  placeholder="https://produto.gumovibetech.com.br/api/health"
                  value={newProduct.health_url}
                  onChange={(e) => setNewProduct({ ...newProduct, health_url: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="prod-repo">Repositório</label>
                <input
                  id="prod-repo"
                  className="input mono"
                  placeholder="mooyadev/gumo-produto"
                  value={newProduct.repo}
                  onChange={(e) => setNewProduct({ ...newProduct, repo: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="prod-accent">Cor de Destaque (HEX)</label>
                <input
                  id="prod-accent"
                  className="input mono"
                  value={newProduct.accent}
                  onChange={(e) => setNewProduct({ ...newProduct, accent: e.target.value })}
                />
              </div>
              <div className="field" style={{ justifyContent: "flex-end" }}>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy || !dbReady || !newProduct.name.trim()}
                >
                  + Adicionar Produto
                </button>
              </div>
            </div>
          </form>

          <div className="card">
            <h2 className="section-title" style={{ marginBottom: 14 }}>
              Catálogo de Produtos ({products.length})
            </h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Produto</th>
                    <th>Versão</th>
                    <th>Status</th>
                    <th>URL / Health</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((product) => {
                    const isEditing = editingProductId === product.id;

                    if (isEditing && editProductForm) {
                      return (
                        <tr key={product.id}>
                          <td>
                            <input
                              className="input input-sm"
                              value={editProductForm.name}
                              onChange={(e) =>
                                setEditProductForm({ ...editProductForm, name: e.target.value })
                              }
                            />
                            <input
                              className="input input-sm"
                              style={{ marginTop: 6 }}
                              value={editProductForm.type}
                              onChange={(e) =>
                                setEditProductForm({ ...editProductForm, type: e.target.value })
                              }
                            />
                          </td>
                          <td>
                            <input
                              className="input input-sm mono"
                              value={editProductForm.version}
                              onChange={(e) =>
                                setEditProductForm({ ...editProductForm, version: e.target.value })
                              }
                            />
                          </td>
                          <td>
                            <select
                              className="select input-sm"
                              value={editProductForm.status}
                              onChange={(e) =>
                                setEditProductForm({ ...editProductForm, status: e.target.value })
                              }
                            >
                              <option value="producao">Produção</option>
                              <option value="piloto">Piloto</option>
                              <option value="desenvolvimento">Desenvolvimento</option>
                              <option value="planejado">Planejado</option>
                              <option value="pausado">Pausado</option>
                            </select>
                          </td>
                          <td>
                            <input
                              className="input input-sm mono"
                              placeholder="prod_url"
                              value={editProductForm.prod_url}
                              onChange={(e) =>
                                setEditProductForm({ ...editProductForm, prod_url: e.target.value })
                              }
                            />
                            <input
                              className="input input-sm mono"
                              style={{ marginTop: 6 }}
                              placeholder="health_url"
                              value={editProductForm.health_url}
                              onChange={(e) =>
                                setEditProductForm({
                                  ...editProductForm,
                                  health_url: e.target.value,
                                })
                              }
                            />
                          </td>
                          <td>
                            <div className="table-actions">
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busy}
                                onClick={() => handleSaveProduct(product.id)}
                              >
                                Salvar
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => {
                                  setEditingProductId(null);
                                  setEditProductForm(null);
                                }}
                              >
                                Cancelar
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }

                    return (
                      <tr key={product.id}>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span
                              className="product-accent-dot"
                              style={{ backgroundColor: product.accent || "#7C3AED" }}
                            />
                            <div>
                              <div style={{ fontWeight: 600 }}>{product.name}</div>
                              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                                {product.type} · <span className="mono">{product.repo || product.slug}</span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="mono">{product.version}</td>
                        <td>
                          <span className="pill">{product.status}</span>
                        </td>
                        <td className="mono" style={{ fontSize: 12, maxWidth: 280 }}>
                          <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {product.prod_url || "—"}
                          </div>
                          {product.health_url && product.health_url !== product.prod_url && (
                            <div
                              style={{
                                fontSize: 11,
                                color: "var(--cyan)",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              health: {product.health_url}
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="table-actions">
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busy || !dbReady}
                              onClick={() => startEditProduct(product)}
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={busy || !dbReady}
                              onClick={() => handleDeleteProduct(product)}
                            >
                              Excluir
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: CUSTOS DE INFRA & DOMÍNIOS */}
      {activeTab === "costs" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <form className="card" onSubmit={handleCreateCost}>
            <h2 className="section-title" style={{ marginBottom: 14 }}>
              Novo Custo de Infra ou Domínio
            </h2>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="cost-name">Serviço / Domínio *</label>
                <input
                  id="cost-name"
                  className="input"
                  required
                  placeholder="Ex: Domínio gumovibetech.com.br"
                  value={newCost.name}
                  onChange={(e) => setNewCost({ ...newCost, name: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="cost-amount">Valor (R$)</label>
                <input
                  id="cost-amount"
                  className="input mono"
                  placeholder="96,99"
                  value={newCost.amountBrl}
                  onChange={(e) => setNewCost({ ...newCost, amountBrl: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="cost-cycle">Ciclo de Cobrança</label>
                <select
                  id="cost-cycle"
                  className="select"
                  value={newCost.cycle}
                  onChange={(e) => setNewCost({ ...newCost, cycle: e.target.value })}
                >
                  <option value="mensal">Mensal</option>
                  <option value="anual">Anual (÷ 12 no Cockpit)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="cost-status">Status</label>
                <select
                  id="cost-status"
                  className="select"
                  value={newCost.status}
                  onChange={(e) => setNewCost({ ...newCost, status: e.target.value })}
                >
                  <option value="ativo">Ativo</option>
                  <option value="pausado">Pausado</option>
                  <option value="cancelado">Cancelado</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="cost-renew">Informação de Renovação</label>
                <input
                  id="cost-renew"
                  className="input"
                  placeholder="Ex: Renova dia 15 · Cartão corporativo"
                  value={newCost.renew_info}
                  onChange={(e) => setNewCost({ ...newCost, renew_info: e.target.value })}
                />
              </div>
              <div className="field" style={{ justifyContent: "flex-end" }}>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy || !dbReady || !newCost.name.trim()}
                >
                  + Adicionar Custo
                </button>
              </div>
            </div>
          </form>

          <div className="card">
            <h2 className="section-title" style={{ marginBottom: 14 }}>
              Custos Cadastrados ({infraCosts.length})
            </h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Serviço / Domínio</th>
                    <th>Ciclo</th>
                    <th>Valor</th>
                    <th>Impacto / Mês</th>
                    <th>Status</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {infraCosts.map((cost) => {
                    const isEditing = editingCostId === cost.id;

                    if (isEditing && editCostForm) {
                      return (
                        <tr key={cost.id}>
                          <td>
                            <input
                              className="input input-sm"
                              value={editCostForm.name}
                              onChange={(e) =>
                                setEditCostForm({ ...editCostForm, name: e.target.value })
                              }
                            />
                            <input
                              className="input input-sm"
                              style={{ marginTop: 6 }}
                              placeholder="Renovação"
                              value={editCostForm.renew_info}
                              onChange={(e) =>
                                setEditCostForm({ ...editCostForm, renew_info: e.target.value })
                              }
                            />
                          </td>
                          <td>
                            <select
                              className="select input-sm"
                              value={editCostForm.cycle}
                              onChange={(e) =>
                                setEditCostForm({ ...editCostForm, cycle: e.target.value })
                              }
                            >
                              <option value="mensal">Mensal</option>
                              <option value="anual">Anual</option>
                            </select>
                          </td>
                          <td>
                            <input
                              className="input input-sm mono"
                              value={editCostForm.amountBrl}
                              onChange={(e) =>
                                setEditCostForm({ ...editCostForm, amountBrl: e.target.value })
                              }
                            />
                          </td>
                          <td className="mono">
                            {formatBRLFromCents(
                              toMonthlyCostCents({
                                cost_cents: parseBRLToCents(editCostForm.amountBrl),
                                cycle: editCostForm.cycle,
                                status: editCostForm.status,
                              })
                            )}
                          </td>
                          <td>
                            <select
                              className="select input-sm"
                              value={editCostForm.status}
                              onChange={(e) =>
                                setEditCostForm({ ...editCostForm, status: e.target.value })
                              }
                            >
                              <option value="ativo">Ativo</option>
                              <option value="pausado">Pausado</option>
                              <option value="cancelado">Cancelado</option>
                            </select>
                          </td>
                          <td>
                            <div className="table-actions">
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busy}
                                onClick={() => handleSaveCost(cost.id)}
                              >
                                Salvar
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => {
                                  setEditingCostId(null);
                                  setEditCostForm(null);
                                }}
                              >
                                Cancelar
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }

                    return (
                      <tr key={cost.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{cost.name}</div>
                          {cost.renew_info && (
                            <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                              {cost.renew_info}
                            </div>
                          )}
                        </td>
                        <td className="mono">{cost.cycle}</td>
                        <td className="mono">{formatBRLFromCents(cost.cost_cents)}</td>
                        <td className="mono" style={{ fontWeight: 600 }}>
                          {formatBRLFromCents(toMonthlyCostCents(cost))}
                        </td>
                        <td>
                          <span
                            className={`pill ${
                              cost.status === "ativo"
                                ? "pill-success"
                                : cost.status === "pausado"
                                ? "pill-warning"
                                : ""
                            }`}
                          >
                            {cost.status}
                          </span>
                        </td>
                        <td>
                          <div className="table-actions">
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busy || !dbReady}
                              onClick={() => startEditCost(cost)}
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={busy || !dbReady}
                              onClick={() => handleDeleteCost(cost)}
                            >
                              Excluir
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PLAYBOOKS OPERACIONAIS */}
      {activeTab === "playbooks" && (
        <div className="card">
          <h2 className="section-title" style={{ marginBottom: 8 }}>
            Playbook de Provisionamento — Cloudflare Workers + D1
          </h2>
          <p className="section-desc" style={{ marginBottom: 18 }}>
            Passos oficiais para ligar o banco D1 e os secrets de autenticação da Onda 1.
          </p>

          <div className="wave-list" style={{ margin: 0 }}>
            <div className="wave-list-item">
              <strong>1. Criar banco D1 e colar UUID</strong>
              <p style={{ margin: "6px 0 8px", color: "var(--text-secondary)" }}>
                Execute o comando abaixo e substitua <code>database_id</code> em{" "}
                <code>wrangler.jsonc</code>:
              </p>
              <div className="ai-code-block">npx wrangler d1 create gumo-nucleo-db</div>
            </div>

            <div className="wave-list-item">
              <strong>2. Configurar Secrets OAuth &amp; Sessão</strong>
              <p style={{ margin: "6px 0 8px", color: "var(--text-secondary)" }}>
                Cadastre os secrets no painel da Cloudflare Workers ou via Wrangler:
              </p>
              <div className="ai-code-block">
                GOOGLE_CLIENT_ID · GOOGLE_CLIENT_SECRET · SESSION_SECRET · ALLOWED_EMAILS
              </div>
            </div>

            <div className="wave-list-item">
              <strong>3. Ativar Gumô IA (opcional)</strong>
              <p style={{ margin: "6px 0 8px", color: "var(--text-secondary)" }}>
                Habilita respostas contextuais em tempo real no drawer lateral:
              </p>
              <div className="ai-code-block">npx wrangler secret put GEMINI_API_KEY</div>
            </div>

            <div className="wave-list-item">
              <strong>4. Build e Deploy OpenNext</strong>
              <p style={{ margin: "6px 0 8px", color: "var(--text-secondary)" }}>
                Compatível com Cloudflare Workers Builds (zero dependências nativas):
              </p>
              <div className="ai-code-block">npm run deploy</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
