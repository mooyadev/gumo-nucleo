"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ALL_NAV_ITEMS } from "@/lib/navigation";
import { formatBRLFromCents, toMonthlyCostCents } from "@/lib/metrics";

export function GlobalSearchModal({
  open,
  onClose,
  products = [],
  infraCosts = [],
  onOpenAi,
  onToggleTheme,
  onNavigateStart,
}) {
  const router = useRouter();
  const inputRef = useRef(null);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIndex(0);
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 15);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [open]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();

    const screens = ALL_NAV_ITEMS.filter((item) => {
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.sectionTitle.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.href.toLowerCase().includes(q)
      );
    }).map((item) => ({
      id: `nav-${item.href}`,
      title: item.label,
      subtitle: `${item.sectionTitle} · ${item.description}`,
      badge: item.wave || "Ativo",
      action: () => {
        onNavigateStart?.(item.href);
        router.push(item.href);
        onClose();
      },
    }));

    const quickActions = [
      {
        id: "action-ai",
        title: "Abrir Gumô IA",
        subtitle: "Assistente contextual da Central Interna",
        badge: "IA",
        action: () => {
          onClose();
          onOpenAi?.();
        },
      },
      {
        id: "action-theme",
        title: "Alternar Modo Escuro / Claro",
        subtitle: "Persiste preferência via cookie SSR sem flash",
        badge: "Tema",
        action: () => {
          onToggleTheme?.();
          onClose();
        },
      },
    ].filter(
      (act) =>
        !q ||
        act.title.toLowerCase().includes(q) ||
        act.subtitle.toLowerCase().includes(q)
    );

    const matchedProducts = products
      .filter((p) => {
        if (!q) return true;
        return (
          String(p.name || "").toLowerCase().includes(q) ||
          String(p.slug || "").toLowerCase().includes(q) ||
          String(p.type || "").toLowerCase().includes(q) ||
          String(p.status || "").toLowerCase().includes(q) ||
          String(p.prod_url || "").toLowerCase().includes(q)
        );
      })
      .map((p) => ({
        id: `prod-${p.id}`,
        title: p.name,
        subtitle: `${p.type} · ${p.version} · ${p.prod_url || "Sem URL de produção"}`,
        badge: p.status,
        action: () => {
          onNavigateStart?.("/infra");
          router.push("/infra");
          onClose();
        },
      }));

    const matchedCosts = infraCosts
      .filter((c) => {
        if (!q) return true;
        return (
          String(c.name || "").toLowerCase().includes(q) ||
          String(c.cycle || "").toLowerCase().includes(q) ||
          String(c.renew_info || "").toLowerCase().includes(q) ||
          String(c.status || "").toLowerCase().includes(q)
        );
      })
      .map((c) => ({
        id: `cost-${c.id}`,
        title: c.name,
        subtitle: `${c.cycle} · ${c.renew_info || c.status}`,
        badge: `${formatBRLFromCents(toMonthlyCostCents(c))}/mês`,
        action: () => {
          onNavigateStart?.("/infra");
          router.push("/infra");
          onClose();
        },
      }));

    return [
      { id: "screens", label: "Telas & Atalhos", items: [...screens, ...quickActions] },
      { id: "products", label: "Produtos", items: matchedProducts },
      { id: "costs", label: "Custos de Infra", items: matchedCosts },
    ].filter((g) => g.items.length > 0);
  }, [query, products, infraCosts, router, onClose, onOpenAi, onToggleTheme, onNavigateStart]);

  const flatItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  useEffect(() => {
    if (selectedIndex >= flatItems.length) {
      setSelectedIndex(0);
    }
  }, [flatItems.length, selectedIndex]);

  if (!open) return null;

  const handleKeyDown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (flatItems.length > 0) {
        setSelectedIndex((prev) => (prev + 1) % flatItems.length);
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (flatItems.length > 0) {
        setSelectedIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length);
      }
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const target = flatItems[selectedIndex];
      if (target) target.action();
    }
  };

  let runningIndex = -1;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Busca Global do Gumô Núcleo"
      onClick={onClose}
    >
      <div
        className="cmdk-dialog"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="cmdk-input-bar">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ color: "var(--text-tertiary)", flexShrink: 0 }}
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            className="cmdk-input"
            placeholder="Buscar produtos, custos de infra ou telas..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Filtrar busca global"
          />
          <span className="kbd-badge">ESC</span>
        </div>

        <div className="cmdk-list">
          {groups.length === 0 ? (
            <div className="cmdk-empty">
              Nenhum resultado encontrado para <strong>“{query}”</strong>.
            </div>
          ) : (
            groups.map((group) => (
              <div key={group.id}>
                <div className="cmdk-group-title">{group.label}</div>
                {group.items.map((item) => {
                  runningIndex += 1;
                  const idx = runningIndex;
                  const isSelected = idx === selectedIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`cmdk-item ${isSelected ? "is-selected" : ""}`}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={item.action}
                    >
                      <span style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 13.5 }}>{item.title}</div>
                        <div className="cmdk-item-sub">{item.subtitle}</div>
                      </span>
                      <span className="pill mono" style={{ flexShrink: 0 }}>
                        {item.badge}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
