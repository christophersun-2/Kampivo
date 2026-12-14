export default function Loading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading listings</span>
      <div className="skeleton" style={{ height: 190, borderRadius: 10, marginBottom: 18 }} />
      <div className="inline" style={{ gap: 8, marginBottom: 18 }}>
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="skeleton" style={{ width: 96, height: 32, borderRadius: 999 }} />
        ))}
      </div>
      <div className="skeleton skeleton-bar" style={{ width: 180, height: 18, marginBottom: 16 }} />
      <div className="grid">
        {Array.from({ length: 8 }).map((_, index) => (
          <div key={index} className="skeleton" style={{ height: 246 }} />
        ))}
      </div>
    </div>
  );
}
