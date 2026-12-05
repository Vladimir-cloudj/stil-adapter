export function Spinner({ label }: { label?: string }) {
  return (
    <div className="spinner-wrap" aria-live="polite">
      <div className="spinner" role="status" aria-label={label ?? 'Загрузка'} />
      {label && <p className="spinner__label">{label}</p>}
    </div>
  );
}
