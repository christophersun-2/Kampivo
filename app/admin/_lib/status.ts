const STATUS_TEXT: Record<string, string> = {
  PENDING: "Waiting for review",
  ACTIVE: "Active",
  PAUSED: "Paused",
  SOLD: "Sold",
  REMOVED: "Removed",
    REJECTED: "Rejected",
  EXPIRED: "Expired",
  APPROVED: "Approved",
  SUSPENDED: "Suspended",
  OPEN: "Open",
  ACTIONED: "Actioned",
  DISMISSED: "Dismissed",
};

export function statusText(value: string): string {
  return STATUS_TEXT[value] ?? value;
}

export function statusClass(value: string): string {
  if (value === "ACTIVE" || value === "APPROVED" || value === "ACTIONED") return "badge good";
  if (value === "PENDING" || value === "PAUSED" || value === "OPEN" || value === "EXPIRED") return "badge warn";
  if (value === "REMOVED" || value === "REJECTED" || value === "SUSPENDED" || value === "DISMISSED") return "badge bad";
  return "badge neutral";
}
