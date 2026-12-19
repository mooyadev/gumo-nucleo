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
 * Traços vetoriais oficiais do wordmark "Gumô" (Plus Jakarta Sans Bold 700), idênticos
 * aos do Gumô Flow e do Gumô Bid: letras G, u, m, o com recorte para o acento
 * circunflexo geométrico. Por serem paths, o "ô" nunca desalinha enquanto a fonte
 * web ainda está carregando (antes o acento era um SVG sobre o texto).
 */
export const GUMO_WORDMARK_GLYPHS = Object.freeze({
  G: {
    d: "M425 -12Q345 -12 277.0 17.0Q209 46 158.0 98.0Q107 150 78.5 220.0Q50 290 50 373Q50 456 77.5 526.5Q105 597 155.5 648.5Q206 700 274.0 728.5Q342 757 422 757Q502 757 565.5 730.0Q629 703 673.0 658.5Q717 614 736 561L615 503Q594 561 544.0 597.0Q494 633 422 633Q352 633 298.5 600.0Q245 567 215.5 509.0Q186 451 186 373Q186 295 216.5 236.5Q247 178 301.0 145.0Q355 112 425 112Q482 112 530.0 134.5Q578 157 607.0 198.5Q636 240 636 297V354L698 300H422V415H772V340Q772 254 743.0 188.0Q714 122 664.5 77.5Q615 33 553.0 10.5Q491 -12 425 -12Z",
    transform: "translate(138.20,98.31) scale(0.076000,-0.076000)",
  },
  u: {
    d: "M255 -12Q192 -12 145.5 16.0Q99 44 74.5 94.0Q50 144 50 211V544H181V222Q181 188 194.5 162.5Q208 137 233.5 122.5Q259 108 291 108Q323 108 348.0 122.5Q373 137 387.0 163.0Q401 189 401 225V544H532V0H408V107L419 88Q400 38 356.5 13.0Q313 -12 255 -12Z",
    transform: "translate(198.61,98.31) scale(0.076000,-0.076000)",
  },
  m: {
    d: "M61 0V544H184V418L170 439Q185 498 230.0 527.0Q275 556 336 556Q403 556 454.0 521.0Q505 486 520 429L483 426Q508 491 558.0 523.5Q608 556 673 556Q731 556 776.5 530.0Q822 504 848.0 457.5Q874 411 874 350V0H743V319Q743 355 730.0 381.0Q717 407 694.0 421.5Q671 436 638 436Q607 436 583.0 421.5Q559 407 546.0 381.0Q533 355 533 319V0H402V319Q402 355 389.0 381.0Q376 407 352.5 421.5Q329 436 297 436Q266 436 242.0 421.5Q218 407 205.0 381.0Q192 355 192 319V0Z",
    transform: "translate(242.68,98.31) scale(0.076000,-0.076000)",
  },
  o: {
    d: "M327 -12Q247 -12 181.5 25.0Q116 62 77.5 126.0Q39 190 39 272Q39 354 77.5 418.0Q116 482 181.0 519.0Q246 556 327 556Q407 556 472.0 519.0Q537 482 575.5 418.5Q614 355 614 272Q614 190 575.0 126.0Q536 62 471.0 25.0Q406 -12 327 -12ZM327 108Q371 108 404.5 129.0Q438 150 457.5 187.5Q477 225 477 272Q477 320 457.5 356.5Q438 393 404.5 414.5Q371 436 327 436Q282 436 248.0 414.5Q214 393 194.5 356.5Q175 320 175 272Q175 225 194.5 187.5Q214 150 248.0 129.0Q282 108 327 108Z",
    transform: "translate(311.90,98.31) scale(0.076000,-0.076000)",
  },
  oNotchRect: { x: 333.37, y: 52.05, width: 6.69, height: 16.72 },
  chevronPoints: "320.98,50.35 336.71,39.33 352.45,50.35 352.45,56.34 336.71,47.31 320.98,56.34",
});

// viewBox do wordmark: "Gumô" vetorial + "Núcleo" (Plus Jakarta Sans 400, ~248 u a 76 px).
const WORDMARK_VIEWBOX = { x: 138, y: 30, width: 506, height: 76 };
const WORDMARK_NOTCH_MASK_ID = "gumo-nucleo-wordmark-notch";

/**
 * Wordmark oficial "Gumô Núcleo" em SVG (paridade vetorial com Gumô Flow / Gumô Bid):
 * "Gumô" bold 700 em paths com o acento circunflexo em Violeta Royal #7C3AED e
 * "Núcleo" em peso regular (400) na mesma cor neutra. Sem selo "HQ".
 */
export function BrandWordmarkNucleo({ height = 17, className = "", accent = "#7C3AED" }) {
  const { x, y, width, height: vbHeight } = WORDMARK_VIEWBOX;
  const pixelWidth = Math.round((height * width) / vbHeight);
  const notch = GUMO_WORDMARK_GLYPHS.oNotchRect;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`${x} ${y} ${width} ${vbHeight}`}
      width={pixelWidth}
      height={height}
      fill="none"
      className={`brand-wordmark ${className}`.trim()}
      role="img"
      aria-label="Gumô Núcleo"
    >
      <defs>
        <mask id={WORDMARK_NOTCH_MASK_ID} maskUnits="userSpaceOnUse" x={x} y={y} width={width} height={vbHeight}>
          <rect x={x} y={y} width={width} height={vbHeight} fill="white" />
          <rect x={notch.x} y={notch.y} width={notch.width} height={notch.height} fill="black" />
        </mask>
      </defs>
      <g className="brand-wordmark-gumo">
        <path d={GUMO_WORDMARK_GLYPHS.G.d} fill="currentColor" transform={GUMO_WORDMARK_GLYPHS.G.transform} />
        <path d={GUMO_WORDMARK_GLYPHS.u.d} fill="currentColor" transform={GUMO_WORDMARK_GLYPHS.u.transform} />
        <path d={GUMO_WORDMARK_GLYPHS.m.d} fill="currentColor" transform={GUMO_WORDMARK_GLYPHS.m.transform} />
        <g mask={`url(#${WORDMARK_NOTCH_MASK_ID})`}>
          <path d={GUMO_WORDMARK_GLYPHS.o.d} fill="currentColor" transform={GUMO_WORDMARK_GLYPHS.o.transform} />
        </g>
        {/* Acento circunflexo geométrico em Violeta Royal (#7C3AED) */}
        <polygon className="brand-wordmark-circ" points={GUMO_WORDMARK_GLYPHS.chevronPoints} fill={accent} />
      </g>
      <text
        className="brand-wordmark-nucleo"
        x="376"
        y="98.31"
        fill="currentColor"
        fontFamily="'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        fontSize="76"
        fontWeight="400"
        letterSpacing="-1.4"
      >
        Núcleo
      </text>
    </svg>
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
