export default function AppLoading() {
  return (
    <div aria-busy="true" aria-label="Carregando painel do Gumô Núcleo">
      <div className="page-header">
        <div style={{ display: "flex", flexDirection: "column", gap: 10, width: "100%", maxWidth: 420 }}>
          <div className="skeleton-block" style={{ height: 32, width: "68%" }} />
          <div className="skeleton-block" style={{ height: 16, width: "92%" }} />
        </div>
        <div className="skeleton-block" style={{ height: 38, width: 186 }} />
      </div>

      <div className="kpi-grid">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="kpi-card">
            <div className="skeleton-block" style={{ height: 14, width: "54%" }} />
            <div className="skeleton-block" style={{ height: 30, width: "72%" }} />
            <div className="skeleton-block" style={{ height: 13, width: "80%" }} />
          </div>
        ))}
      </div>

      <div className="section-header">
        <div className="skeleton-block" style={{ height: 22, width: 220 }} />
        <div className="skeleton-block" style={{ height: 36, width: 170 }} />
      </div>

      <div className="products-grid">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div key={idx} className="product-card">
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <div className="skeleton-block" style={{ height: 20, width: "58%" }} />
              <div className="skeleton-block" style={{ height: 22, width: 76, borderRadius: 999 }} />
            </div>
            <div className="skeleton-block" style={{ height: 56, width: "100%" }} />
            <div className="skeleton-block" style={{ height: 34, width: "100%" }} />
          </div>
        ))}
      </div>
    </div>
  );
}
