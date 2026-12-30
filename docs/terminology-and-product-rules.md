# SteezeVotes terminology and product rules

This is the shared wording reference for the public site, Organizer Studio, and SteezeVotes Admin. The three surfaces may expose different actions, but must describe the same product rules.

## Canonical language

- SteezeVotes is the voting platform brand. Rooted Steeze Studios is the operating company.
- Public site is for voters and visitors.
- Organizer Studio is where an approved organizer manages their own contests, contestants, results, organization profile, and payout requests.
- SteezeVotes Admin Portal is the administrative surface operated by Rooted Steeze Studios.
- Contest is the platform object. It may be an award scheme, pageant, talent competition, or another voting event.
- Use contestant in visible user-facing copy. “Nominee” remains an internal database/type term only.
- Use votes recorded for vote totals. Use verified payment only when Paystack has confirmed the transaction; do not imply that a pending payment has been credited.
- Use platform commission or RSS commission for the configured share retained by the platform. Do not hard-code “10% fee / 90% payout” in explanatory copy because the commission rate is configurable.

## Contest lifecycle

- Draft: not submitted for review and not publicly listed.
- Pending review: submitted by an organizer and awaiting an admin decision.
- Active: approved/published in the database. Active does not by itself mean voting is open: the effective voting state must also check the scheduled start and end instants, organizer pause, admin freeze, audit lock, escrow release, and payout state.
- Scheduled: published and approved, but the start time has not arrived. Public, organizer, and admin interfaces should show voting as not open yet.
- Voting closed: the scheduled end instant has arrived or the contest is ended/settled. New free and paid votes must be blocked even if the stored status has not yet changed.
- Voting closes at the scheduled end instant (`now >= end_date`), not after it.
- Paused: voting is temporarily blocked. Do not describe voting as open.
- Ended: voting is closed. Existing records remain available for review.
- Settled: contest results/settlement have reached a finalized state. This does not, by itself, mean an organizer payout has been paid.
- Public listing (`show_public`) and public results visibility (`show_public_results`) are separate controls. A listed contest does not automatically have public results.
- New contestants may be added only before a contest goes live. A contestant with recorded votes cannot be deleted through the admin or organizer UI. Existing vote and payment records must be preserved.

## Voting and payment

- Free voting uses server-side SMS OTP verification and the configured one-free-vote-per-phone-number-per-contest rule.
- Paid voting uses Paystack checkout. A paid vote is credited only after server-side payment verification confirms the Paystack transaction.
- Checkout must calculate its displayed processor-fee cover and final total consistently in the voter UI, Paystack initialization, and Paystack verification. The current calculation is a 1.95% markup with a GHS 0.20 minimum; any change to that formula must be deployed to the UI, initialization, and verification together. Do not describe this application markup as Paystack automatically passing fees through.
- A redirect back from Paystack, a reference number, or a pending status is not proof of payment.
- Public and admin totals should describe recorded votes, not claim an independent audit unless that audit was actually performed.

## Payouts and commission

- Organizers register a Mobile Money destination. Do not display fabricated phone numbers or imply that an account or wallet has been independently verified unless a real status supports that claim.
- Organizers request payouts after voting closes, subject to eligibility checks and review. Requests are available only when the Admin-controlled `paystack_payouts_enabled` setting is on; enabling requests does not initiate a transfer.
- The configured dispute-review window is 48 hours after voting closes. Expiry makes a request eligible for review, not an automatic payout.
- Paystack is the configured payout provider. Do not describe direct MoMo bulk transfer as an available alternative unless that integration is implemented and enabled.
- A payout is paid only after the verified Paystack transfer webhook confirms success. Initiating a transfer is not the same as completing it.
- Payout states such as pending, processing, held, and paid must retain their distinct meanings.
- Commission rates are configurable. Historical commission and organizer-share totals should use the amounts recorded on the transactions or payout request, not the current setting retroactively.
- The platform-wide active/pending-review contest cap is configurable. Admin changes must update the displayed limit and the database enforcement for organizer accounts.
- Do not promise automatic release or a fixed payout timeline unless the backend actually enforces that timing.

## Verification claims

- An organizer is described as approved only when the organizer record has an approved status.
- A contest is publicly available only when its status and public visibility controls allow it.
- “Verified” must refer to a specific completed check (for example, an approved organizer record or a Paystack-confirmed transaction), not be used as a blanket marketing label for every record or result.
- Public organizer profiles must not invent organizer emails, phone numbers, MoMo numbers, approval status, or verification claims when a matching record is unavailable.

## Review checklist for future UI changes

1. Does the public site explain the same voting and payment rules as the portals?
2. Does Organizer Studio describe payout eligibility and timing without promising automatic transfer?
3. Does Admin use the same contest lifecycle and payout statuses?
4. Are commission amounts sourced from recorded transaction/payout values where historical amounts are shown?
5. Are verification badges tied to real records and checks?
6. Is contestant used in visible copy while internal database names remain unchanged?
