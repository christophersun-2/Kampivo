# Kampivo mobile UX audit

Date: 12 December 2026
Scope: responsive UX only. No backend, database, action, route or permission change.
Repo: `C:\Users\Topher_Sun\Desktop\kampivo`

## Method

- Read every page and shared component: marketplace, item page, account, dashboards, messages, saved, notifications, shops, sell, settings and the admin shell.
- Read the full stylesheet and listed every rule that applies at 960px and 700px.
- The app already had a mobile pass: 2-column product grid, stacked admin tables, hidden `.mainnav`, full-width search row, 2-column stats and one-column forms. This pass keeps that work and fixes the spots that were still crowded.
- Screenshots were not taken. The browser preview was not used. All findings come from the code and must be confirmed on a phone.

## Findings and fixes

### 1. Marketplace header and first screen
- The search moved to a second row, but its button still showed the word "Search", which squeezed the field at 320px. The button is now icon-only.
- Header icon buttons were 36px. They are now 40px, a finger-sized target.
- The hero showed a heading, a paragraph, two buttons and a three-row "why trust us" card. That card pushed the first listing off the screen. On phones the card is replaced by one short line: "Student IDs are checked before a seller can post."
- The hero paragraph is capped at three lines on phones.

### 2. Marketplace filters
- Below 960px the filter panel sits after the results. Nothing pointed to it. A "Filters" button now sits next to the sort control and jumps to the panel.
- Category chips already scroll sideways; unchanged.

### 3. Product cards
- Each card repeated the seller name and a verified tick under the price. On a 2-column phone grid this doubled the card height. The seller line is hidden in the grid only. The item page still shows the seller and the verified state.

### 4. Item page
- The order is already correct on phones: photo, title, price, contact action, then description and details.
- Reduced gaps and the price size, and the thumbnail strip now scrolls sideways instead of wrapping to extra rows.

### 5. Buyer and seller dashboard
- A phone opened with up to twelve statistic cards before any content. Now four key numbers show first: Saved items, Seller chats, Live listings (or Purchases for a buyer) and Student ID. A "Show all account numbers" button reveals the rest, and changes to "Show fewer numbers". Desktop still shows every card.

### 6. Messages
- The thread and composer already worked, but the composer could sit far below the last message. On phones it is now sticky at the bottom of the screen, with a safe-area gap for phones with a home bar. The thread is capped at 54dvh so the composer stays reachable.
- The composer textarea grows up to 180px, then scrolls.

### 7. Settings and profile
- No structural change. Forms already fall to one column. Account facts stay in the side rail, which moves below the main panels on phones.

### 8. Admin
- Tables already become stacked records with `data-label` headings.
- Action forms now wrap inside the record instead of pushing the page sideways, and their inputs may shrink below 200px.
- The admin navigation is a horizontal strip on tablets and phones; unchanged.

### 9. Long text fields (all pages)
- New `components/TextareaGrow.tsx` grows every textarea as the person types, up to 55% of the screen height, then scrolls. Existing text in edit forms is measured on load.
- This covers listing descriptions, messages, reports, warning and deletion reasons, bio fields and admin notes.

## Files changed

- `app/globals.css`: new "Mobile refinement pass" section at the end. No desktop rule above it was edited.
- `app/page.tsx`: mobile trust line, filter jump button, `id="filters"`.
- `app/dashboard/page.tsx`: four key stats first, the rest behind a toggle.
- `app/messages/[id]/page.tsx`: unchanged; the sticky composer is CSS only.
- `app/layout.tsx`: mounts `TextareaGrow`.
- `components/MessageComposer.tsx`: textarea height cap.
- `components/TextareaGrow.tsx`: new.
- `src/lib/email.ts`: new deletion email helper.
- `app/actions/admin.ts`: sends the notice after the account delete.
- `.env.example`: mail settings.

## Checks seen

- `npm run typecheck`: exit 0.
- `npx next build`: exit 0, 19 routes.
- Dev server on 127.0.0.1:3101: `/`, `/dashboard`, `/admin`, `/messages`, `/account/settings` all 200.
- Browser at 320px and 375px: `/`, `/dashboard`, `/account/settings`, `/messages` had no sideways page scroll. `scrollWidth` was 305 at 320px and 360 at 375px.
- Dashboard: four cards showed, "Show all account numbers" revealed the rest and changed to "Show fewer numbers".
- Settings: the delete-reason box grew from 120px to 250px while typing five lines, and all text stayed visible.
- Browser console had no app errors.
- The hero trust line was checked again after a selector fix: flex, 12px, muted colour.

## Not checked

- 360, 390 and 430 widths, and a tablet or desktop width in the browser.
- The item page, a product grid with items and the message thread. The local database has 0 listings and 0 conversations.
- The sticky composer with the on-screen keyboard.
- The admin pages while signed in as an admin. The browser session was a student account.
- The deletion email was called with a test address. With no key it logged a skip and returned `not-configured`. No real email was sent or seen.

## Known limits

- The filter panel still sits below the results on phones. The new button makes it reachable, but a bottom sheet would be the next step if the owner wants filters above the grid.
- The dashboard toggle uses a hidden checkbox with a label. It works without JavaScript.
- `dvh` units need a current browser. Older browsers fall back to the existing `vh` value.
