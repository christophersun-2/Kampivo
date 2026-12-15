import { desc, eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { campuses, deletionRequests, users } from "@/src/db/schema";
import { EmptyState } from "@/components/ui";
import { UsersIcon } from "@/components/icons";
import { DeletionDecision } from "@/components/admin/DeletionDecision";
import type { SearchParams } from "@/app/admin/_lib/query";
import { getParam } from "@/app/admin/_lib/query";
import { verificationIsCurrent } from "@/src/lib/verification";

export async function DeletionsSection({ sp }: { sp: SearchParams }) {
  const statusRaw = getParam(sp, "status").toUpperCase();
  const status =
    statusRaw === "APPROVED" || statusRaw === "REJECTED" ? statusRaw : "PENDING";

  const rows = await db
    .select({
      id: deletionRequests.id,
      userId: deletionRequests.userId,
      reason: deletionRequests.reason,
      status: deletionRequests.status,
      requestedAt: deletionRequests.requestedAt,
      reviewedAt: deletionRequests.reviewedAt,
      reviewNote: deletionRequests.reviewNote,
      fullName: users.fullName,
      email: users.email,
      phone: users.phone,
      role: users.role,
      studentIdNumber: users.studentIdNumber,
      studentVerifiedAt: users.studentVerifiedAt,
      studentVerificationExpiresAt: users.studentVerificationExpiresAt,
      campusName: campuses.name,
    })
    .from(deletionRequests)
    .innerJoin(users, eq(users.id, deletionRequests.userId))
    .leftJoin(campuses, eq(campuses.id, users.campusId))
    .where(eq(deletionRequests.status, status as "PENDING" | "APPROVED" | "REJECTED"))
    .orderBy(desc(deletionRequests.requestedAt))
    .limit(50);

  return (
    <>
      <p className="admin-result">
        {status === "PENDING"
          ? `${rows.length} request(s) waiting. On approval the account is removed and the email, phone and Student ID stay blocked for 30 days.`
          : `${rows.length} ${status.toLowerCase()} request(s).`}
      </p>

      <div className="table-card">
        {rows.length === 0 ? (
          <EmptyState
            icon={<UsersIcon size={20} />}
            title={status === "PENDING" ? "No deletion requests waiting" : `No ${status.toLowerCase()} requests`}
            description="Students send requests from their account settings. They appear here for review."
          />
        ) : (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Reason</th>
                  <th>Requested</th>
                  <th>Decision</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td data-label="Student">
                      <div className="cell-main">
                        <b>{row.fullName}</b>
                        <small className="wrap-text">{row.email}</small>
                        <small className="wrap-text">
                          {row.campusName ?? "No campus"}
                          {row.phone ? ` · ${row.phone}` : ""}
                        </small>
                        <small className="wrap-text">
                          {row.role === "BOTH"
                            ? "Buyer and seller"
                            : row.role.toLowerCase()}
                          {row.studentIdNumber ? ` · ID ${row.studentIdNumber}` : ""}
                          {verificationIsCurrent(row.studentVerifiedAt, row.studentVerificationExpiresAt)
                            ? " · verified"
                            : row.studentVerifiedAt
                              ? " · check ended"
                              : ""}
                        </small>
                      </div>
                    </td>
                    <td data-label="Reason">
                      <small className="wrap-text">{row.reason || "No reason given"}</small>
                    </td>
                    <td data-label="Requested">
                      <small>{row.requestedAt.toLocaleDateString("en-NG")}</small>
                    </td>
                    <td data-label="Decision">
                      {status === "PENDING" ? (
                        <DeletionDecision id={row.id} name={row.fullName} email={row.email} />
                      ) : (
                        <small className="wrap-text">
                          {status}
                          {row.reviewedAt ? ` · ${row.reviewedAt.toLocaleDateString("en-NG")}` : ""}
                          {row.reviewNote ? ` · ${row.reviewNote}` : ""}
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
    </>
  );
}
