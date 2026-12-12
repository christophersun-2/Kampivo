export function PageSkeleton({ cards = 0 }: { cards?: number }) {
  return (
    <div className="skeleton-page" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading page</span>
      <div className="skeleton skeleton-bar" style={{ width: 140, height: 12 }} />
      <div className="skeleton skeleton-block" style={{ height: 96 }} />
      {cards > 0 ? (
        <div className="skeleton-grid">
          {Array.from({ length: cards }).map((_, index) => (
            <div key={index} className="skeleton" style={{ height: 220 }} />
          ))}
        </div>
      ) : (
        <div className="skeleton skeleton-block" style={{ height: 260 }} />
      )}
    </div>
  );
}
