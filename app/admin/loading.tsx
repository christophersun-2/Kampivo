export default function Loading() {
  return (
    <div className="skeleton-page" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading the admin panel</span>
      <div className="admin-shell">
        <div className="admin-side">
          <div className="skeleton skeleton-bar" style={{ width: 90, height: 10 }} />
          <div className="skeleton skeleton-block" style={{ height: 168, marginTop: 12 }} />
        </div>
        <div className="admin-main">
          <div className="skeleton skeleton-block" style={{ height: 120 }} />
          <div className="skeleton-grid">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="skeleton" style={{ height: 92 }} />
            ))}
          </div>
          <div className="skeleton skeleton-block" style={{ height: 240 }} />
        </div>
      </div>
    </div>
  );
}
