import { ShieldIcon } from "@/components/icons";

/**
 * Short safety rules beside every listing. The same rules for buyers and
 * sellers, in simple words. The report button sits next to this card.
 */
export function SafetyTips() {
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>
        <ShieldIcon /> Stay safe on campus
      </h3>
      <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
        <li>Meet in a public place on campus, in daylight.</li>
        <li>Check the item before you pay. Never pay before you see it.</li>
        <li>Do not send money to a stranger or use a gift card.</li>
        <li>Keep the chat in Kampivo. Do not move to another app.</li>
        <li>If a deal feels wrong, stop and report it.</li>
      </ul>
      <p className="muted" style={{ fontSize: 12, marginBottom: 0 }}>
        Use “Report this listing” below. A moderator reads every report.
      </p>
    </div>
  );
}
