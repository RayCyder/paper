export function Metric({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value === undefined || value === null ? "-" : String(value)}</strong>
    </div>
  );
}

export function JsonPreview({ value }: { value: unknown }) {
  return <pre className="json">{JSON.stringify(value, null, 2)}</pre>;
}

export function SummaryCard({ title, value }: { title: string; value: unknown }) {
  return (
    <section className="summaryCard">
      <h3>{title}</h3>
      <JsonPreview value={(value as Record<string, unknown>)?.summary ?? value ?? {}} />
    </section>
  );
}
