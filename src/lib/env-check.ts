/**
 * Settings check for server start.
 *
 * It names a missing or weak setting before the site fails in front of a
 * student. Values are never printed, only the names.
 */

export type EnvProblem = {
  name: string;
  problem: string;
};

/** True when the site is running as a real, public site. */
function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export function envProblems(): EnvProblem[] {
  const problems: EnvProblem[] = [];
  const production = isProduction();

  if (!(process.env.DATABASE_URL || "").trim()) {
    problems.push({ name: "DATABASE_URL", problem: "is empty. The site cannot reach the database." });
  }

  const authSecret = (process.env.AUTH_SECRET || "").trim();
  if (!authSecret) {
    problems.push({ name: "AUTH_SECRET", problem: "is empty. Sign-in and deletion links are not safe without it." });
  } else if (production && authSecret.length < 32) {
    problems.push({ name: "AUTH_SECRET", problem: "is shorter than 32 characters. Use a long random value." });
  }

  const appUrl = (process.env.APP_URL || "").trim();
  if (!appUrl) {
    problems.push({ name: "APP_URL", problem: "is empty. Links in email point to the wrong place." });
  } else if (production && !appUrl.startsWith("https://")) {
    problems.push({ name: "APP_URL", problem: "does not start with https. Cookies and mail links need a secure address." });
  }

  if (production && !(process.env.HEALTHCHECK_TOKEN || "").trim()) {
    problems.push({ name: "HEALTHCHECK_TOKEN", problem: "is empty. The health detail page is closed, so monitoring cannot read it." });
  }

  const driver = (process.env.STORAGE_DRIVER || "local").trim().toLowerCase();
  if (driver === "s3") {
    for (const name of ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]) {
      if (!(process.env[name] || "").trim()) {
        problems.push({ name, problem: "is empty. Uploads will fail." });
      }
    }
    if (!(process.env.R2_ACCOUNT_ID || "").trim() && !(process.env.R2_ENDPOINT || "").trim()) {
      problems.push({ name: "R2_ACCOUNT_ID", problem: "is empty, and R2_ENDPOINT is not set. Uploads will fail." });
    }
  }

  const resend = (process.env.RESEND_API_KEY || "").trim();
  const mailFrom = (process.env.MAIL_FROM || "").trim();
  if (resend && !mailFrom) {
    problems.push({ name: "MAIL_FROM", problem: "is empty while RESEND_API_KEY is set. No mail is sent." });
  }
  if (!resend && !mailFrom && production) {
    // Not a failure: the app works, but on a real site the admins then get
    // no alert mail. Local work does not warn, so the log stays quiet.
    problems.push({ name: "RESEND_API_KEY", problem: "and MAIL_FROM are empty. Email, including admin alerts, is only logged." });
  }

  const moderationUrl = (process.env.IMAGE_MODERATION_URL || "").trim();
  if (moderationUrl && !moderationUrl.startsWith("https://")) {
    problems.push({ name: "IMAGE_MODERATION_URL", problem: "must start with https." });
  }

  return problems;
}

/** One line per problem, safe to print in a log. */
export function envProblemLines(): string[] {
  return envProblems().map((item) => `${item.name} ${item.problem}`);
}
