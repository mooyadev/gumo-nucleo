export function Symbol04A({ size = 32, className = "", monochrome = false }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Peça superior esquerda com raio arquitetônico */}
      <path
        d="M3 10.5C3 6.35786 6.35786 3 10.5 3H16V16H3V10.5Z"
        fill="currentColor"
      />
      {/* Peça superior direita */}
      <rect x="20" y="3" width="13" height="13" rx="3" fill="currentColor" />
      {/* Peça inferior esquerda */}
      <rect x="3" y="20" width="13" height="13" rx="3" fill="currentColor" />
      {/* Peça inferior direita — núcleo Violeta Royal #7C3AED */}
      <path
        d="M20 20H33V25.5C33 29.6421 29.6421 33 25.5 33H20V20Z"
        fill={monochrome ? "currentColor" : "#7C3AED"}
      />
    </svg>
  );
}

export function BrandLogoNucleo({
  size = 30,
  showBadge = false,
  compact = false,
  className = "",
}) {
  return (
    <span className={`brand-logo-nucleo ${className}`.trim()}>
      <span className="brand-logo-tile" aria-hidden="true">
        <Symbol04A size={Math.round(size * 0.68)} />
      </span>
      {!compact && (
        <span className="brand-wordmark-wrap">
          <span className="brand-wordmark">
            Gumô <span className="brand-wordmark-accent">Núcleo</span>
          </span>
          {showBadge && <span className="brand-hq-badge">HQ</span>}
        </span>
      )}
    </span>
  );
}

export function BrandIconGumoIA({
  size = 24,
  showLabel = true,
  className = "",
}) {
  return (
    <span className={`brand-gumo-ia ${className}`.trim()}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="brand-gumo-ia-svg"
        aria-hidden="true"
      >
        {/* Arco modular superior/esquerdo/inferior formando o G em branco/tinta principal */}
        <path
          d="M27.6 10.4A12.5 12.5 0 1 0 22.8 29.5"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        {/* Peça modular em L (Violeta Royal #7C3AED) fechando o G */}
        <path
          d="M20 18.2H29.5V25.2C29.5 27.6 27.6 29.5 25.2 29.5H23.8"
          stroke="#7C3AED"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Estrela única de 4 pontas no centro com respiro negativo */}
        <path
          d="M17.5 11.8L18.85 16.15L23.2 17.5L18.85 18.85L17.5 23.2L16.15 18.85L11.8 17.5L16.15 16.15L17.5 11.8Z"
          fill="#06B6D4"
        />
      </svg>
      {showLabel && <span className="brand-gumo-ia-label">Gumô IA</span>}
    </span>
  );
}
