import Link from "next/link";
import { and, asc, count, desc, eq, ilike, inArray, or, type SQL } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { escapeLike } from "@/src/lib/format";
import { conversations, listings, messages, reports, users } from "@/src/db/schema";
import { alias } from "drizzle-orm/pg-core";
import { AdminPager } from "@/components/admin/AdminPager";
import { AdminToolbar } from "@/components/admin/AdminToolbar";
import { ReportResolve } from "@/components/admin/ReportResolve";
import { EmptyState } from "@/components/ui";
import { FlagIcon } from "@/components/icons";
import {
  PAGE_SIZE,
  clampPage,
  getPage,
  getParam,
  rangeText,
  type SearchParams,
} from "@/app/admin/_lib/query";

const TARGETS = ["LISTING", "USER", "CONVERSATION"] as const;
const STATUSES = ["OPEN", "ACTIONED", "DISMISSED"] as const;
const REASONS = [
  "Scam or fraud",
  "Stolen or fake item",
  "Wrong price or misleading details",
  "Prohibited item",
  "Harassment or abuse",
  "Other",
] as const;

function statusBadge(status: string) {
  if (status === "OPEN") return "badge warn";
  if (status === "ACTIONED") return "badge good";
  return "badge bad";
}

export async function ReportsSection({ sp }: { sp: SearchParams }) {
  const reportedUsers = alias(users, "reported_users");
  const reporterUsers = alias(users, "reporter_users");
  const q = getParam(sp, "q");
  const statusRaw = getParam(sp, "status").toUpperCase();
  const status = (STATUSES as readonly string[]).includes(statusRaw) ? statusRaw : "OPEN";
  const targetRaw = getParam(sp, "target").toUpperCase();
  const target = (TARGETS as readonly string[]).includes(targetRaw) ? targetRaw : "";
  const reasonRaw = getParam(sp, "reason");
  const reason = (REASONS as readonly string[]).includes(reasonRaw) ? reasonRaw : "";
  const page = getPage(sp);

  const conditions: SQL[] = [];
  if (status) conditions.push(eq(reports.status, status as (typeof STATUSES)[number]));
  if (target) conditions.push(eq(reports.targetType, target as (typeof TARGETS)[number]));
  if (reason) conditions.push(eq(reports.reason, reason));
  if (q) {
    const like = `%${escapeLike(q)}%`;
    const search = or(
      ilike(reports.reason, like),
      ilike(reports.details, like),
      ilike(reportedUsers.fullName, like),
      ilike(listings.title, like),
    );
    if (search) conditions.push(search);
  }
  const where = conditions.length ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ value: count() })
    .from(reports)
    .innerJoin(reportedUsers, eq(reportedUsers.id, reports.reportedUserId))
    .leftJoin(listings, eq(listings.id, reports.listingId))
    .where(where);
  const total = countRow?.value ?? 0;
  const current = clampPage(page, total);

  const displayRows = await db
    .select({
      id: reports.id,
      targetType: reports.targetType,
      listingId: reports.listingId,
      conversationId: reports.conversationId,
      reportedUserId: reports.reportedUserId,
      reason: reports.reason,
      details: reports.details,
      status: reports.status,
      resolutionNote: reports.resolutionNote,
      createdAt: reports.createdAt,
      resolvedAt: reports.resolvedAt,
      reporterName: reporterUsers.fullName,
      reporterEmail: reporterUsers.email,
      listingTitle: listings.title,
      listingStatus: listings.status,
      reportedName: reportedUsers.fullName,
      reportedEmail: reportedUsers.email,
    })
    .from(reports)
    .innerJoin(reportedUsers, eq(reportedUsers.id, reports.reportedUserId))
    .innerJoin(reporterUsers, eq(reporterUsers.id, reports.reporterId))
    .leftJoin(listings, eq(listings.id, reports.listingId))
    .where(where)
    .orderBy(desc(reports.createdAt))
    .limit(PAGE_SIZE)
    .offset((current - 1) * PAGE_SIZE);

  const conversationIds = [...new Set(displayRows.map((r) => r.conversationId).filter((v): v is string => !!v))];
  const threadByConversation = new Map<string, { senderName: string; body: string; createdAt: Date }[]>();
  if (conversationIds.length) {
    const msgs = await db.select({ conversationId: messages.conversationId, body: messages.body, createdAt: messages.createdAt, senderName: users.fullName }).from(messages).innerJoin(users, eq(users.id, messages.senderId)).where(inArray(messages.conversationId, conversationIds)).orderBy(asc(messages.createdAt));
    for (const m of msgs) { const arr = threadByConversation.get(m.conversationId) ?? []; arr.push(m); threadByConversation.set(m.conversationId, arr); }
  }
  const filters = { q, status, target, reason };

  return (
    <>
      <AdminToolbar
        tab="reports"
        q={q}
        placeholder="Search reason, details, seller, or listing"
        selects={[
          {
            name: "status",
            label: "Status",
            value: status,
            options: [
              { value: "OPEN", label: "Open" },
              { value: "ACTIONED", label: "Actioned" },
              { value: "DISMISSED", label: "Dismissed" },
              { value: "", label: "Any status" },
            ],
          },
          {
            name: "target",
            label: "Target",
            value: target,
            options: [
              { value: "", label: "Any target" },
              { value: "LISTING", label: "Listing" },
              { value: "USER", label: "Seller" },
              { value: "CONVERSATION", label: "Conversation" },
            ],
          },
          {
            name: "reason",
            label: "Reason",
            value: reason,
            options: [
              { value: "", label: "Any reason" },
              ...REASONS.map((item) => ({ value: item, label: item })),
            ],
          },
        ]}
      />

      <p className="admin-result">{rangeText(total, current)}</p>

      <div className="table-card">
        {displayRows.length === 0 ? (
          <EmptyState
            icon={<FlagIcon size={20} />}
            title={q || target || reason ? "No reports match these filters" : "No reports in this queue"}
            description="Students report a listing, a seller, or a conversation."
          />
        ) : (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Report</th>
                  <th>Reported</th>
                  <th>Status</th>
                  <th className="actions">Decision</th>
                </tr>
              </thead>
              <tbody>
                {displayRows.map((row) => (
                  <tr key={row.id}>
                    <td data-label="Report">
                      <div className="cell-main">
                        <b>{row.reason}</b>
                        <small className="wrap-text">
                          {row.targetType === "LISTING" ? "Listing" : row.targetType === "USER" ? "Seller" : "Conversation"} ·{" "}
                          {row.createdAt.toLocaleDateString("en-NG")}
                        </small>
                        {row.details && <small className="wrap-text">{row.details}</small>}
                        <small className="wrap-text">
                          Reporter: {row.reporterName ?? "Unknown"} ({row.reporterEmail ?? ""})
                        </small>
                      </div>
                    </td>
                    <td data-label="Reported">
                      <div className="cell-main">
                        {row.listingId && row.listingTitle ? (
                          <Link href={`/listing/${row.listingId}`}>
                            <b>{row.listingTitle}</b>
                          </Link>
                        ) : (
                          <b>{row.reportedName ?? "Seller"}</b>
                        )}
                        <small className="wrap-text">Seller: {row.reportedName ?? ""}</small>
                        <small className="wrap-text">{row.reportedEmail ?? ""}</small>
                        {row.conversationId && threadByConversation.get(row.conversationId) && (
                          <div style={{marginTop:6}}>
                            <small className="wrap-text"><b>Conversation transcript</b></small>
                            {threadByConversation.get(row.conversationId)!.slice(-20).map((m,i)=> (
                              <small key={i} className="wrap-text">{m.senderName}: {m.body}</small>
                            ))}
                          </div>
                        )}
                        {row.listingStatus && <small className="wrap-text">Listing status: {row.listingStatus}</small>}
                      </div>
                    </td>
                    <td data-label="Status">
                      <span className={statusBadge(row.status)}>{row.status}</span>
                      {row.resolutionNote && <small className="wrap-text">{row.resolutionNote}</small>}
                    </td>
                    <td data-label="Decision" className="actions">
                      {row.status === "OPEN" ? (
                        <ReportResolve id={row.id} />
                      ) : (
                        <small>
                          Handled {row.resolvedAt ? row.resolvedAt.toLocaleDateString("en-NG") : ""}
                        </small>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AdminPager tab="reports" filters={filters} page={current} total={total} label="Reports" />
    </>
  );
}
