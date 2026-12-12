import Link from "next/link";
import type { ReactNode } from "react";
import { AlertIcon, ChevronRightIcon, InfoIcon } from "@/components/icons";

export function Crumb({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav className="crumb" aria-label="Breadcrumb">
      {items.map((item, index) => (
        <span key={`${item.label}-${index}`} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
          {index > 0 && <span aria-hidden="true">/</span>}
          {item.href ? <Link href={item.href}>{item.label}</Link> : <span>{item.label}</span>}
        </span>
      ))}
    </nav>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function Panel({
  title,
  description,
  action,
  children,
  id,
  className = "",
  flush = false,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  id?: string;
  className?: string;
  flush?: boolean;
}) {
  return (
    <section id={id} className={`panel ${flush ? "flush" : ""} ${className}`.trim()}>
      {(title || action) && (
        <div className="panel-head">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {action && <div className="panel-action">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatCard({
  label,
  value,
  note,
  icon,
  small = false,
}: {
  label: string;
  value: ReactNode;
  note?: string;
  icon?: ReactNode;
  small?: boolean;
}) {
  return (
    <div className="stat">
      <div className="stat-top">
        <small>{label}</small>
        {icon}
      </div>
      <strong className={small ? "stat-value-sm" : undefined}>{value}</strong>
      {note && <div className="stat-note">{note}</div>}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}

export function Alert({
  tone = "info",
  children,
}: {
  tone?: "info" | "ok" | "error";
  children: ReactNode;
}) {
  return (
    <div className={`alert ${tone}`} role={tone === "error" ? "alert" : undefined}>
      {tone === "error" ? <AlertIcon /> : <InfoIcon />}
      <div>{children}</div>
    </div>
  );
}

export function InlineLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline" style={{ color: "var(--brand-strong)", fontWeight: 600 }}>
      {children}
      <ChevronRightIcon size={13} />
    </Link>
  );
}
