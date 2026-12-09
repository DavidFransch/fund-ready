# Demo businesses and record-keeping health

The second Fetola demo shows a programme of four businesses, not just Thandeka's shop. Each one's history is generated through the ledger (`apps/web/src/books/seeds/`), so every report is real, and the same day always gives the same history. All four are in **Growth Programme 2027 (demo)**. The business names are invented and the programme has no funder branding.

**Reset demo** restores all four and returns to Owner mode with Thandeka's shop open.

## Viewing as Owner or Mentor

"Viewing as" sits at the bottom of the desktop sidebar, and in the menu on a phone.
- **Owner** (the default) is Thandeka recording her shop, exactly as before.
- **Mentor** opens on the **programme view** (`/programme`). It shows:
  - counts by status
  - one row per business, worst first, with status, rhythm, last full period, cash and up to two risk flags
- Clicking a business opens its panel. **Open books (read-only)** shows that business's Home, Stock, Petty cash, Reports and Books under a "Viewing … read-only" banner.

Read-only is enforced in the store, not only by hiding buttons. In Mentor mode `execute()` and `preview()` refuse every command. Recording screens show a read-only notice instead of their form. Switching back to Owner keeps the open business, so a demo can show any business as its owner would see it.

In Owner mode, a **Demo business** picker under "Viewing as" (labelled as a demo-only control) opens any of the four as its owner.

The display rules live in `programmeRow()` and `businessPanel()` (`apps/web/src/books/programme.ts`), with their thresholds in `FLAGS`. Each one is a first guess:
- **Customer concentration:** flagged when one customer has 30% or more of sales.
- **Months of cash left:** shown under 6 months.
- **Finished jobs not invoiced:** a job counts as finished when only its deposit was invoiced 14 or more days ago. The books don't record when a job is finished, so this is an estimate.
- **Overdue:** invoices more than 30 days old **as at the date the books are complete up to**, not today. A monthly business isn't flagged for payments it simply hasn't entered yet.

## The four businesses

| Business | Type | Catch-up rhythm | Trades | Tags | Status |
|---|---|---|---|---|---|
| Mama Tee Spaza (Thandeka) | Retail | Daily | Every day | None | Up to date |
| Sizwe Steel & Engineering | Manufacturing | Weekly | Mon–Fri | Job | Stopped |
| Ayana Naturals | Manufacturing | Daily | Mon–Sat | Channel | Slipping |
| Lindiwe's Fresh Produce | Agriculture | Monthly | Mon–Sat | Crop | Up to date |

**Mama Tee Spaza.** This history is unchanged and guarded by a fingerprint test, because the demo script's numbers depend on it: Cooldrink 4 → 12 → 10 → 8, R176, R60, R16, R44, carrier bags R85 and the R500 top-up. Every entry is recorded on the day it happened.

**Sizwe Steel & Engineering.**
- Custom stainless work, conveyor parts and machine maintenance for factories. That comes to about R150 000 a month from 3–6 jobs, each tagged "Job 0NN – description".
- Each job is billed in two invoices to a named factory:
  1. a 50–60% deposit, paid by EFT within a few days
  2. the balance on completion, paid about two weeks later
- Materials (steel, parts, laser cutting) go to **Materials for jobs** (5200, a cost of sales), tagged by job.
- Each week is entered on the following Monday.
- Story: the owner is busy on a big installation, so the last catch-up covered the week that ended five weeks ago. Two jobs, the conveyor line installation and a stainless hopper, are finished but have only their deposits invoiced.

**Ayana Naturals.**
- Makes and sells its own hair and skin products, and runs a salon. That comes to about R170 000 a month in many small sales.
- Sales are tagged by channel: Walk-in (cash or card), Online and WhatsApp (EFT), and Salon (treatments).
- Products are stock items. Each batch goes into stock at cost through a stock purchase from "Ingredients and containers". That purchase stands in for the ingredients and containers bought for the batch, so they aren't expensed as well. Real production costing comes later.
- Stock is counted monthly; the last count was about 20 days ago.
- Story: cash-heavy, so it should record daily, but the last full catch-up was 10 days ago and that day's cash count was **R1 240 short**.

**Lindiwe's Fresh Produce.**
- Vegetables, herbs and fruit, plus truck hire. It is seasonal: about R55 000 in the busy months, falling to about R35 000 last month as the quiet season starts.
- About 60% of sales go to one retailer (FreshWay Stores) on 30-day EFT terms. The rest is the Saturday market (cash), online veg boxes (paid up front) and truck hire.
- Sales are tagged by crop or "Transport". Seedlings, fertiliser, boxes and diesel are expenses tagged the same way. There is no stock, because the produce is perishable.
- The whole month is entered in one sitting on the 2nd of the next month, so this month always shows R0 so far. `lastCompletePeriod` gives last month instead.

## Record-keeping health

Mentors tell us most owners catch up weekly or monthly from bank statements, slips and voice notes. So health measures each business against its own rhythm (`apps/web/src/books/health.ts`). Every threshold lives in the `HEALTH` config and is a first guess to tune in the pilot.

| Rhythm | Counts | Up to date | Slipping | Stopped |
|---|---|---|---|---|
| Daily | Finished trading days with nothing recorded (closed days never count) | 0–2 | 3–8 | More than 8 |
| Weekly | Whole weeks missed. A week is only missed once Monday–Wednesday of the next week have passed | 0 | 1–2 | 3 or more |
| Monthly | Whole months missed. A month is only missed after the 7th of the next month | 0 | 1–2 | 3 or more |

- A business that holds stock is also **Slipping** if its last count is more than **35 days** old. That is 35, not 30, so a monthly count on the 28th never lapses. The opening stock counts as the first count. A business with no stock is never marked down for counts.
- **New** replaces the other statuses for the first 14 days of the books.
- "Caught up to" counts **trading entries only**: sales, expenses, invoices and payments. Checks such as cash or stock counts never make a business look up to date.
  - **Daily:** the books are complete up to the day before the first trading day with no sale, looking back up to 30 trading days. A day with no sales can be marked **No sales** (on Home, or on the New sale screen a nudge opens). That is a day marker, not a journal entry.
  - **Weekly or monthly:** a period counts as recorded once it has at least one trading entry.
- A cash or stock count that matches the books is still recorded, as a check with no journal entry. It updates the last count date and clears the related nudge ("Cash matches. Count recorded.").

Other figures:
- **Last recorded:** when the owner last entered anything, whatever date it was for.
- **Back-dated share this month:** of the entries recorded this month, the share entered after the day they happened.
- **Last complete period:** last month's sales and profit (last week's for a weekly business).
- **Months of cash left:** cash box plus bank, divided by the average monthly net outflow over the last 90 days. It is empty while more comes in than goes out.
- **Largest customer share:** the biggest named customer's share of all sales over the last 90 days.

## Nudges

Owners (never mentors) get small, kind nudges in a "For you" block on Home and on a Nudges list (`/nudges`). The rules live in `nudgesFor()` (`apps/web/src/books/nudges.ts`), with every threshold in `NUDGES`. Principles:
- One small action, one tap, opening the exact screen already filled in.
- At most 2 cards on Home, the first highlighted.
- Follow the business's rhythm: closed days and grace days never count.
- Warm, plain words, and celebrate as often as you flag.

In priority order:

| Nudge | When | Opens |
|---|---|---|
| Catch-up due | Weekly or monthly, last period past its grace day | New sale on the first missing day |
| Days missing | Daily, 2 or more finished trading days with nothing recorded | New sale on that day |
| Cash count | Daily, takes cash, has counted before, no count for 7 days | Count cash sheet (Petty cash) |
| Stock count | Holds stock, last count 28 days old or more (health slips at 35) | Count stock with the 3 best sellers |
| Overdue customer | An invoice more than 30 days old | WhatsApp with a polite reminder listing the invoices |
| Job ready to bill | Job tags with only a deposit invoiced and no materials for 14 days | New invoice for that customer and job |
| Celebration | Nothing above applies | No action |

Two more rules:
- A daily cash business that has **never** counted gets a one-off "Try your first cash count" in the Nudges list only (never on Home); once dismissed or done it doesn't come back.
- A daily celebration needs at least 60% of the week's trading days recorded.

"Not now" hides a nudge until tomorrow, stored per business in this browser. Reset demo clears it.

## Weekly summary

`summaryFor()` (`apps/web/src/books/summary.ts`) writes up to six plain lines about the last full week (the last full month for a monthly business):
1. profit
2. money in and out
3. the best seller, or the tag with the most profit where tags are used
4. what customers owe, and what is overdue
5. cash and bank
6. the top nudge as a tip

Special cases:
- A **Stopped** business gets a gentle catch-up message instead.
- A period that isn't fully recorded says so plainly, rather than showing part of the period as if it were the whole.

Owners see it on the Weekly (or Monthly) summary screen from Home, with Copy and Send on WhatsApp. "Sent every Monday at 7:00" is a preview: nothing is sent yet. Mentors see the same text as **Last summary** in the business panel.

## "What it's for" tags

Sales and expenses can carry a short tag: a job, a channel or a crop. It is copied onto every journal line, so `profitByTag` can show sales, direct costs and margin per tag. Direct costs are cost of sales (including materials for jobs) plus any tagged expense. Untagged running costs are shown separately as overheads, so the tags always add up to the income statement. The database has no tag column yet.

## Questions for Adrian

- **Deposits.** The steel workshop's deposits are invoiced as sales. Strictly, a deposit is money held for the customer (a liability) until the job is done. See the TODO in `packages/ledger/src/posting.ts`.
- **Cash short or over.** Cash count differences go to a new expense account, 6800 Cash short or over. Is that the treatment he wants?

## Not modelled yet

- **Products used in salon treatments.** These aren't tracked yet, so the Salon tag shows a 100% margin. This is a later item.
- VAT, production costing, unbilled work in progress, loans, assets and grants.
- Nudges, the weekly summary, consent settings, business-type screens, real sign-in and roles come in later prompts.
