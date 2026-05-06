import type { ButtonHTMLAttributes, ReactNode } from "react";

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

type LoadingButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  loading?: boolean;
  loadingLabel?: string;
  children: ReactNode;
};

export function LoadingButton({
  loading = false,
  loadingLabel,
  children,
  disabled,
  className,
  ...props
}: LoadingButtonProps) {
  return (
    <button
      {...props}
      className={`${className ?? ""} ${loading ? "isLoading" : ""}`.trim()}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading && <Spinner />}
      {loading ? <span>{loadingLabel ?? children}</span> : children}
    </button>
  );
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}
