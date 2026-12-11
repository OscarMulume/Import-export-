import type { ReactNode } from "react";

export const adminInput =
  "w-full rounded-xl border border-line bg-surface-solid px-3 py-2.5 text-sm outline-none transition-colors focus:border-accent";

export function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Toggle({
  id,
  label,
  checked,
  onChange,
  hint,
  disabled,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        disabled={disabled}
        className="mt-1 h-5 w-5 accent-[var(--accent)]"
      />
      <label htmlFor={id} className="text-sm">
        <span className="font-medium">{label}</span>
        {hint ? <span className="block text-xs text-muted">{hint}</span> : null}
      </label>
    </div>
  );
}

export function Feedback({ message, tone }: { message: string | null; tone: "ok" | "error" }) {
  if (!message) return null;
  return (
    <p className={`text-sm ${tone === "ok" ? "text-success" : "text-danger"}`} role={tone === "ok" ? "status" : "alert"}>
      {message}
    </p>
  );
}

export function errorMessage(cause: unknown): string {
  return cause instanceof Error && cause.message ? cause.message : "Une erreur est survenue. Réessayez.";
}
