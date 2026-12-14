export default function Loading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading messages</span>
      <div className="skeleton skeleton-bar" style={{ width: 150, height: 11, marginBottom: 16 }} />
      <div className="skeleton skeleton-bar" style={{ width: 190, height: 24, marginBottom: 18 }} />
      <div className="stack" style={{ gap: 1 }}>
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="skeleton" style={{ height: 66 }} />
        ))}
      </div>
    </div>
  );
}
