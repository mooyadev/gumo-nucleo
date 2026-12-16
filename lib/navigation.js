export const NAV_SECTIONS = [
  {
    id: "comando",
    title: "Comando",
    items: [
      {
        href: "/",
        label: "Cockpit",
        icon: "cockpit",
        description: "KPIs executivos, saúde dos produtos e lucro líquido real",
      },
      {
        href: "/licencas",
        label: "Licenças & API",
        icon: "key",
        wave: "Onda 2",
        description: "Chaves de licença, quotas de API e webhooks de produtos",
      },
      {
        href: "/clientes",
        label: "Clientes & MRR",
        icon: "users",
        wave: "Onda 3",
        description: "Carteira de assinantes, receita recorrente e churn",
      },
    ],
  },
  {
    id: "ativos-marca",
    title: "Ativos & Marca",
    items: [
      {
        href: "/ativos",
        label: "Brand Kit & R2",
        icon: "layers",
        wave: "Onda 4",
        description: "Repositório oficial de logos, fontes e mídias no Cloudflare R2",
      },
      {
        href: "/conteudo",
        label: "Conteúdo",
        icon: "file",
        wave: "Onda 4",
        description: "Calendário editorial, roteiros e publicações da Gumô Vibe Tech",
      },
    ],
  },
  {
    id: "inteligencia-fabrica",
    title: "Inteligência & Fábrica",
    items: [
      {
        href: "/cortex",
        label: "Córtex & Pilotos",
        icon: "cpu",
        wave: "Onda 5",
        description: "Agentes autônomos, pilotos internos e telemetria de prompts",
      },
      {
        href: "/infra",
        label: "Playbooks & Infra",
        icon: "server",
        description: "Catálogo de produtos, custos mensais/anuais, domínios e playbooks",
      },
    ],
  },
];

export const ALL_NAV_ITEMS = NAV_SECTIONS.flatMap((section) =>
  section.items.map((item) => ({
    ...item,
    sectionTitle: section.title,
  }))
);

export function getRouteMeta(pathname) {
  const exact = ALL_NAV_ITEMS.find((item) => item.href === pathname);
  if (exact) return exact;
  return ALL_NAV_ITEMS[0];
}
