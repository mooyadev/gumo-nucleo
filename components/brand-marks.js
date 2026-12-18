export function Symbol04A({
  size = 32,
  className = "",
  monochrome = false,
  accent = "#7C3AED",
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* 04A Modular Engine — arco superior esquerdo */}
      <path
        d="M 0 45.50 A 45.50 45.50 0 0 1 45.50 0 L 45.50 18.50 A 27.00 27.00 0 0 0 18.50 45.50 Z"
        fill="currentColor"
      />
      {/* 04A Modular Engine — arco superior direito invertido */}
      <path
        d="M 100 0 A 45.50 45.50 0 0 1 54.50 45.50 L 54.50 27.00 A 27.00 27.00 0 0 0 81.50 0 Z"
        fill="currentColor"
      />
      {/* 04A Modular Engine — arco inferior esquerdo */}
      <path
        d="M 0 54.50 A 45.50 45.50 0 0 1 45.50 100 L 27.00 100 A 27.00 27.00 0 0 0 0 73.00 Z"
        fill="currentColor"
      />
      {/* 04A Modular Engine — peça em L reta de 90° inferior direita (#7C3AED) */}
      <path
        d="M 81.50 54.50 L 100 54.50 L 100 100 L 54.50 100 L 54.50 81.50 L 81.50 81.50 Z"
        fill={monochrome ? "currentColor" : accent}
      />
    </svg>
  );
}

/**
 * Wordmark oficial "Gumô Núcleo" (paridade com Gumô Flow / Gumô Bid):
 * "Gumô" em 700 com o acento circunflexo do "ô" em Violeta Royal #7C3AED
 * + "Núcleo" em peso leve na cor neutra. Sem selo "HQ".
 */
export function BrandWordmarkNucleo({ className = "" }) {
  return (
    <span className={`brand-wordmark ${className}`.trim()}>
      <span className="sr-only">Gumô Núcleo</span>
      <span className="brand-wordmark-gumo" aria-hidden="true">
        Gum
        <span className="brand-wordmark-o">
          o
          <svg
            className="brand-wordmark-circ"
            viewBox="0 0 12 7"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <path
              d="M1.6 5.9 6 1.6l4.4 4.3"
              stroke="#7C3AED"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      </span>
      <span className="brand-wordmark-nucleo" aria-hidden="true">
        Núcleo
      </span>
    </span>
  );
}

export function BrandLogoNucleo({ size = 30, compact = false, className = "" }) {
  return (
    <span className={`brand-logo-nucleo ${className}`.trim()}>
      <span className="brand-logo-symbol" aria-hidden="true">
        <Symbol04A size={Math.round(size * 0.84)} />
      </span>
      {!compact && <BrandWordmarkNucleo />}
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
