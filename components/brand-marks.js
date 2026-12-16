export function Symbol04A({ size = 32, className = "", monochrome = false }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* 04A Modular Engine — arco superior esquerdo */}
      <path
        d="M3 18.2A15.2 15.2 0 0 1 18.2 3V10.2A8 8 0 0 0 10.2 18.2H3Z"
        fill="currentColor"
      />
      {/* 04A Modular Engine — braço modular superior direito */}
      <path
        d="M21.8 3H33.4A3.6 3.6 0 0 1 37 6.6V10.2H21.8V3Z"
        fill="currentColor"
      />
      {/* 04A Modular Engine — arco inferior esquerdo */}
      <path
        d="M18.2 37A15.2 15.2 0 0 1 3 21.8H10.2A8 8 0 0 0 18.2 29.8V37Z"
        fill="currentColor"
      />
      {/* 04A Modular Engine — peça em L reta de 90° no canto inferior direito (#7C3AED) */}
      <path
        d="M21.8 21.8H37V37H29.8V29H21.8V21.8Z"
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
        <Symbol04A size={Math.round(size * 0.72)} />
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
