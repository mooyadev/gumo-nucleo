"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CLIENT_PRODUCTS,
  CLIENT_PRODUCT_MAP,
  buildWhatsAppLink,
  computeClientsFinanceKpis,
  getCurrentReferenceMonth,
  parseBidProvisionInfo,
} from "@/lib/clients-engine";
import {
  formatBRLFromCents,
  parseBRLToCents,
  toClientMonthlyMrrCents,
} from "@/lib/metrics";
import { DEFAULT_PIX_CONFIG, PIX_KEY_TYPES, generatePixBrCode } from "@/lib/pix";
import { useConfirmDialog } from "@/components/confirm-dialog";
import { CnpjLookupField } from "@/components/cnpj-lookup-field";
import { describeFlowProvision, flowProvisionHeading } from "@/lib/provision-messages";
import { buildProposalTimeline, proposalEngagementBadge } from "@/lib/proposal-views";
import { CheckIcon, ExternalLinkIcon, RefreshIcon } from "@/components/icons";

const CLIENT_STATUS_META = {
  active: { label: "Ativo", className: "pill-success" },
  proposal: { label: "Proposta", className: "pill-cyan" },
  lead: { label: "Lead", className: "pill-accent" },
  paused: { label: "Pausado", className: "pill-warning" },
  churned: { label: "Churned", className: "pill-danger" },
};

const CONTRACT_STATUS_META = {
  signed: { label: "Assinado", className: "pill-success" },
  sent: { label: "Enviado", className: "pill-cyan" },
  pending: { label: "Pendente", className: "pill-warning" },
};

const CYCLE_LABELS = {
  monthly: "Mensal",
  yearly: "Anual",
  one_time: "Avulso",
};

const INVOICE_STATUS_META = {
  paid: { label: "Pago", className: "pill-success" },
  pending: { label: "Pendente", className: "pill-warning" },
  overdue: { label: "Vencido", className: "pill-danger" },
  canceled: { label: "Cancelado", className: "" },
};

function centsToInputBRL(cents) {
  const num = Number(cents || 0);
  if (!Number.isFinite(num) || num <= 0) return "";
  return (num / 100).toFixed(2).replace(".", ",");
}

function formatDateBr(dateStr) {
  if (!dateStr) return "—";
  const raw = String(dateStr);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split("-");
    return `${d}/${m}/${y}`;
  }
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(new Date(raw));
  } catch {
    return raw;
  }
}

function getEffectiveInvoiceStatus(invoice) {
  if (invoice.status === "pending" && invoice.due_date) {
    const today = new Date().toISOString().slice(0, 10);
    if (String(invoice.due_date) < today) return "overdue";
  }
  return invoice.status || "pending";
}

const PROVISION_CNPJ_LABELS = { tenant_name: "Empresa / Tenant" };

const EMPTY_CLIENT_FORM = {
  id: "",
  name: "",
  contact_name: "",
  email: "",
  phone: "",
  document: "",
  product_slug: "gumo-flow",
  plan_name: "Pro",
  mrr_brl: "",
  billing_cycle: "monthly",
  billing_day: 10,
  status: "active",
  contract_status: "pending",
  license_id: "",
  notes: "",
};

const EMPTY_PROPOSAL_FORM = {
  id: "",
  client_id: "",
  client_name: "",
  product_slug: "gumo-flow",
  title: "",
  summary: "",
  deliverablesText: "",
  setup_brl: "",
  mrr_brl: "",
  valid_until: "",
  status: "sent",
};

const EMPTY_INVOICE_FORM = {
  client_id: "",
  reference_month: "",
  description: "",
  amount_brl: "",
  due_date: "",
};

export function ClientsClient({
  initialClients = [],
  initialInvoices = [],
  initialProposals = [],
  initialLicenses = [],
  initialPixConfig = DEFAULT_PIX_CONFIG,
  initialKpis = null,
  dbReady = true,
  dbError = null,
}) {
  const [confirmAction, confirmDialog] = useConfirmDialog();
  const [activeTab, setActiveTab] = useState("clientes");
  const [clients, setClients] = useState(initialClients);
  const [invoices, setInvoices] = useState(initialInvoices);
  const [proposals, setProposals] = useState(initialProposals);
  const [licenses, setLicenses] = useState(initialLicenses);
  const [pixConfig, setPixConfig] = useState(initialPixConfig || DEFAULT_PIX_CONFIG);
  const [kpis, setKpis] = useState(
    initialKpis || computeClientsFinanceKpis(initialClients, initialInvoices, initialProposals)
  );

  // Filtros — Aba Clientes
  const [searchQuery, setSearchQuery] = useState("");
  const [productFilter, setProductFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  // Filtros — Aba Cobranças Pix
  const [batchMonth, setBatchMonth] = useState(() => getCurrentReferenceMonth());
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState("all");

  // Modais
  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [clientForm, setClientForm] = useState(EMPTY_CLIENT_FORM);
  const [savingClient, setSavingClient] = useState(false);

  const [pixModalOpen, setPixModalOpen] = useState(false);
  const [pixForm, setPixForm] = useState(initialPixConfig || DEFAULT_PIX_CONFIG);
  const [savingPix, setSavingPix] = useState(false);

  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [invoiceForm, setInvoiceForm] = useState(() => ({
    ...EMPTY_INVOICE_FORM,
    reference_month: getCurrentReferenceMonth(),
  }));
  const [savingInvoice, setSavingInvoice] = useState(false);

  const [proposalModalOpen, setProposalModalOpen] = useState(false);
  const [proposalForm, setProposalForm] = useState(EMPTY_PROPOSAL_FORM);
  const [savingProposal, setSavingProposal] = useState(false);

  // Fluxo Comercial 1-Clique: Gumô Bid / Gumô Flow / Licença Ed25519
  const [readyToProvisionClient, setReadyToProvisionClient] = useState(null);
  const [provisionModalClient, setProvisionModalClient] = useState(null);
  const [provisionForm, setProvisionForm] = useState({
    mode: "bid_tenant",
    product_slug: "gumo-bid",
    license_type: "web",
    plan: "pro",
    max_seats: 1,
    validityDays: "365",
    tenant_name: "",
    messages_limit: 200,
    issue_web_license: false,
    cnpj: "",
    owner_name: "",
    owner_email: "",
    send_invite_email: true,
  });
  const [provisioning, setProvisioning] = useState(false);
  const [provisionResult, setProvisionResult] = useState(null);
  const [provisionError, setProvisionError] = useState("");

  // Estados gerais
  const [busyId, setBusyId] = useState("");
  const [batchBusy, setBatchBusy] = useState(false);
  const [copiedTag, setCopiedTag] = useState("");
  const [feedback, setFeedback] = useState({ type: "", text: "" });
  const [originUrl, setOriginUrl] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setOriginUrl(window.location.origin);
    }
  }, []);

  const licenseMap = useMemo(
    () => Object.fromEntries(licenses.map((lic) => [lic.id, lic])),
    [licenses]
  );

  const filteredClients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return clients.filter((c) => {
      if (productFilter !== "all" && c.product_slug !== productFilter) return false;
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (q) {
        const hay = [
          c.name,
          c.contact_name,
          c.email,
          c.phone,
          c.document,
          c.plan_name,
          c.product_slug,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [clients, searchQuery, productFilter, statusFilter]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (invoiceStatusFilter !== "all") {
        const effective = getEffectiveInvoiceStatus(inv);
        if (effective !== invoiceStatusFilter) return false;
      }
      return true;
    });
  }, [invoices, invoiceStatusFilter]);

  const pixPreviewPayload = useMemo(() => {
    try {
      return generatePixBrCode({
        ...pixForm,
        amountCents: 10000,
        txid: "GUMOTESTE01",
      });
    } catch {
      return "";
    }
  }, [pixForm]);

  const copyText = async (tag, value, successMessage = "") => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedTag(tag);
      if (successMessage) {
        setFeedback({ type: "info", text: successMessage });
      }
      setTimeout(() => {
        setCopiedTag((prev) => (prev === tag ? "" : prev));
      }, 1800);
    } catch {
      setFeedback({ type: "danger", text: "Não foi possível copiar para a área de transferência." });
    }
  };

  const refreshAll = async () => {
    try {
      const [cRes, iRes, pRes] = await Promise.all([
        fetch("/api/clients", { cache: "no-store" }),
        fetch("/api/invoices", { cache: "no-store" }),
        fetch("/api/proposals", { cache: "no-store" }),
      ]);
      if (cRes.ok) {
        const cData = await cRes.json();
        if (Array.isArray(cData.clients)) setClients(cData.clients);
        if (Array.isArray(cData.licenses)) setLicenses(cData.licenses);
        if (cData.kpis) setKpis(cData.kpis);
      }
      if (iRes.ok) {
        const iData = await iRes.json();
        if (Array.isArray(iData.invoices)) setInvoices(iData.invoices);
        if (iData.kpis) setKpis(iData.kpis);
      }
      if (pRes.ok) {
        const pData = await pRes.json();
        if (Array.isArray(pData.proposals)) setProposals(pData.proposals);
        if (pData.kpis) setKpis(pData.kpis);
      }
    } catch {
      // mantém estado atual em caso de rede instável
    }
  };

  /* -------------------- Handlers Clientes -------------------- */

  const openNewClientModal = () => {
    setClientForm(EMPTY_CLIENT_FORM);
    setClientModalOpen(true);
  };

  const openEditClientModal = (client) => {
    setClientForm({
      id: client.id,
      name: client.name || "",
      contact_name: client.contact_name || "",
      email: client.email || "",
      phone: client.phone || "",
      document: client.document || "",
      product_slug: client.product_slug || "gumo-flow",
      plan_name: client.plan_name || "Pro",
      mrr_brl: centsToInputBRL(client.mrr_cents),
      billing_cycle: client.billing_cycle || "monthly",
      billing_day: client.billing_day || 10,
      status: client.status || "active",
      contract_status: client.contract_status || "pending",
      license_id: client.license_id || "",
      notes: client.notes || "",
    });
    setClientModalOpen(true);
  };

  const handleSaveClient = async (event) => {
    event.preventDefault();
    if (!clientForm.name.trim() || savingClient) return;
    setSavingClient(true);
    setFeedback({ type: "", text: "" });

    try {
      const payload = {
        name: clientForm.name.trim(),
        contact_name: clientForm.contact_name.trim(),
        email: clientForm.email.trim(),
        phone: clientForm.phone.trim(),
        document: clientForm.document.trim(),
        product_slug: clientForm.product_slug,
        plan_name: clientForm.plan_name.trim() || "Pro",
        mrr_cents: parseBRLToCents(clientForm.mrr_brl),
        billing_cycle: clientForm.billing_cycle,
        billing_day: Number(clientForm.billing_day) || 10,
        status: clientForm.status,
        contract_status: clientForm.contract_status,
        license_id: clientForm.license_id || null,
        notes: clientForm.notes.trim(),
      };

      const isEdit = Boolean(clientForm.id);
      const url = isEdit ? `/api/clients/${clientForm.id}` : "/api/clients";
      const res = await fetch(url, {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao salvar cliente." });
      } else {
        setClientModalOpen(false);
        setFeedback({
          type: "info",
          text: isEdit
            ? `Cliente "${data.client.name}" atualizado no D1.`
            : `Cliente "${data.client.name}" cadastrado com sucesso.`,
        });
        if (data?.client?.status === "active") {
          setReadyToProvisionClient(data.client);
        }
        await refreshAll();
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao salvar cliente." });
    } finally {
      setSavingClient(false);
    }
  };

  const openProvisionModal = (client, forcedMode = null) => {
    if (!client) return;
    const isFlow = client.product_slug === "gumo-flow";
    const isBid = client.product_slug === "gumo-bid";
    // Gumô Bid é 100% nuvem (licença Web); só o slug legado gumo-lances é Desktop.
    const isDesktopProd = client.product_slug === "gumo-lances";
    const rawPlan = String(client.plan_name || "pro").toLowerCase();
    const normalizedPlan = ["trial", "starter", "pro", "enterprise"].includes(rawPlan)
      ? rawPlan
      : "pro";

    const defaultMode =
      forcedMode === "bid_tenant" ||
      forcedMode === "flow_tenant" ||
      forcedMode === "license"
        ? forcedMode
        : isFlow
        ? "flow_tenant"
        : isBid
        ? "bid_tenant"
        : "license";

    setProvisionResult(null);
    setProvisionError("");
    setProvisionModalClient(client);
    setProvisionForm({
      mode: defaultMode,
      product_slug:
        client.product_slug === "sob-medida" ? "gumo-bid" : client.product_slug || "gumo-bid",
      license_type: isDesktopProd ? "desktop" : "web",
      plan: normalizedPlan,
      max_seats: isFlow ? 3 : 1,
      validityDays: "365",
      tenant_name: client.name || "",
      messages_limit: 200,
      issue_web_license: false,
      cnpj: client.document || "",
      owner_name: client.contact_name || client.name || "",
      owner_email: client.email || "",
      send_invite_email: true,
    });
  };

  const handleConfirmProvision = async (event) => {
    event.preventDefault();
    if (!provisionModalClient || provisioning) return;

    setProvisionError("");
    setFeedback({ type: "", text: "" });

    let requestBody;
    if (provisionForm.mode === "flow_tenant") {
      const cleanTenantName = provisionForm.tenant_name.trim();
      const cleanOwnerEmail = provisionForm.owner_email.trim().toLowerCase();
      const quota = Math.round(Number(provisionForm.messages_limit));
      if (!cleanTenantName) {
        setProvisionError("Informe o nome da empresa para provisionar no Gumô Flow.");
        return;
      }
      if (!cleanOwnerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanOwnerEmail)) {
        setProvisionError("Informe um e-mail válido para o responsável antes de provisionar no Gumô Flow.");
        return;
      }
      if (!Number.isFinite(quota) || quota < 1) {
        setProvisionError("Informe a cota mensal da Gumô IA (número inteiro maior que zero).");
        return;
      }
      requestBody = {
        mode: "flow_tenant",
        tenantName: cleanTenantName,
        cnpj: provisionForm.cnpj.trim(),
        ownerName: provisionForm.owner_name.trim() || cleanTenantName,
        ownerEmail: cleanOwnerEmail,
        ai_monthly_limit: quota,
        sendInviteEmail: Boolean(provisionForm.send_invite_email),
        issue_web_license: Boolean(provisionForm.issue_web_license),
        plan: provisionForm.plan,
        max_seats: Number(provisionForm.max_seats) || 3,
      };
    } else if (provisionForm.mode === "bid_tenant") {
      const cleanTenantName = provisionForm.tenant_name.trim();
      const cleanOwnerEmail = provisionForm.owner_email.trim().toLowerCase();
      if (!cleanTenantName) {
        setProvisionError("Informe o nome da empresa para provisionar no Gumô Bid.");
        return;
      }
      if (!cleanOwnerEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanOwnerEmail)) {
        setProvisionError(
          "Informe um e-mail válido para o responsável antes de provisionar no Gumô Bid."
        );
        return;
      }
      requestBody = {
        mode: "bid_tenant",
        tenantName: cleanTenantName,
        cnpj: provisionForm.cnpj.trim(),
        ownerName: provisionForm.owner_name.trim() || cleanTenantName,
        ownerEmail: cleanOwnerEmail,
        sendInviteEmail: Boolean(provisionForm.send_invite_email),
      };
    } else {
      let expires_at = null;
      const daysNum = Number(provisionForm.validityDays);
      if (Number.isFinite(daysNum) && daysNum > 0) {
        expires_at = new Date(Date.now() + daysNum * 24 * 60 * 60 * 1000).toISOString();
      }
      requestBody = {
        mode: provisionForm.mode,
        product_slug: provisionForm.product_slug,
        license_type: provisionForm.license_type,
        plan: provisionForm.plan,
        max_seats: Number(provisionForm.max_seats) || 1,
        expires_at,
        tenant_name: provisionForm.tenant_name.trim() || provisionModalClient.name,
        messages_limit: Number(provisionForm.messages_limit) || 200,
        issue_web_license: Boolean(provisionForm.issue_web_license),
      };
    }

    setProvisioning(true);

    try {
      const res = await fetch(
        `/api/clients/${encodeURIComponent(provisionModalClient.id)}/provision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestBody),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        const errMsg = data?.error || "Erro ao provisionar cliente.";
        setProvisionError(errMsg);
        setFeedback({ type: "danger", text: errMsg });
      } else {
        setProvisionResult(data);
        setProvisionError("");
        setReadyToProvisionClient(null);
        if (data?.client) {
          setProvisionModalClient(data.client);
        }

        let successText = "";
        if (data.mode === "bid_tenant") {
          const bid = data.bidProvision || {};
          const tenantLabel = bid.tenantName || provisionModalClient.name;
          const baseMsg = bid.alreadyExisted
            ? `Tenant "${tenantLabel}" (${bid.tenantId || "ativo"}) já existia no Gumô Bid e foi vinculado sem duplicação.`
            : `Tenant "${tenantLabel}" (${bid.tenantId || "criado"}) provisionado no Gumô Bid com sucesso!`;
          const emailMsg = bid.inviteEmailSent
            ? ` E-mail de boas-vindas enviado para ${bid.ownerEmail}.`
            : " E-mail de boas-vindas não enviado (acesso disponível via Google/Microsoft ou recuperação de senha).";
          successText = `${baseMsg}${emailMsg}`;
        } else if (data.mode === "flow_tenant") {
          const flow = data.flowProvision;
          if (!flow?.companyId) {
            // Sem confirmação do Flow (companyId) não há sucesso a mostrar.
            const errMsg = "O Gumô Flow não confirmou o provisionamento. Tente novamente.";
            setProvisionResult(null);
            setProvisionError(errMsg);
            setFeedback({ type: "danger", text: errMsg });
            return;
          }
          successText = describeFlowProvision(flow);
        } else {
          successText = `Licença Ed25519 ${data.license?.license_key || ""} emitida e vinculada a "${provisionModalClient.name}".`;
        }

        setFeedback({ type: "info", text: successText });
        await refreshAll();
      }
    } catch {
      const netErr = "Falha de rede ao executar provisionamento.";
      setProvisionError(netErr);
      setFeedback({ type: "danger", text: netErr });
    } finally {
      setProvisioning(false);
    }
  };

  const handleDeleteClient = async (client) => {
    if (busyId) return;
    setBusyId(client.id);
    setFeedback({ type: "", text: "" });

    // Mostra o que a exclusão afeta antes de confirmar (cobranças, propostas, licença e tenants).
    let impact = null;
    try {
      const res = await fetch(`/api/clients/${encodeURIComponent(client.id)}`, { cache: "no-store" });
      if (res.ok) impact = (await res.json())?.impact || null;
    } catch {
      impact = null;
    }
    setBusyId("");

    if (impact?.paidInvoices > 0) {
      setFeedback({
        type: "danger",
        text: `"${client.name}" tem ${impact.paidInvoices} cobrança(s) paga(s) no histórico financeiro e não pode ser excluído. Marque o cliente como "Cancelado (churn)" para preservar a receita recebida.`,
      });
      return;
    }

    const details = [];
    if (impact?.unpaidInvoices > 0) {
      details.push(`${impact.unpaidInvoices} cobrança(s) Pix em aberto serão excluídas junto (nenhuma fica órfã).`);
    }
    if (impact?.proposals > 0) {
      details.push(`${impact.proposals} proposta(s) serão mantidas, sem vínculo com o cliente.`);
    }
    if (impact?.license) {
      details.push(
        `A licença ${impact.license.license_key || impact.license.id}${
          impact.license.status ? ` (${impact.license.status})` : ""
        } NÃO é revogada automaticamente — revogue em Licenças se o cliente não deve mais usá-la.`
      );
    }
    if (impact?.bidTenant) {
      details.push(`O tenant ${impact.bidTenant.tenantId} continua ativo no Gumô Bid.`);
    }
    if (impact?.flowTenant) {
      details.push(`A empresa #${impact.flowTenant.companyId} continua ativa no Gumô Flow.`);
    }

    if (
      !(await confirmAction({
        title: `Excluir o cliente "${client.name}"?`,
        message: "Esta ação não pode ser desfeita.",
        details,
        confirmLabel: "Excluir cliente",
        tone: "danger",
      }))
    ) {
      return;
    }

    setBusyId(client.id);
    try {
      const res = await fetch(`/api/clients/${encodeURIComponent(client.id)}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao excluir cliente." });
      } else {
        const extras = [];
        if (data?.removedInvoices > 0) extras.push(`${data.removedInvoices} cobrança(s) em aberto excluída(s)`);
        if (Array.isArray(data?.warnings) && data.warnings.length > 0) extras.push(...data.warnings);
        setFeedback({
          type: data?.warnings?.length ? "warning" : "info",
          text: `Cliente "${client.name}" removido.${extras.length ? ` ${extras.join(" ")}` : ""}`,
        });
        await refreshAll();
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao excluir cliente." });
    } finally {
      setBusyId("");
    }
  };

  const handleQuickPixForClient = async (client) => {
    if (busyId) return;
    const defaultAmount =
      toClientMonthlyMrrCents(client) || Math.max(0, Number(client.mrr_cents) || 0);
    if (defaultAmount <= 0) {
      setInvoiceForm({
        client_id: client.id,
        reference_month: batchMonth,
        description: `${CLIENT_PRODUCT_MAP[client.product_slug]?.name || client.product_slug} · ${client.plan_name}`,
        amount_brl: "",
        due_date: "",
      });
      setInvoiceModalOpen(true);
      return;
    }

    setBusyId(`pix-${client.id}`);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: client.id,
          reference_month: batchMonth,
          amount_cents: defaultAmount,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao gerar cobrança Pix." });
      } else {
        await refreshAll();
        setActiveTab("cobrancas");
        if (data?.invoice?.pix_payload) {
          await copyText(
            `inv-${data.invoice.id}`,
            data.invoice.pix_payload,
            `Cobrança Pix de ${formatBRLFromCents(data.invoice.amount_cents)} gerada para ${client.name} e copiada para a área de transferência.`
          );
        } else {
          setFeedback({
            type: "info",
            text: `Cobrança Pix gerada para ${client.name}.`,
          });
        }
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao gerar cobrança Pix." });
    } finally {
      setBusyId("");
    }
  };

  /* -------------------- Handlers Cobranças Pix -------------------- */

  const handleGenerateMonthlyBatch = async () => {
    if (batchBusy) return;
    setBatchBusy(true);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_monthly_batch",
          reference_month: batchMonth,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao gerar faturas do mês." });
      } else {
        if (Array.isArray(data.invoices)) setInvoices(data.invoices);
        if (data.kpis) setKpis(data.kpis);
        setFeedback({
          type: "info",
          text: `Lote ${data.reference_month}: ${data.createdCount} fatura(s) Pix gerada(s) e ${data.skippedCount} já existente(s) ignorada(s).`,
        });
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao gerar lote mensal." });
    } finally {
      setBatchBusy(false);
    }
  };

  const handleSaveManualInvoice = async (event) => {
    event.preventDefault();
    if (!invoiceForm.client_id || savingInvoice) return;
    setSavingInvoice(true);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: invoiceForm.client_id,
          reference_month: invoiceForm.reference_month || batchMonth,
          description: invoiceForm.description.trim(),
          amount_cents: parseBRLToCents(invoiceForm.amount_brl),
          due_date: invoiceForm.due_date || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao criar cobrança." });
      } else {
        setInvoiceModalOpen(false);
        setFeedback({
          type: "info",
          text: `Cobrança Pix de ${formatBRLFromCents(data.invoice.amount_cents)} criada.`,
        });
        await refreshAll();
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao criar cobrança." });
    } finally {
      setSavingInvoice(false);
    }
  };

  const handleUpdateInvoice = async (invoiceId, patch, successMsg) => {
    if (busyId) return;
    setBusyId(invoiceId);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch(`/api/invoices/${invoiceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao atualizar cobrança." });
      } else {
        setFeedback({ type: "info", text: successMsg });
        if (patch?.status === "paid" && data?.invoice?.client_id) {
          const matchedClient = clients.find((c) => c.id === data.invoice.client_id);
          if (matchedClient) {
            setReadyToProvisionClient(matchedClient);
          }
        }
        await refreshAll();
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao atualizar cobrança." });
    } finally {
      setBusyId("");
    }
  };

  const handleDeleteInvoice = async (inv) => {
    if (busyId) return;
    const label = `${inv.client_name || "cliente sem cadastro"} · ${formatBRLFromCents(
      inv.amount_cents
    )}${inv.reference_month ? ` · ${inv.reference_month}` : ""}`;
    if (!(await confirmAction({ title: "Excluir a cobrança Pix?", message: `${label}. Esta ação não pode ser desfeita.`, confirmLabel: "Excluir cobrança", tone: "danger" }))) return;
    setBusyId(inv.id);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch(`/api/invoices/${inv.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao excluir cobrança." });
      } else {
        // Atualização imediata da tabela e dos KPIs (Recebido no Mês / A Receber)
        setInvoices((prev) => prev.filter((item) => item.id !== inv.id));
        if (data?.kpis) setKpis(data.kpis);
        setFeedback({ type: "info", text: `Cobrança Pix (${label}) excluída.` });
        await refreshAll();
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao excluir cobrança." });
    } finally {
      setBusyId("");
    }
  };

  const handleSavePixConfig = async (event) => {
    event.preventDefault();
    if (savingPix) return;
    setSavingPix(true);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch("/api/pix-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pixForm),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao salvar chave Pix." });
      } else {
        setPixConfig(data.pixConfig);
        setPixForm(data.pixConfig);
        setPixModalOpen(false);
        setFeedback({
          type: "info",
          text: `Chave Pix da Gumô salva (${data.pixConfig.key}).`,
        });
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao salvar configuração Pix." });
    } finally {
      setSavingPix(false);
    }
  };

  /* -------------------- Handlers Propostas -------------------- */

  const openNewProposalModal = () => {
    setProposalForm(EMPTY_PROPOSAL_FORM);
    setProposalModalOpen(true);
  };

  const openEditProposalModal = (proposal) => {
    setProposalForm({
      id: proposal.id,
      client_id: proposal.client_id || "",
      client_name: proposal.client_name || "",
      product_slug: proposal.product_slug || "gumo-flow",
      title: proposal.title || "",
      summary: proposal.summary || "",
      deliverablesText: (proposal.deliverables || []).join("\n"),
      setup_brl: centsToInputBRL(proposal.setup_cents),
      mrr_brl: centsToInputBRL(proposal.mrr_cents),
      valid_until: proposal.valid_until || "",
      status: proposal.status || "sent",
    });
    setProposalModalOpen(true);
  };

  const handleSaveProposal = async (event) => {
    event.preventDefault();
    if (!proposalForm.client_name.trim() || !proposalForm.title.trim() || savingProposal) return;
    setSavingProposal(true);
    setFeedback({ type: "", text: "" });
    try {
      const payload = {
        client_id: proposalForm.client_id || null,
        client_name: proposalForm.client_name.trim(),
        product_slug: proposalForm.product_slug,
        title: proposalForm.title.trim(),
        summary: proposalForm.summary.trim(),
        deliverables: proposalForm.deliverablesText,
        setup_cents: parseBRLToCents(proposalForm.setup_brl),
        mrr_cents: parseBRLToCents(proposalForm.mrr_brl),
        valid_until: proposalForm.valid_until || null,
        status: proposalForm.status,
      };
      const isEdit = Boolean(proposalForm.id);
      const url = isEdit ? `/api/proposals/${proposalForm.id}` : "/api/proposals";
      const res = await fetch(url, {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao salvar proposta." });
      } else {
        setProposalModalOpen(false);
        setFeedback({
          type: "info",
          text: isEdit
            ? `Proposta "${data.proposal.title}" atualizada.`
            : `Proposta criada! Link público: /p/${data.proposal.slug}`,
        });
        await refreshAll();
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao salvar proposta." });
    } finally {
      setSavingProposal(false);
    }
  };

  const handleConvertProposal = async (proposal) => {
    if (busyId) return;
    setBusyId(`conv-${proposal.id}`);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch(`/api/proposals/${proposal.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "convert_to_client" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao converter proposta." });
      } else {
        setFeedback({
          type: "info",
          text: `Proposta convertida! "${data.client.name}" agora está ativo na carteira e somando no MRR real.`,
        });
        if (data?.client) {
          setReadyToProvisionClient(data.client);
        }
        await refreshAll();
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao converter proposta." });
    } finally {
      setBusyId("");
    }
  };

  const handleDeleteProposal = async (proposal) => {
    if (busyId) return;
    if (!(await confirmAction({ title: `Excluir a proposta "${proposal.title}"?`, message: "O link público da proposta deixa de funcionar. Esta ação não pode ser desfeita.", confirmLabel: "Excluir proposta", tone: "danger" }))) return;
    setBusyId(proposal.id);
    setFeedback({ type: "", text: "" });
    try {
      const res = await fetch(`/api/proposals/${proposal.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "danger", text: data?.error || "Erro ao excluir proposta." });
      } else {
        setFeedback({ type: "info", text: `Proposta "${proposal.title}" removida.` });
        await refreshAll();
      }
    } catch {
      setFeedback({ type: "danger", text: "Falha de rede ao excluir proposta." });
    } finally {
      setBusyId("");
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Clientes &amp; MRR</h1>
          <p className="page-subtitle">
            Carteira real de clientes, faturamento recorrente, cobranças Pix (BR Code EMV) e portal
            público de propostas comerciais.
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setPixForm(pixConfig);
              setPixModalOpen(true);
            }}
            disabled={!dbReady}
          >
            Configurar Chave Pix
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={
              activeTab === "propostas"
                ? openNewProposalModal
                : activeTab === "cobrancas"
                ? () => {
                    setInvoiceForm({
                      ...EMPTY_INVOICE_FORM,
                      client_id: clients[0]?.id || "",
                      reference_month: batchMonth,
                    });
                    setInvoiceModalOpen(true);
                  }
                : openNewClientModal
            }
            disabled={!dbReady}
          >
            {activeTab === "propostas"
              ? "+ Nova Proposta"
              : activeTab === "cobrancas"
              ? "+ Nova Cobrança Pix"
              : "+ Novo Cliente"}
          </button>
        </div>
      </div>

      {!dbReady && dbError && (
        <div className="alert-banner" role="status">
          <strong>Modo somente leitura (D1 pendente):</strong> {dbError}
        </div>
      )}

      {feedback.text && (
        <div
          className={`alert-banner ${
            feedback.type === "danger" ? "is-danger" : "is-info"
          }`}
          role="status"
        >
          {feedback.text}
        </div>
      )}

      {readyToProvisionClient && (
        <div
          className="alert-banner is-info"
          role="region"
          aria-label="Ação rápida de provisionamento"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            <strong>1 Clique para Vender — {readyToProvisionClient.name}:</strong> cliente marcado
            como ativo/pago ({CLIENT_PRODUCT_MAP[readyToProvisionClient.product_slug]?.name || readyToProvisionClient.product_slug}).
            Deseja provisionar no Gumô Bid, criar tenant Flow ou emitir licença agora?
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {readyToProvisionClient.product_slug === "gumo-bid" ? (
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  borderColor: "rgba(16, 185, 129, 0.45)",
                  background: "var(--success-soft)",
                  color: "var(--success)",
                  fontWeight: 600,
                }}
                onClick={() => openProvisionModal(readyToProvisionClient, "bid_tenant")}
                disabled={!dbReady}
              >
                Provisionar no Gumô Bid
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => openProvisionModal(readyToProvisionClient)}
                disabled={!dbReady}
              >
                Emitir Licença / Provisionar
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setReadyToProvisionClient(null)}
            >
              Depois
            </button>
          </div>
        </div>
      )}

      {/* 4 KPI Cards */}
      <section className="kpi-grid" aria-label="Indicadores financeiros de clientes">
        <article className="kpi-card" style={{ "--kpi-accent": "#7C3AED" }}>
          <div className="kpi-label">
            <span>MRR Ativo</span>
            <span className="pill mono">{kpis.activeClientsCount} ativos</span>
          </div>
          <div className="kpi-value mono">{formatBRLFromCents(kpis.mrrCents)}</div>
          <div className="kpi-meta">Mensal + anual ÷ 12 (somente clientes ativos)</div>
        </article>

        <article className="kpi-card" style={{ "--kpi-accent": "#10B981" }}>
          <div className="kpi-label">
            <span>Recebido no Mês</span>
            <span className="pill mono">{kpis.referenceMonth}</span>
          </div>
          <div className="kpi-value mono is-positive">
            {formatBRLFromCents(kpis.receivedMonthCents)}
          </div>
          <div className="kpi-meta">Cobranças Pix baixadas como pagas no mês</div>
        </article>

        <article
          className="kpi-card"
          style={{ "--kpi-accent": kpis.overdueCents > 0 ? "#EF4444" : "#F59E0B" }}
        >
          <div className="kpi-label">
            <span>A Receber / Vencido</span>
            <span
              className={`pill mono ${
                kpis.overdueCount > 0 ? "pill-danger" : "pill-warning"
              }`}
            >
              {kpis.overdueCount > 0
                ? `${kpis.overdueCount} vencida${kpis.overdueCount > 1 ? "s" : ""}`
                : `${kpis.pendingCount} pendente${kpis.pendingCount === 1 ? "" : "s"}`}
            </span>
          </div>
          <div
            className={`kpi-value mono ${kpis.overdueCents > 0 ? "is-negative" : ""}`}
          >
            {formatBRLFromCents(kpis.receivableTotalCents)}
          </div>
          <div className="kpi-meta">
            Pendente: {formatBRLFromCents(kpis.pendingCents)} · Vencido:{" "}
            {formatBRLFromCents(kpis.overdueCents)}
          </div>
        </article>

        <article className="kpi-card" style={{ "--kpi-accent": "#06B6D4" }}>
          <div className="kpi-label">
            <span>Clientes &amp; Propostas</span>
            <span className="pill mono">{kpis.acceptedProposalsCount} aprovadas</span>
          </div>
          <div className="kpi-value mono">
            {kpis.activeClientsCount} / {kpis.openProposalsCount}
          </div>
          <div className="kpi-meta">
            {kpis.activeClientsCount} clientes ativos ({kpis.totalClientsCount} total) ·{" "}
            {kpis.openProposalsCount} propostas abertas
          </div>
        </article>
      </section>

      {/* 3 Abas */}
      <div className="infra-tabs" role="tablist" aria-label="Seções de Clientes e MRR">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "clientes"}
          className={`infra-tab ${activeTab === "clientes" ? "is-active" : ""}`}
          onClick={() => setActiveTab("clientes")}
        >
          Clientes &amp; Contratos ({clients.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "cobrancas"}
          className={`infra-tab ${activeTab === "cobrancas" ? "is-active" : ""}`}
          onClick={() => setActiveTab("cobrancas")}
        >
          Cobranças Pix ({invoices.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "propostas"}
          className={`infra-tab ${activeTab === "propostas" ? "is-active" : ""}`}
          onClick={() => setActiveTab("propostas")}
        >
          Propostas Comerciais ({proposals.length})
        </button>
      </div>

      {/* ====================================================================
          ABA 1: CLIENTES & CONTRATOS
         ==================================================================== */}
      {activeTab === "clientes" && (
        <section className="card">
          <div className="section-header">
            <div>
              <h2 className="section-title">Carteira de Clientes &amp; Contratos</h2>
              <p className="section-desc">
                Cadastre clientes reais, vincule licenças e gere cobranças Pix em 1 clique.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={openNewClientModal}
              disabled={!dbReady}
            >
              + Novo Cliente
            </button>
          </div>

          <div className="clients-controls">
            <input
              type="search"
              className="input"
              placeholder="Buscar por nome, contato, e-mail, telefone ou plano..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <select
              className="select"
              value={productFilter}
              onChange={(e) => setProductFilter(e.target.value)}
              aria-label="Filtrar por produto"
            >
              <option value="all">Todos os produtos</option>
              {CLIENT_PRODUCTS.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filtrar por status"
            >
              <option value="all">Todos os status</option>
              <option value="active">Ativo</option>
              <option value="proposal">Proposta</option>
              <option value="lead">Lead</option>
              <option value="paused">Pausado</option>
              <option value="churned">Churned</option>
            </select>
          </div>

          {filteredClients.length === 0 ? (
            <div className="license-empty">
              <p style={{ margin: "0 0 12px 0" }}>
                {clients.length === 0
                  ? "Nenhum cliente cadastrado ainda. O MRR começa em R$ 0,00 (zero dados fictícios)."
                  : "Nenhum cliente encontrado para os filtros selecionados."}
              </p>
              {clients.length === 0 && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={openNewClientModal}
                  disabled={!dbReady}
                >
                  + Cadastrar primeiro cliente
                </button>
              )}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Produto &amp; Plano</th>
                    <th>MRR / Ciclo</th>
                    <th>Status</th>
                    <th>Contrato / Licença</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredClients.map((client) => {
                    const prod = CLIENT_PRODUCT_MAP[client.product_slug];
                    const statusInfo = CLIENT_STATUS_META[client.status] || {
                      label: client.status,
                      className: "",
                    };
                    const contractInfo = CONTRACT_STATUS_META[client.contract_status] || {
                      label: client.contract_status,
                      className: "",
                    };
                    const linkedLicense = client.license_id ? licenseMap[client.license_id] : null;
                    const bidInfo = parseBidProvisionInfo(client.notes);
                    const monthlyImpact = toClientMonthlyMrrCents(client);
                    const waHref = buildWhatsAppLink(
                      client.phone,
                      `Olá ${client.contact_name || client.name}! Aqui é da Gumô Vibe Tech.`
                    );

                    return (
                      <tr key={client.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{client.name}</div>
                          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                            {[client.contact_name, client.email, client.phone]
                              .filter(Boolean)
                              .join(" · ") || "Sem contato cadastrado"}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                            <span
                              className="product-accent-dot"
                              style={{ backgroundColor: prod?.accent || "#7C3AED" }}
                            />
                            <span style={{ fontWeight: 600 }}>
                              {prod?.name || client.product_slug}
                            </span>
                          </div>
                          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                            Plano {client.plan_name} · Dia {client.billing_day}
                          </div>
                        </td>
                        <td>
                          <div className="mono" style={{ fontWeight: 700 }}>
                            {formatBRLFromCents(client.mrr_cents)}
                          </div>
                          <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                            {CYCLE_LABELS[client.billing_cycle] || client.billing_cycle}
                            {client.billing_cycle === "yearly" && monthlyImpact > 0
                              ? ` · MRR ${formatBRLFromCents(monthlyImpact)}`
                              : ""}
                          </div>
                        </td>
                        <td>
                          <span className={`pill ${statusInfo.className}`}>
                            <span className="pill-dot" />
                            {statusInfo.label}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            <span className={`pill ${contractInfo.className}`} style={{ width: "fit-content" }}>
                              Contrato: {contractInfo.label}
                            </span>
                            {bidInfo.provisioned && (
                              <span
                                className="pill pill-success"
                                style={{ width: "fit-content" }}
                                title={`Tenant ${bidInfo.tenantId || "ativo"}${bidInfo.ownerEmail ? ` · ${bidInfo.ownerEmail}` : ""}`}
                              >
                                <span className="pill-dot" />
                                Provisionado no Bid
                              </span>
                            )}
                            {bidInfo.provisioned && bidInfo.tenantId && (
                              <span className="mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                                {bidInfo.tenantId}
                              </span>
                            )}
                            {linkedLicense && (
                              <span className="mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                                {linkedLicense.license_key}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <div className="license-actions-wrap">
                            {(client.product_slug === "gumo-bid" ||
                              client.product_slug === "gumo-lances") && (
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{
                                  borderColor: "rgba(16, 185, 129, 0.45)",
                                  background: bidInfo.provisioned
                                    ? "transparent"
                                    : "var(--success-soft)",
                                  color: "var(--success)",
                                  fontWeight: 600,
                                }}
                                onClick={() => openProvisionModal(client, "bid_tenant")}
                                disabled={!dbReady}
                              >
                                Provisionar no Gumô Bid
                              </button>
                            )}
                            {client.status === "active" && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => openProvisionModal(client)}
                                disabled={!dbReady}
                              >
                                Emitir Licença / Provisionar
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => handleQuickPixForClient(client)}
                              disabled={!dbReady || busyId === `pix-${client.id}`}
                            >
                              {busyId === `pix-${client.id}` ? "Gerando..." : "Gerar Pix"}
                            </button>
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-sm"
                            >
                              WhatsApp
                            </a>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => openEditClientModal(client)}
                              disabled={!dbReady}
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => handleDeleteClient(client)}
                              disabled={!dbReady || busyId === client.id}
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
          )}
        </section>
      )}

      {/* ====================================================================
          ABA 2: COBRANÇAS PIX
         ==================================================================== */}
      {activeTab === "cobrancas" && (
        <section className="card">
          <div className="section-header">
            <div>
              <h2 className="section-title">Cobranças Pix (BR Code EMV BACEN)</h2>
              <p className="section-desc">
                Chave ativa: <strong className="mono">{pixConfig.key}</strong> ({pixConfig.merchantName} ·{" "}
                {pixConfig.merchantCity})
              </p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <input
                type="month"
                className="input input-sm mono"
                style={{ width: "auto" }}
                value={batchMonth}
                onChange={(e) => setBatchMonth(e.target.value)}
                aria-label="Mês de referência do lote"
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleGenerateMonthlyBatch}
                disabled={!dbReady || batchBusy}
              >
                {batchBusy ? "Gerando lote..." : "Gerar Faturas do Mês"}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setPixForm(pixConfig);
                  setPixModalOpen(true);
                }}
                disabled={!dbReady}
              >
                Configurar Chave Pix
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setInvoiceForm({
                    ...EMPTY_INVOICE_FORM,
                    client_id: clients[0]?.id || "",
                    reference_month: batchMonth,
                  });
                  setInvoiceModalOpen(true);
                }}
                disabled={!dbReady || clients.length === 0}
              >
                + Avulsa
              </button>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
            {[
              { id: "all", label: "Todas" },
              { id: "pending", label: "Pendentes" },
              { id: "overdue", label: "Vencidas" },
              { id: "paid", label: "Pagas" },
              { id: "canceled", label: "Canceladas" },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`btn btn-sm ${invoiceStatusFilter === item.id ? "btn-primary" : ""}`}
                onClick={() => setInvoiceStatusFilter(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {filteredInvoices.length === 0 ? (
            <div className="license-empty">
              <p style={{ margin: "0 0 12px 0" }}>
                Nenhuma cobrança Pix registrada para este filtro. Use{" "}
                <strong>Gerar Faturas do Mês</strong> para faturar todos os clientes ativos sem
                duplicidade.
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Cliente / Descrição</th>
                    <th>Referência</th>
                    <th>Vencimento</th>
                    <th>Valor</th>
                    <th>Status</th>
                    <th>Ações Pix</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInvoices.map((inv) => {
                    const effectiveStatus = getEffectiveInvoiceStatus(inv);
                    const statusInfo = INVOICE_STATUS_META[effectiveStatus] || {
                      label: effectiveStatus,
                      className: "",
                    };
                    const waInvoiceHref = buildWhatsAppLink(
                      inv.client_phone,
                      `Olá ${inv.client_name || ""}! Segue a cobrança referente a ${inv.description} no valor de ${formatBRLFromCents(inv.amount_cents)} (vencimento ${formatDateBr(inv.due_date)}).\n\nPix Copia e Cola:\n${inv.pix_payload || ""}`
                    );

                    return (
                      <tr key={inv.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>
                            {inv.client_name || "Cliente removido"}
                          </div>
                          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                            {inv.description}
                          </div>
                        </td>
                        <td className="mono">{inv.reference_month}</td>
                        <td className="mono">{formatDateBr(inv.due_date)}</td>
                        <td className="mono" style={{ fontWeight: 700 }}>
                          {formatBRLFromCents(inv.amount_cents)}
                        </td>
                        <td>
                          <span className={`pill ${statusInfo.className}`}>
                            <span className="pill-dot" />
                            {statusInfo.label}
                          </span>
                          {inv.paid_at && (
                            <div style={{ fontSize: 11, color: "var(--text-tertiary)", marginTop: 3 }}>
                              Pago em {formatDateBr(inv.paid_at)}
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="license-actions-wrap">
                            {inv.pix_payload && (
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() =>
                                  copyText(
                                    `inv-${inv.id}`,
                                    inv.pix_payload,
                                    `Código Pix Copia e Cola (${formatBRLFromCents(inv.amount_cents)}) copiado.`
                                  )
                                }
                              >
                                {copiedTag === `inv-${inv.id}`
                                  ? <><CheckIcon /> Copiado</>
                                  : "Copiar Pix Copia e Cola"}
                              </button>
                            )}
                            {inv.status !== "paid" && inv.status !== "canceled" && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={!dbReady || busyId === inv.id}
                                onClick={() =>
                                  handleUpdateInvoice(
                                    inv.id,
                                    { status: "paid" },
                                    `Cobrança de ${inv.client_name || "cliente"} marcada como paga.`
                                  )
                                }
                              >
                                Marcar Pago
                              </button>
                            )}
                            {inv.status === "paid" && (
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={!dbReady || busyId === inv.id}
                                onClick={() =>
                                  handleUpdateInvoice(
                                    inv.id,
                                    { status: "pending" },
                                    "Cobrança reaberta como pendente."
                                  )
                                }
                              >
                                Reabrir
                              </button>
                            )}
                            <a
                              href={waInvoiceHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-sm"
                            >
                              WhatsApp
                            </a>
                            {inv.status !== "canceled" && inv.status !== "paid" && (
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={!dbReady || busyId === inv.id}
                                onClick={() =>
                                  handleUpdateInvoice(
                                    inv.id,
                                    { action: "regenerate_pix" },
                                    "Código Pix regenerado com a chave atual."
                                  )
                                }
                              >
                                <RefreshIcon /> Pix
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              disabled={!dbReady || busyId === inv.id}
                              onClick={() => handleDeleteInvoice(inv)}
                              title="Excluir esta cobrança Pix"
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
          )}
        </section>
      )}

      {/* ====================================================================
          ABA 3: PROPOSTAS COMERCIAIS
         ==================================================================== */}
      {activeTab === "propostas" && (
        <section className="card">
          <div className="section-header">
            <div>
              <h2 className="section-title">Propostas Comerciais &amp; Portal Público</h2>
              <p className="section-desc">
                Envie propostas com link exclusivo em <code className="mono">/p/[slug]</code>{" "}
                para aprovação online do cliente, acompanhe quando o prospect abre (alerta no
                ntfy) e converta em cliente ativo com 1 clique.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={openNewProposalModal}
              disabled={!dbReady}
            >
              + Nova Proposta
            </button>
          </div>

          {proposals.length === 0 ? (
            <div className="license-empty">
              <p style={{ margin: "0 0 12px 0" }}>
                Nenhuma proposta comercial criada ainda.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={openNewProposalModal}
                disabled={!dbReady}
              >
                + Criar primeira proposta
              </button>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Proposta / Cliente</th>
                    <th>Produto</th>
                    <th>Investimento</th>
                    <th>Validade / Status</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {proposals.map((prop) => {
                    const prod = CLIENT_PRODUCT_MAP[prop.product_slug];
                    const statusInfo = proposalEngagementBadge(prop);
                    const timeline = buildProposalTimeline(prop);
                    const publicPath = `/p/${prop.slug}`;
                    const publicUrl = originUrl ? `${originUrl}${publicPath}` : publicPath;
                    const copied = copiedTag === `prop-${prop.id}`;

                    return (
                      <tr key={prop.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{prop.title}</div>
                          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                            {prop.client_name} ·{" "}
                            <span className="mono">{publicPath}</span>
                          </div>
                          {prop.accepted_by && (
                            <div style={{ fontSize: 11.5, color: "var(--success)", marginTop: 2 }}>
                              Resposta por {prop.accepted_by}
                              {prop.accepted_at ? ` em ${formatDateBr(prop.accepted_at)}` : ""}
                            </div>
                          )}
                        </td>
                        <td>
                          <span style={{ fontWeight: 600 }}>
                            {prod?.name || prop.product_slug}
                          </span>
                          <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                            {(prop.deliverables || []).length} entregas
                          </div>
                        </td>
                        <td>
                          <div className="mono" style={{ fontWeight: 700 }}>
                            {formatBRLFromCents(prop.mrr_cents)}/mês
                          </div>
                          {prop.setup_cents > 0 && (
                            <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                              Setup: {formatBRLFromCents(prop.setup_cents)}
                            </div>
                          )}
                        </td>
                        <td>
                          <span className={`pill ${statusInfo.className}`}>
                            <span className="pill-dot" />
                            {statusInfo.label}
                          </span>
                          <ol className="proposal-timeline" aria-label="Linha do tempo da proposta">
                            {timeline.map((step) => (
                              <li
                                key={step.key}
                                className={`proposal-timeline-step${step.done ? " is-done" : ""}${
                                  step.key === "declined" ? " is-declined" : ""
                                }`}
                                title={step.at ? formatDateBr(step.at) : undefined}
                              >
                                <span className="proposal-timeline-dot" aria-hidden="true" />
                                <span>{step.label}</span>
                              </li>
                            ))}
                          </ol>
                          {prop.last_viewed_at && (
                            <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 4 }}>
                              Última visualização: {formatDateBr(prop.last_viewed_at)}
                            </div>
                          )}
                          <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 4 }}>
                            Validade: {formatDateBr(prop.valid_until)}
                          </div>
                        </td>
                        <td>
                          <div className="license-actions-wrap">
                            <button
                              type="button"
                              className={`btn btn-sm${copied ? " btn-copied" : ""}`}
                              onClick={() => copyText(`prop-${prop.id}`, publicUrl)}
                              aria-live="polite"
                              title={publicUrl}
                            >
                              {copied ? "Copiado!" : "Copiar link"}
                            </button>
                            <a
                              href={publicPath}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-sm"
                            >
                              Abrir <ExternalLinkIcon />
                            </a>
                            {!prop.client_id && prop.status !== "declined" && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={!dbReady || busyId === `conv-${prop.id}`}
                                onClick={() => handleConvertProposal(prop)}
                              >
                                {busyId === `conv-${prop.id}`
                                  ? "Convertendo..."
                                  : "Converter em Cliente Ativo"}
                              </button>
                            )}
                            {prop.client_id && (
                              <span className="pill pill-success"><CheckIcon size={12} /> Convertida</span>
                            )}
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => openEditProposalModal(prop)}
                              disabled={!dbReady}
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => handleDeleteProposal(prop)}
                              disabled={!dbReady || busyId === prop.id}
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
          )}
        </section>
      )}

      {/* ====================================================================
          MODAL: NOVO / EDITAR CLIENTE
         ==================================================================== */}
      {clientModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={clientForm.id ? "Editar cliente" : "Novo cliente"}
          onClick={(e) => {
            if (e.target === e.currentTarget) setClientModalOpen(false);
          }}
        >
          <form className="license-modal" onSubmit={handleSaveClient}>
            <div
              className="section-header"
              style={{ padding: "18px 20px", marginBottom: 0, borderBottom: "1px solid var(--border)" }}
            >
              <div>
                <h2 className="section-title">
                  {clientForm.id ? "Editar Cliente" : "Novo Cliente"}
                </h2>
                <p className="section-desc">
                  Clientes com status Ativo entram automaticamente no cálculo real de MRR do Cockpit.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setClientModalOpen(false)}
              >
                Fechar
              </button>
            </div>

            <div className="license-modal-body">
              <div className="form-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
                <div className="field">
                  <label htmlFor="cli-doc">CPF / CNPJ (opcional)</label>
                  {/* CNPJ de 14 dígitos busca na Receita e preenche nome e contato vazios; e-mail/telefone da Receita
                      só entram pelo botão "Usar este contato" (podem ser do contador). Google Maps só sob demanda. CPF nunca busca. */}
                  <CnpjLookupField
                    id="cli-doc"
                    allowCpf
                    inputClassName="input"
                    value={clientForm.document}
                    onValueChange={(next) => setClientForm((prev) => ({ ...prev, document: next }))}
                    fieldLabels={{
                      name: "Empresa / Cliente",
                      contact_name: "Nome do Contato",
                    }}
                    buildFields={(data) => ({
                      name: data.nome_fantasia || data.razao_social,
                      contact_name: data.contato_sugerido,
                    })}
                    contactFields={{ email: "email", phone: "phone" }}
                    googlePlaces
                    readValues={() => clientForm}
                    applyValues={(values) => setClientForm((prev) => ({ ...prev, ...values }))}
                  />
                </div>
                <div className="field">
                  <label htmlFor="cli-name">Empresa / Nome do Cliente *</label>
                  <input
                    id="cli-name"
                    className="input"
                    required
                    value={clientForm.name}
                    onChange={(e) => setClientForm({ ...clientForm, name: e.target.value })}
                    placeholder="Ex.: Distribuidora Cerrado"
                  />
                </div>
                <div className="field">
                  <label htmlFor="cli-contact">Nome do Contato</label>
                  <input
                    id="cli-contact"
                    className="input"
                    value={clientForm.contact_name}
                    onChange={(e) =>
                      setClientForm({ ...clientForm, contact_name: e.target.value })
                    }
                    placeholder="Ex.: João Silva"
                  />
                </div>
                <div className="field">
                  <label htmlFor="cli-email">E-mail</label>
                  <input
                    id="cli-email"
                    type="email"
                    className="input"
                    value={clientForm.email}
                    onChange={(e) => setClientForm({ ...clientForm, email: e.target.value })}
                    placeholder="financeiro@empresa.com.br"
                  />
                </div>
                <div className="field">
                  <label htmlFor="cli-phone">WhatsApp / Telefone</label>
                  <input
                    id="cli-phone"
                    className="input"
                    value={clientForm.phone}
                    onChange={(e) => setClientForm({ ...clientForm, phone: e.target.value })}
                    placeholder="(65) 99999-0000"
                  />
                </div>
                <div className="field">
                  <label htmlFor="cli-product">Produto Gumô *</label>
                  <select
                    id="cli-product"
                    className="select"
                    value={clientForm.product_slug}
                    onChange={(e) =>
                      setClientForm({ ...clientForm, product_slug: e.target.value })
                    }
                  >
                    {CLIENT_PRODUCTS.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="cli-plan">Plano</label>
                  <input
                    id="cli-plan"
                    className="input"
                    value={clientForm.plan_name}
                    onChange={(e) => setClientForm({ ...clientForm, plan_name: e.target.value })}
                    placeholder="Pro / Enterprise"
                  />
                </div>
                <div className="field">
                  <label htmlFor="cli-mrr">Valor do Contrato (R$)</label>
                  <input
                    id="cli-mrr"
                    className="input mono"
                    value={clientForm.mrr_brl}
                    onChange={(e) => setClientForm({ ...clientForm, mrr_brl: e.target.value })}
                    placeholder="297,00"
                  />
                </div>
                <div className="field">
                  <label htmlFor="cli-cycle">Ciclo de Cobrança</label>
                  <select
                    id="cli-cycle"
                    className="select"
                    value={clientForm.billing_cycle}
                    onChange={(e) =>
                      setClientForm({ ...clientForm, billing_cycle: e.target.value })
                    }
                  >
                    <option value="monthly">Mensal (entra integral no MRR)</option>
                    <option value="yearly">Anual (entra ÷ 12 no MRR)</option>
                    <option value="one_time">Projeto Avulso (não entra no MRR)</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="cli-day">Dia de Vencimento (1–28)</label>
                  <input
                    id="cli-day"
                    type="number"
                    min={1}
                    max={28}
                    className="input mono"
                    value={clientForm.billing_day}
                    onChange={(e) =>
                      setClientForm({ ...clientForm, billing_day: e.target.value })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="cli-status">Status do Cliente</label>
                  <select
                    id="cli-status"
                    className="select"
                    value={clientForm.status}
                    onChange={(e) => setClientForm({ ...clientForm, status: e.target.value })}
                  >
                    <option value="active">Ativo</option>
                    <option value="proposal">Em Proposta</option>
                    <option value="lead">Lead</option>
                    <option value="paused">Pausado</option>
                    <option value="churned">Churned</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="cli-contract">Status do Contrato</label>
                  <select
                    id="cli-contract"
                    className="select"
                    value={clientForm.contract_status}
                    onChange={(e) =>
                      setClientForm({ ...clientForm, contract_status: e.target.value })
                    }
                  >
                    <option value="pending">Pendente</option>
                    <option value="sent">Enviado</option>
                    <option value="signed">Assinado</option>
                  </select>
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="cli-license">Vincular Licença Ed25519 (Onda 2 — opcional)</label>
                  <select
                    id="cli-license"
                    className="select mono"
                    value={clientForm.license_id}
                    onChange={(e) =>
                      setClientForm({ ...clientForm, license_id: e.target.value })
                    }
                  >
                    <option value="">Sem licença vinculada</option>
                    {licenses.map((lic) => (
                      <option key={lic.id} value={lic.id}>
                        {lic.license_key} · {lic.customer_name} ({lic.product_slug} · {lic.status})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="cli-notes">Observações</label>
                  <textarea
                    id="cli-notes"
                    className="textarea"
                    rows={3}
                    value={clientForm.notes}
                    onChange={(e) => setClientForm({ ...clientForm, notes: e.target.value })}
                    placeholder="Condições combinadas, escopo ou detalhes de cobrança..."
                  />
                </div>
                {clientForm.id && (() => {
                  const detailBidInfo = parseBidProvisionInfo(clientForm.notes);
                  return (
                    <div
                      className="field"
                      style={{
                        gridColumn: "1 / -1",
                        padding: "12px 14px",
                        borderRadius: 12,
                        border: "1px solid var(--border)",
                        background: "var(--surface-elevated)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                          flexWrap: "wrap",
                        }}
                      >
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <strong style={{ fontSize: 13 }}>Gumô Bid Cloud</strong>
                            {detailBidInfo.provisioned ? (
                              <span className="pill pill-success">
                                <span className="pill-dot" />
                                Provisionado no Bid
                              </span>
                            ) : (
                              <span className="pill">Ainda não provisionado</span>
                            )}
                          </div>
                          <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                            {detailBidInfo.provisioned
                              ? `Tenant ${detailBidInfo.tenantId || "ativo"}${detailBidInfo.ownerEmail ? ` · ${detailBidInfo.ownerEmail}` : ""}`
                              : "Crie o tenant e o usuário owner no Gumô Bid em 1 clique com e-mail de boas-vindas."}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{
                            borderColor: "rgba(16, 185, 129, 0.45)",
                            background: detailBidInfo.provisioned
                              ? "transparent"
                              : "var(--success-soft)",
                            color: "var(--success)",
                            fontWeight: 600,
                          }}
                          disabled={!dbReady}
                          onClick={() => {
                            const draftClient = {
                              id: clientForm.id,
                              name: clientForm.name.trim(),
                              contact_name: clientForm.contact_name.trim(),
                              email: clientForm.email.trim(),
                              document: clientForm.document.trim(),
                              product_slug: clientForm.product_slug,
                              plan_name: clientForm.plan_name,
                              notes: clientForm.notes,
                            };
                            setClientModalOpen(false);
                            openProvisionModal(draftClient, "bid_tenant");
                          }}
                        >
                          Provisionar no Gumô Bid
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>

            <div className="license-modal-footer">
              <button
                type="button"
                className="btn"
                onClick={() => setClientModalOpen(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingClient}>
                {savingClient
                  ? "Salvando..."
                  : clientForm.id
                  ? "Salvar Alterações"
                  : "Cadastrar Cliente"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ====================================================================
          MODAL: CONFIGURAR CHAVE PIX
         ==================================================================== */}
      {pixModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Configurar Chave Pix da Gumô"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPixModalOpen(false);
          }}
        >
          <form className="license-modal" onSubmit={handleSavePixConfig}>
            <div
              className="section-header"
              style={{ padding: "18px 20px", marginBottom: 0, borderBottom: "1px solid var(--border)" }}
            >
              <div>
                <h2 className="section-title">Configuração Pix (BR Code EMV)</h2>
                <p className="section-desc">
                  Usada automaticamente em todas as cobranças Pix geradas.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setPixModalOpen(false)}
              >
                Fechar
              </button>
            </div>

            <div className="license-modal-body">
              <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <div className="field">
                  <label htmlFor="pix-type">Tipo de Chave</label>
                  <select
                    id="pix-type"
                    className="select"
                    value={pixForm.keyType}
                    onChange={(e) => setPixForm({ ...pixForm, keyType: e.target.value })}
                  >
                    {PIX_KEY_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="pix-key">Chave Pix *</label>
                  <input
                    id="pix-key"
                    className="input mono"
                    required
                    value={pixForm.key}
                    onChange={(e) => setPixForm({ ...pixForm, key: e.target.value })}
                    placeholder="gumovibetech@gmail.com"
                  />
                </div>
                <div className="field">
                  <label htmlFor="pix-name">Recebedor (máx. 25 ASCII)</label>
                  <input
                    id="pix-name"
                    className="input mono"
                    maxLength={25}
                    value={pixForm.merchantName}
                    onChange={(e) => setPixForm({ ...pixForm, merchantName: e.target.value })}
                    placeholder="GUMO VIBE TECH"
                  />
                </div>
                <div className="field">
                  <label htmlFor="pix-city">Cidade (máx. 15 ASCII)</label>
                  <input
                    id="pix-city"
                    className="input mono"
                    maxLength={15}
                    value={pixForm.merchantCity}
                    onChange={(e) => setPixForm({ ...pixForm, merchantCity: e.target.value })}
                    placeholder="CUIABA"
                  />
                </div>
              </div>

              {pixPreviewPayload && (
                <div style={{ marginTop: 16 }}>
                  <div className="metric-mini-label">Prévia EMV (exemplo R$ 100,00 · CRC16 válido)</div>
                  <pre className="license-code-box mono" style={{ whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
                    {pixPreviewPayload}
                  </pre>
                </div>
              )}
            </div>

            <div className="license-modal-footer">
              <button type="button" className="btn" onClick={() => setPixModalOpen(false)}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingPix}>
                {savingPix ? "Salvando..." : "Salvar Configuração Pix"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ====================================================================
          MODAL: COBRANÇA PIX AVULSA
         ==================================================================== */}
      {invoiceModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Nova Cobrança Pix"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInvoiceModalOpen(false);
          }}
        >
          <form className="license-modal" onSubmit={handleSaveManualInvoice}>
            <div
              className="section-header"
              style={{ padding: "18px 20px", marginBottom: 0, borderBottom: "1px solid var(--border)" }}
            >
              <div>
                <h2 className="section-title">Nova Cobrança Pix Avulsa</h2>
                <p className="section-desc">
                  Gera o BR Code EMV Copia e Cola pronto para enviar ao cliente.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setInvoiceModalOpen(false)}
              >
                Fechar
              </button>
            </div>

            <div className="license-modal-body">
              <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="inv-client">Cliente *</label>
                  <select
                    id="inv-client"
                    className="select"
                    required
                    value={invoiceForm.client_id}
                    onChange={(e) => {
                      const picked = clients.find((c) => c.id === e.target.value);
                      setInvoiceForm({
                        ...invoiceForm,
                        client_id: e.target.value,
                        amount_brl: picked
                          ? centsToInputBRL(
                              toClientMonthlyMrrCents(picked) || picked.mrr_cents
                            )
                          : invoiceForm.amount_brl,
                      });
                    }}
                  >
                    <option value="">Selecione um cliente...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({CLIENT_PRODUCT_MAP[c.product_slug]?.name || c.product_slug})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="inv-month">Mês de Referência *</label>
                  <input
                    id="inv-month"
                    type="month"
                    className="input mono"
                    required
                    value={invoiceForm.reference_month}
                    onChange={(e) =>
                      setInvoiceForm({ ...invoiceForm, reference_month: e.target.value })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="inv-amount">Valor (R$) *</label>
                  <input
                    id="inv-amount"
                    className="input mono"
                    required
                    value={invoiceForm.amount_brl}
                    onChange={(e) =>
                      setInvoiceForm({ ...invoiceForm, amount_brl: e.target.value })
                    }
                    placeholder="297,00"
                  />
                </div>
                <div className="field">
                  <label htmlFor="inv-due">Vencimento</label>
                  <input
                    id="inv-due"
                    type="date"
                    className="input mono"
                    value={invoiceForm.due_date}
                    onChange={(e) =>
                      setInvoiceForm({ ...invoiceForm, due_date: e.target.value })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="inv-desc">Descrição</label>
                  <input
                    id="inv-desc"
                    className="input"
                    value={invoiceForm.description}
                    onChange={(e) =>
                      setInvoiceForm({ ...invoiceForm, description: e.target.value })
                    }
                    placeholder="Setup inicial / Mensalidade"
                  />
                </div>
              </div>
            </div>

            <div className="license-modal-footer">
              <button
                type="button"
                className="btn"
                onClick={() => setInvoiceModalOpen(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingInvoice}>
                {savingInvoice ? "Gerando..." : "Gerar Cobrança Pix"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ====================================================================
          MODAL: NOVA / EDITAR PROPOSTA
         ==================================================================== */}
      {proposalModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={proposalForm.id ? "Editar proposta" : "Nova proposta"}
          onClick={(e) => {
            if (e.target === e.currentTarget) setProposalModalOpen(false);
          }}
        >
          <form className="license-modal" onSubmit={handleSaveProposal}>
            <div
              className="section-header"
              style={{ padding: "18px 20px", marginBottom: 0, borderBottom: "1px solid var(--border)" }}
            >
              <div>
                <h2 className="section-title">
                  {proposalForm.id ? "Editar Proposta Comercial" : "Nova Proposta Comercial"}
                </h2>
                <p className="section-desc">
                  Gera uma página pública apresentável em{" "}
                  <code className="mono">/proposta/[slug]</code> para aprovação do cliente.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setProposalModalOpen(false)}
              >
                Fechar
              </button>
            </div>

            <div className="license-modal-body">
              <div className="form-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <div className="field">
                  <label htmlFor="prop-client-name">Nome do Cliente *</label>
                  <input
                    id="prop-client-name"
                    className="input"
                    required
                    value={proposalForm.client_name}
                    onChange={(e) =>
                      setProposalForm({ ...proposalForm, client_name: e.target.value })
                    }
                    placeholder="Ex.: Clínica Aurora"
                  />
                </div>
                <div className="field">
                  <label htmlFor="prop-product">Produto *</label>
                  <select
                    id="prop-product"
                    className="select"
                    value={proposalForm.product_slug}
                    onChange={(e) =>
                      setProposalForm({ ...proposalForm, product_slug: e.target.value })
                    }
                  >
                    {CLIENT_PRODUCTS.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="prop-title">Título da Proposta *</label>
                  <input
                    id="prop-title"
                    className="input"
                    required
                    value={proposalForm.title}
                    onChange={(e) => setProposalForm({ ...proposalForm, title: e.target.value })}
                    placeholder="Ex.: Implantação Gumô Flow Pro + Automação Comercial"
                  />
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="prop-summary">Resumo Executivo *</label>
                  <textarea
                    id="prop-summary"
                    className="textarea"
                    rows={3}
                    required
                    value={proposalForm.summary}
                    onChange={(e) => setProposalForm({ ...proposalForm, summary: e.target.value })}
                    placeholder="Objetivo da solução, contexto do negócio e ganhos esperados..."
                  />
                </div>
                <div className="field" style={{ gridColumn: "1 / -1" }}>
                  <label htmlFor="prop-deliverables">Entregas / Escopo (uma por linha)</label>
                  <textarea
                    id="prop-deliverables"
                    className="textarea"
                    rows={4}
                    value={proposalForm.deliverablesText}
                    onChange={(e) =>
                      setProposalForm({ ...proposalForm, deliverablesText: e.target.value })
                    }
                    placeholder={"Configuração inicial e migração de catálogo\nTreinamento da equipe comercial\nSuporte prioritário via WhatsApp"}
                  />
                </div>
                <div className="field">
                  <label htmlFor="prop-setup">Investimento Setup (R$)</label>
                  <input
                    id="prop-setup"
                    className="input mono"
                    value={proposalForm.setup_brl}
                    onChange={(e) =>
                      setProposalForm({ ...proposalForm, setup_brl: e.target.value })
                    }
                    placeholder="900,00"
                  />
                </div>
                <div className="field">
                  <label htmlFor="prop-mrr">Mensalidade Recorrente (R$)</label>
                  <input
                    id="prop-mrr"
                    className="input mono"
                    value={proposalForm.mrr_brl}
                    onChange={(e) => setProposalForm({ ...proposalForm, mrr_brl: e.target.value })}
                    placeholder="397,00"
                  />
                </div>
                <div className="field">
                  <label htmlFor="prop-valid">Válida até</label>
                  <input
                    id="prop-valid"
                    type="date"
                    className="input mono"
                    value={proposalForm.valid_until}
                    onChange={(e) =>
                      setProposalForm({ ...proposalForm, valid_until: e.target.value })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="prop-status">Status</label>
                  <select
                    id="prop-status"
                    className="select"
                    value={proposalForm.status}
                    onChange={(e) => setProposalForm({ ...proposalForm, status: e.target.value })}
                  >
                    <option value="sent">Enviada (pública em /proposta/[slug])</option>
                    <option value="draft">Rascunho (oculta do portal público)</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="license-modal-footer">
              <button
                type="button"
                className="btn"
                onClick={() => setProposalModalOpen(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingProposal}>
                {savingProposal
                  ? "Salvando..."
                  : proposalForm.id
                  ? "Salvar Proposta"
                  : "Publicar Proposta"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ====================================================================
          MODAL: 1 CLIQUE PARA VENDER — GUMÔ BID / GUMÔ FLOW / LICENÇA
         ==================================================================== */}
      {provisionModalClient && (() => {
        const modalBidInfo = parseBidProvisionInfo(provisionModalClient.notes);
        return (
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Provisionar Cliente ou Emitir Licença"
            onClick={(e) => {
              if (e.target === e.currentTarget) setProvisionModalClient(null);
            }}
          >
            <form className="license-modal" onSubmit={handleConfirmProvision}>
              <div
                className="section-header"
                style={{
                  padding: "18px 20px",
                  marginBottom: 0,
                  borderBottom: "1px solid var(--border)",
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <h2 className="section-title" style={{ margin: 0 }}>
                      {provisionForm.mode === "bid_tenant"
                        ? "Provisionar no Gumô Bid"
                        : "Emitir Licença / Provisionar"}
                    </h2>
                    {modalBidInfo.provisioned && (
                      <span className="pill pill-success">
                        <span className="pill-dot" />
                        Provisionado no Bid
                      </span>
                    )}
                  </div>
                  <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "var(--text-secondary)" }}>
                    Cliente: <strong>{provisionModalClient.name}</strong> ·{" "}
                    {CLIENT_PRODUCT_MAP[provisionModalClient.product_slug]?.name ||
                      provisionModalClient.product_slug}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setProvisionModalClient(null)}
                >
                  Fechar
                </button>
              </div>

              <div className="license-modal-body">
                <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      provisionForm.mode === "bid_tenant" ? "btn-primary" : ""
                    }`}
                    style={
                      provisionForm.mode === "bid_tenant"
                        ? { background: "#10B981", borderColor: "#10B981", color: "#FFFFFF" }
                        : undefined
                    }
                    onClick={() => {
                      setProvisionError("");
                      setProvisionResult(null);
                      setProvisionForm({ ...provisionForm, mode: "bid_tenant" });
                    }}
                  >
                    Provisionar no Gumô Bid
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      provisionForm.mode === "flow_tenant" ? "btn-primary" : ""
                    }`}
                    onClick={() => {
                      setProvisionError("");
                      setProvisionResult(null);
                      setProvisionForm({ ...provisionForm, mode: "flow_tenant" });
                    }}
                  >
                    Tenant Gumô Flow + Cota Gumô IA
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      provisionForm.mode === "license" ? "btn-primary" : ""
                    }`}
                    onClick={() => {
                      setProvisionError("");
                      setProvisionResult(null);
                      setProvisionForm({ ...provisionForm, mode: "license" });
                    }}
                  >
                    Licença Ed25519 (Desktop &amp; Web)
                  </button>
                </div>

                {provisionError && (
                  <div className="alert-banner is-danger" role="alert" style={{ marginBottom: 14 }}>
                    {provisionError}
                  </div>
                )}

                {provisionForm.mode === "bid_tenant" ? (
                  <div className="form-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
                    <div className="field">
                      <label htmlFor="prov-bid-tenant">Empresa / Tenant no Gumô Bid *</label>
                      <input
                        id="prov-bid-tenant"
                        className="input"
                        required
                        value={provisionForm.tenant_name}
                        onChange={(e) =>
                          setProvisionForm({ ...provisionForm, tenant_name: e.target.value })
                        }
                        placeholder="Ex.: Construtora Pantanal Ltda"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="prov-bid-cnpj">CNPJ (opcional)</label>
                      <CnpjLookupField
                        id="prov-bid-cnpj"
                        inputClassName="input"
                        value={provisionForm.cnpj}
                        onValueChange={(next) => setProvisionForm((prev) => ({ ...prev, cnpj: next }))}
                        fieldLabels={PROVISION_CNPJ_LABELS}
                        buildFields={(data) => ({ tenant_name: data.nome_fantasia || data.razao_social })}
                        readValues={() => provisionForm}
                        applyValues={(values) => setProvisionForm((prev) => ({ ...prev, ...values }))}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="prov-bid-owner-name">Nome do Responsável (Owner)</label>
                      <input
                        id="prov-bid-owner-name"
                        className="input"
                        value={provisionForm.owner_name}
                        onChange={(e) =>
                          setProvisionForm({ ...provisionForm, owner_name: e.target.value })
                        }
                        placeholder="Ex.: Maria Souza"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="prov-bid-owner-email">E-mail do Responsável (Owner) *</label>
                      <input
                        id="prov-bid-owner-email"
                        type="email"
                        className="input"
                        required
                        value={provisionForm.owner_email}
                        onChange={(e) =>
                          setProvisionForm({ ...provisionForm, owner_email: e.target.value })
                        }
                        placeholder="responsavel@empresa.com.br"
                      />
                    </div>
                    <div className="field" style={{ gridColumn: "1 / -1" }}>
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={provisionForm.send_invite_email}
                          onChange={(e) =>
                            setProvisionForm({
                              ...provisionForm,
                              send_invite_email: e.target.checked,
                            })
                          }
                        />
                        <span>
                          Enviar e-mail de boas-vindas com link de primeiro acesso (Resend · 48h)
                        </span>
                      </label>
                    </div>
                  </div>
                ) : provisionForm.mode === "license" ? (
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="prov-product">Produto</label>
                      <select
                        id="prov-product"
                        className="select"
                        value={provisionForm.product_slug}
                        onChange={(e) => {
                          const slug = e.target.value;
                          const isDesktop = slug === "gumo-bid" || slug === "gumo-lances";
                          setProvisionForm({
                            ...provisionForm,
                            product_slug: slug,
                            license_type: isDesktop ? "desktop" : "web",
                          });
                        }}
                      >
                        <option value="gumo-bid">Gumô Bid (Desktop Ed25519)</option>
                        <option value="gumo-flow">Gumô Flow (Web)</option>
                        <option value="gumo-cortex">Gumô IA (Web)</option>
                        <option value="gumo-radar">Gumô Radar (Web)</option>
                        <option value="gumo-hive">Gumô Hive (Web)</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="prov-type">Tipo</label>
                      <select
                        id="prov-type"
                        className="select"
                        value={provisionForm.license_type}
                        onChange={(e) =>
                          setProvisionForm({ ...provisionForm, license_type: e.target.value })
                        }
                      >
                        <option value="desktop">Desktop (auto-bind máquina)</option>
                        <option value="web">Web / SaaS</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="prov-plan">Plano</label>
                      <select
                        id="prov-plan"
                        className="select"
                        value={provisionForm.plan}
                        onChange={(e) =>
                          setProvisionForm({ ...provisionForm, plan: e.target.value })
                        }
                      >
                        <option value="trial">Trial</option>
                        <option value="starter">Starter</option>
                        <option value="pro">Pro</option>
                        <option value="enterprise">Enterprise</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="prov-seats">Assentos</label>
                      <input
                        id="prov-seats"
                        type="number"
                        min={1}
                        max={100}
                        className="input mono"
                        value={provisionForm.max_seats}
                        onChange={(e) =>
                          setProvisionForm({ ...provisionForm, max_seats: e.target.value })
                        }
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="prov-validity">Validade</label>
                      <select
                        id="prov-validity"
                        className="select"
                        value={provisionForm.validityDays}
                        onChange={(e) =>
                          setProvisionForm({ ...provisionForm, validityDays: e.target.value })
                        }
                      >
                        <option value="30">30 dias</option>
                        <option value="90">90 dias</option>
                        <option value="365">1 ano (365 dias)</option>
                        <option value="0">Vitalícia</option>
                      </select>
                    </div>
                  </div>
                ) : (
                  <div className="form-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
                    <div className="field">
                      <label htmlFor="prov-tenant">Empresa no Gumô Flow *</label>
                      <input
                        id="prov-tenant"
                        className="input"
                        required
                        value={provisionForm.tenant_name}
                        onChange={(e) =>
                          setProvisionForm({ ...provisionForm, tenant_name: e.target.value })
                        }
                        placeholder="Ex.: Distribuidora Boa Safra"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="prov-flow-cnpj">CNPJ (opcional)</label>
                      <CnpjLookupField
                        id="prov-flow-cnpj"
                        inputClassName="input"
                        value={provisionForm.cnpj}
                        onValueChange={(next) => setProvisionForm((prev) => ({ ...prev, cnpj: next }))}
                        fieldLabels={PROVISION_CNPJ_LABELS}
                        buildFields={(data) => ({ tenant_name: data.nome_fantasia || data.razao_social })}
                        readValues={() => provisionForm}
                        applyValues={(values) => setProvisionForm((prev) => ({ ...prev, ...values }))}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="prov-flow-owner-name">Nome do Responsável (Dono)</label>
                      <input
                        id="prov-flow-owner-name"
                        className="input"
                        value={provisionForm.owner_name}
                        onChange={(e) =>
                          setProvisionForm({ ...provisionForm, owner_name: e.target.value })
                        }
                        placeholder="Ex.: Marina Alves"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="prov-flow-owner-email">E-mail do Responsável (Dono) *</label>
                      <input
                        id="prov-flow-owner-email"
                        type="email"
                        className="input"
                        required
                        value={provisionForm.owner_email}
                        onChange={(e) =>
                          setProvisionForm({ ...provisionForm, owner_email: e.target.value })
                        }
                        placeholder="responsavel@empresa.com.br"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="prov-quota">Cota mensal Gumô IA da empresa (msgs/mês)</label>
                      <input
                        id="prov-quota"
                        type="number"
                        min={1}
                        max={100000}
                        className="input mono"
                        value={provisionForm.messages_limit}
                        onChange={(e) =>
                          setProvisionForm({ ...provisionForm, messages_limit: e.target.value })
                        }
                      />
                    </div>
                    <div className="field" style={{ gridColumn: "1 / -1" }}>
                      <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={provisionForm.send_invite_email}
                          onChange={(e) =>
                            setProvisionForm({ ...provisionForm, send_invite_email: e.target.checked })
                          }
                        />
                        <span>Enviar e-mail de boas-vindas com link de criação de senha (Resend · 48h)</span>
                      </label>
                    </div>
                    <div className="field" style={{ gridColumn: "1 / -1" }}>
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={provisionForm.issue_web_license}
                          onChange={(e) =>
                            setProvisionForm({
                              ...provisionForm,
                              issue_web_license: e.target.checked,
                            })
                          }
                        />
                        <span>Emitir também licença Web Ed25519 vinculada a este cliente</span>
                      </label>
                    </div>
                  </div>
                )}

                {provisionResult && (
                  <div className="alert-banner is-info" style={{ marginTop: 16 }}>
                    {provisionResult.bidProvision && (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 10,
                            flexWrap: "wrap",
                          }}
                        >
                          <div>
                            <strong>
                              {provisionResult.bidProvision.alreadyExisted
                                ? "Tenant já existente no Gumô Bid:"
                                : "Tenant criado no Gumô Bid:"}
                            </strong>{" "}
                            <code className="mono">{provisionResult.bidProvision.tenantId}</code>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() =>
                              copyText(
                                "prov-bid-id",
                                provisionResult.bidProvision.tenantId,
                                "ID do tenant Gumô Bid copiado."
                              )
                            }
                          >
                            {copiedTag === "prov-bid-id" ? <><CheckIcon /> Copiado</> : "Copiar ID"}
                          </button>
                        </div>
                        <div style={{ fontSize: 12.5 }}>
                          Responsável:{" "}
                          <strong className="mono">
                            {provisionResult.bidProvision.ownerEmail}
                          </strong>{" "}
                          ·{" "}
                          {provisionResult.bidProvision.inviteEmailSent
                            ? <><CheckIcon /> E-mail de boas-vindas enviado pelo Resend</>
                            : "E-mail de boas-vindas não enviado (acesso liberado via Google/Microsoft ou recuperação de senha)."}
                        </div>
                        <div>
                          <a
                            href={
                              provisionResult.bidProvision.bidUrl ||
                              "https://bid.gumovibetech.com.br"
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-sm"
                          >
                            Abrir Gumô Bid <ExternalLinkIcon />
                          </a>
                        </div>
                      </div>
                    )}
                    {provisionResult.license?.license_key && (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                          flexWrap: "wrap",
                        }}
                      >
                        <div>
                          <strong>Chave Ed25519 vinculada:</strong>{" "}
                          <code className="mono">{provisionResult.license.license_key}</code>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            copyText(
                              "prov-key",
                              provisionResult.license.license_key,
                              "Chave de licença copiada."
                            )
                          }
                        >
                          {copiedTag === "prov-key" ? <><CheckIcon /> Copiado</> : "Copiar Chave"}
                        </button>
                      </div>
                    )}
                    {provisionResult.flowProvision && (
                      <div style={{ marginBottom: 8 }}>
                        <strong>
                          {flowProvisionHeading(provisionResult.flowProvision)}
                        </strong>{" "}
                        <code className="mono">#{provisionResult.flowProvision.companyId}</code> ·{" "}
                        {provisionResult.flowProvision.ownerEmail}
                      </div>
                    )}
                    {provisionResult.telemetrySnapshot && (
                      <div style={{ marginTop: provisionResult.license ? 8 : 0 }}>
                        <strong>Cota Gumô IA registrada:</strong>{" "}
                        {provisionResult.telemetrySnapshot.tenant_name} · Cota{" "}
                        <span className="mono">
                          {provisionResult.telemetrySnapshot.messages_used}/
                          {provisionResult.telemetrySnapshot.messages_limit} msgs
                        </span>{" "}
                        ({provisionResult.telemetrySnapshot.month_key})
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="license-modal-footer">
                {provisionForm.mode !== "bid_tenant" && (
                  <a
                    href={`/licencas?prefill=1&product=${encodeURIComponent(
                      provisionForm.product_slug
                    )}&type=${encodeURIComponent(
                      provisionForm.license_type
                    )}&name=${encodeURIComponent(
                      provisionModalClient.name || ""
                    )}&email=${encodeURIComponent(
                      provisionModalClient.email || ""
                    )}&doc=${encodeURIComponent(
                      provisionModalClient.document || ""
                    )}&plan=${encodeURIComponent(provisionForm.plan)}`}
                    className="btn btn-sm"
                    style={{ marginRight: "auto" }}
                  >
                    Abrir em /licencas
                  </a>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={() => setProvisionModalClient(null)}
                >
                  Fechar
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={
                    provisionForm.mode === "bid_tenant"
                      ? { background: "#10B981", borderColor: "#10B981", color: "#FFFFFF" }
                      : undefined
                  }
                  disabled={provisioning}
                >
                  {provisioning
                    ? provisionForm.mode === "bid_tenant"
                      ? "Provisionando no Bid..."
                      : provisionForm.mode === "flow_tenant"
                      ? "Provisionando no Flow..."
                      : "Provisionando..."
                    : provisionForm.mode === "bid_tenant"
                    ? "Provisionar no Gumô Bid"
                    : provisionForm.mode === "flow_tenant"
                    ? "Provisionar no Gumô Flow"
                    : "Emitir Licença Ed25519"}
                </button>
              </div>
            </form>
          </div>
        );
      })()}
      {confirmDialog}
    </div>
  );
}
