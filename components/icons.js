// Ícones de interface do Gumô Núcleo: traço fino em currentColor, sem emojis Unicode
// (regra permanente no AGENTS.md). São decorativos: o texto ou o aria-label fica no
// elemento que os contém.

function Icon({ size = 14, children }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0, verticalAlign: "-0.125em" }}
    >
      {children}
    </svg>
  );
}

export function CheckIcon({ size }) {
  return (
    <Icon size={size}>
      <path d="M20 6 9 17l-5-5" />
    </Icon>
  );
}

export function CloseIcon({ size }) {
  return (
    <Icon size={size}>
      <path d="M18 6 6 18M6 6l12 12" />
    </Icon>
  );
}

export function ExternalLinkIcon({ size }) {
  return (
    <Icon size={size}>
      <path d="M7 17 17 7M8 7h9v9" />
    </Icon>
  );
}

export function RefreshIcon({ size }) {
  return (
    <Icon size={size}>
      <path d="M20 11a8 8 0 1 0-2.3 6.3" />
      <path d="M20 4v7h-7" />
    </Icon>
  );
}

export function ChevronIcon({ size, up = false }) {
  return (
    <Icon size={size}>
      <path d={up ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} />
    </Icon>
  );
}

/** Ícone por status da Saúde dos Pilotos (chaves de PILOT_HEALTH_STATUS). */
export function PilotStatusIcon({ status, size = 12 }) {
  if (status === "active") return <CheckIcon size={size} />;
  if (status === "risk") {
    return (
      <Icon size={size}>
        <path d="M12 3.5 22 20.5H2z" />
        <path d="M12 10v4.5M12 17.5v.01" />
      </Icon>
    );
  }
  return (
    <Icon size={size}>
      <circle cx="12" cy="12" r="9" />
      {status === "attention" ? (
        <path d="M12 7.5v5M12 16.5v.01" />
      ) : (
        <path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.3c-.7.4-1.1.9-1.1 1.7M12 16.5v.01" />
      )}
    </Icon>
  );
}
