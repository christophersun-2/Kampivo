export default function Loading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading listing</span>
      <div className="skeleton skeleton-bar" style={{ width: 180, height: 11, marginBottom: 18 }} />
      <div className="skeleton-detail">
        <div className="skeleton" style={{ height: 340 }} />
        <div className="stack">
          <div className="skeleton skeleton-bar" style={{ width: "70%", height: 22 }} />
          <div className="skeleton skeleton-bar" style={{ width: "45%", height: 13 }} />
          <div className="skeleton skeleton-bar" style={{ width: "38%", height: 26, marginTop: 8 }} />
          <div className="skeleton" style={{ height: 68, marginTop: 8 }} />
          <div className="skeleton" style={{ height: 120 }} />
        </div>
      </div>
    </div>
  );
}
