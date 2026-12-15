import { alias } from "drizzle-orm/pg-core";
import { and, count, desc, eq, ilike, or, type SQL } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { escapeLike } from "@/src/lib/format";
import { campuses, studentVerifications, users } from "@/src/db/schema";
import { AdminPager } from "@/components/admin/AdminPager";
import { AdminToolbar } from "@/components/admin/AdminToolbar";
import { ReviewDecision } from "@/components/admin/ReviewDecision";
import { EmptyState } from "@/components/ui";
import { FileIcon, ShieldIcon } from "@/components/icons";
import {
  PAGE_SIZE,
  clampPage,
  getPage,
  getParam,
  rangeText,
  type SearchParams,
} from "@/app/admin/_lib/query";
import { statusClass, statusText } from "@/app/admin/_lib/status";

const STATUSES = ["pending", "approved", "rejected", "all"] as const;

export async function VerificationsSection({ sp }: { sp: SearchParams }) {
  const q = getParam(sp, "q");
  const requested = getParam(sp, "status").toLowerCase();
  const status = (STATUSES as readonly string[]).includes(requested) ? requested : "pending";
  const page = getPage(sp);

  const reviewer = alias(users, "reviewer");
  const campusRaw = getParam(sp, "campus");
  const campusRows = await db.select({ id: campuses.id, name: campuses.name }).from(campuses).orderBy(campuses.name);
  const campus = campusRows.some((c) => c.id === campusRaw) ? campusRaw : "";
  const conditions: SQL[] = [];
  if (campus) conditions.push(eq(studentVerifications.campusId, campus));
  if (status !== "all") {
    conditions.push(
      eq(studentVerifications.status, status.toUpperCase() as "PENDING" | "APPROVED" | "REJECTED"),
    );
  }
  if (q) {
    const like = `%${escapeLike(q)}%`;
    const search = or(
      ilike(users.fullName, like),
      ilike(users.email, like),
      ilike(studentVerifications.studentIdNumber, like),
      ilike(studentVerifications.institution, like),
    );
    if (search) conditions.push(search);
  }
  const where = conditions.length ? and(...conditions) : undefined;

  const [countRow] = await db
    .select({ value: count() })
    .from(studentVerifications)
    .innerJoin(users, eq(users.id, studentVerifications.userId))
    .where(where);
  const total = countRow?.value ?? 0;
  const current = clampPage(page, total);

  const rows = await db
    .select({
      id: studentVerifications.id,
      institution: studentVerifications.institution,
      studentIdNumber: studentVerifications.studentIdNumber,
      documentKey: studentVerifications.documentKey,
      documentMime: studentVerifications.documentMime,
      status: studentVerifications.status,
      submittedAt: studentVerifications.submittedAt,
      reviewedAt: studentVerifications.reviewedAt,
      reviewNote: studentVerifications.reviewNote,
      documentDeletedAt: studentVerifications.documentDeletedAt,
      userName: users.fullName,
      userEmail: users.email,
      userPhone: users.phone,
      studentVerificationExpiresAt: users.studentVerificationExpiresAt,
      campusName: campuses.name,
      reviewerName: reviewer.fullName,
    })
    .from(studentVerifications)
    .innerJoin(users, eq(users.id, studentVerifications.userId))
    .leftJoin(campuses, eq(campuses.id, studentVerifications.campusId))
    .leftJoin(reviewer, eq(reviewer.id, studentVerifications.reviewerId))
    .where(where)
    .orderBy(desc(studentVerifications.submittedAt))
    .limit(PAGE_SIZE)
    .offset((current - 1) * PAGE_SIZE);

  const filters = { status: status === "pending" ? "" : status, q, campus };

  return (
    <>
      <div className="admin-note">
        <ShieldIcon />
        <span>
          Match the name and ID number on the card to the account. Approve only real student IDs. Every
          decision is recorded in the audit log and sent to the student.
        </span>
      </div>

      <AdminToolbar
        tab="verifications"
        q={q}
        placeholder="Search name, email, or ID number"
        selects={[
          {
            name: "campus",
            label: "University",
            value: campus,
            options: [
              { value: "", label: "Any university" },
              ...campusRows.map((c) => ({ value: c.id, label: c.name })),
            ],
          },
          {
            name: "status",
            label: "Status",
            value: status,
            options: [
              { value: "pending", label: "Waiting for review" },
              { value: "approved", label: "Approved" },
              { value: "rejected", label: "Rejected" },
              { value: "all", label: "All Student IDs" },
            ],
          },
        ]}
      />

      <p className="admin-result">{rangeText(total, current)}</p>

      {rows.length === 0 && (
        <div className="table-card">
          <EmptyState
            icon={<ShieldIcon size={20} />}
            title={q ? "No Student IDs match this search" : "Nothing waiting for review"}
            description={
              q ? "Try another name, email, or ID number." : "New Student IDs appear here as soon as they are sent."
            }
          />
        </div>
      )}

      {status === "pending" && rows.length > 0 && (
        <div className="review-list">
          {rows.map((row) => (
            <article key={row.id} className="review-card">
              <header className="review-head">
                <div>
                  <h3>{row.userName}</h3>
                  <p>
                    {row.userEmail}
                    {row.userPhone ? ` · ${row.userPhone}` : ""}
                  </p>
                </div>
                <span className="badge warn">Waiting</span>
              </header>

              <dl className="review-facts">
                <div>
                  <dt>Institution</dt>
                  <dd>{row.institution}</dd>
                </div>
                <div>
                  <dt>Student ID number</dt>
                  <dd>{row.studentIdNumber}</dd>
                </div>
                <div>
                  <dt>Campus</dt>
                  <dd>{row.campusName ?? "—"}</dd>
                </div>
                <div>
                  <dt>Sent</dt>
                  <dd>{row.submittedAt.toLocaleString("en-NG")}</dd>
                </div>
              </dl>

              <div className="review-body">
                <div className="review-doc">
                  {row.documentMime.startsWith("image/") ? (
                    <a href={`/api/files/${row.documentKey}`} target="_blank" rel="noreferrer">
                      {/* The file is served by a route that checks the admin role. */}
                      <img
                        className="doc-preview"
                        src={`/api/files/${row.documentKey}`}
                        alt={`Student ID card sent by ${row.userName}`}
                        loading="lazy"
                      />
                    </a>
                  ) : (
                    <a
                      className="doc-file"
                      href={`/api/files/${row.documentKey}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <FileIcon />
                      <span>Open the PDF in a new tab</span>
                    </a>
                  )}
                  <a
                    className="doc-link"
                    href={`/api/files/${row.documentKey}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <FileIcon />
                    Open full size
                  </a>
                </div>
                <ReviewDecision id={row.id} />
              </div>
            </article>
          ))}
        </div>
      )}

      {status !== "pending" && rows.length > 0 && (
        <div className="table-card">
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Institution and ID</th>
                  <th>Decision</th>
                  <th>Reviewer</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td data-label="Student">
                      <div className="cell-main">
                        <b>{row.userName}</b>
                        <small>{row.userEmail}</small>
                      </div>
                    </td>
                    <td data-label="Institution and ID">
                      <div className="cell-main">
                        <span>{row.institution}</span>
                        <small>{row.studentIdNumber}</small>
                      </div>
                    </td>
                    <td data-label="Decision">
                      <span className={statusClass(row.status)}>{statusText(row.status)}</span>
                      <div>
                        <small>
                          {row.reviewedAt ? row.reviewedAt.toLocaleDateString("en-NG") : "—"}
                        </small>
                      </div>
                      {row.documentDeletedAt && (
                        <div>
                          <small>ID file deleted after the decision</small>
                        </div>
                      )}
                      {row.status === "APPROVED" && row.studentVerificationExpiresAt && (
                        <div>
                          <small>
                            {row.studentVerificationExpiresAt.getTime() > Date.now()
                              ? `Yearly check until ${row.studentVerificationExpiresAt.toLocaleDateString("en-NG")}`
                              : "Yearly check ended"}
                          </small>
                        </div>
                      )}
                    </td>
                    <td data-label="Reviewer">
                      <small>{row.reviewerName ?? "—"}</small>
                    </td>
                    <td data-label="Note">
                      <small className="wrap-text">{row.reviewNote || "—"}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <AdminPager tab="verifications" filters={filters} page={current} total={total} label="Student IDs" />
    </>
  );
}
