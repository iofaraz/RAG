export default function ErrorState({ onRetry, message }) {
  return (
    <div role="alert" className="nc-error">
      <svg viewBox="0 0 160 120" width="96" aria-hidden="true">
        <rect x="16" y="40" width="128" height="70" rx="8" fill="#ff4a2b" stroke="#1a0805" strokeWidth="4" />
        <path d="M10 44L26 16H134L150 44Z" fill="#f6ead6" stroke="#1a0805" strokeWidth="4" strokeLinejoin="round" />
        <rect x="46" y="58" width="68" height="34" rx="6" fill="#f6ead6" stroke="#1a0805" strokeWidth="3" />
        <path d="M58 75H102" stroke="#1a0805" strokeWidth="4" strokeLinecap="round" />
      </svg>
      <div>
        <h3>We couldn&apos;t complete that question.</h3>
        <p>{message || "The nutrition service is temporarily unavailable. Please try again."}</p>
        <button type="button" className="nc-btn ghost" onClick={onRetry}>
          Try again
        </button>
      </div>
    </div>
  );
}
