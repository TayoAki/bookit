# Relay Access verification

## Local installation

The service is bound to 127.0.0.1 on port 3177. The database and worker health checks passed. PostgreSQL showed the application connected as relay_desktop. The migration ran twice on a restored copy before installation. The original workspace data, configuration and preferences matched after the local upgrade. The pre-upgrade backup is stored separately under ~/Library/Application Support/Relay/backups-pg.

## Previous onboarding checks in the built-in browser

All account interactions ran on isolated loopback fixtures. No real emails were sent. Only temporary stores on the test server were published.

| Workflow | Observed result |
| --- | --- |
| Signup and owner verification | The disposable inbox link opened password creation. The new owner landed directly in Setup on a Growth trial. |
| Profile, checkout and inventory | Progress advanced after saving the business, operating days, pickup settings and three lighting kits at $45 per day. |
| Payments | Offline selection, undo and reselection updated progress. A local Connect fixture returned charges and payouts enabled. Two workspaces showed separate connected and disconnected states. |
| Draft and preview | Custom heading appeared in owner preview. The public store displayed Store offline. |
| Rental test | The one-day rehearsal returned $45 and confirmed no inventory was reserved. |
| Launch review | Empty setup listed six missing items. Completed setup passed while remaining private at six of seven steps. A confirmed settings save invalidated the rehearsal. Repeating the test restored readiness. |
| Additional business | A duplicate URL was rejected. A unique URL opened a separate trial with zero products, orders and completed steps. Switching back preserved the original business. |
| Staff access | A canceled invitation was rejected. A replacement created a Viewer. Direct subscription navigation showed only permitted security and support areas. |
| MFA and recovery | Confirmed authenticator enrollment, eight unique codes, dismissal, missing-code rejection, normal authenticator login, one-time login, replay rejection, replacement and old-set rejection. Confirmed password change, reset with second-factor enforcement, revocation action and MFA deactivation. Repeated enrollment on the final build and verified the rotated session survived reload without redisplaying codes. |
| Credential forms | Switching modes cleared password and verification fields. |
| Local subscriptions | Starter, Pro, payment failure, grace, Growth recovery, cancellation and restoration worked. Canceled access failed readiness. |

## Automated regression

The final production build and bash verify.sh passed. The script covers enrollment expiry, single-use recovery, credential rollback, changed session identifiers, invalidated peer sessions, role checks, private support tickets, invalid origins, frame restrictions, expired plans, pending invitations, product ceilings, trial restoration, private storefront access, billing provider callbacks and duplicate delivery. It also checks 26 tables for cross-workspace exposure under the scoped role, 13 pricing assertions and a rollback-only read/write comparison across 50 local test workspaces.

## Recovery and publishing on this release

In the built-in browser an isolated business login requested recovery and verified its mailbox. The test platform operator signed in, reviewed the case, recorded a simulated callback reference and confirmed with fresh MFA. The claimant opened the independent completion link. A wrong handoff code was rejected. The correct code allowed a new password and authenticator. Eight new codes were displayed. The previous password failed and the replacement credentials worked.

A separate disposable store on port 3188 rejected a mismatched confirmation. After correct confirmation the UI showed seven of seven steps complete. The guest store displayed the saved headline and tripod. A local guest added it to the cart and received booking request number 1. Take offline returned the store page to HTTP 404.

The service tests also verified cancellation, denial, non-operator rejection, incomplete verification, replay refusal, old session and code invalidation, incomplete and stale publication rejection, draft isolation, updates to the live design and anonymous booking. The local installation on port 3177 passed a backup and restore rehearsal, two migration passes, workspace, configuration and preference comparisons, health checks and the recovery-page check.

## Remaining boundaries

No live external mailbox, independent customer identity, telephone carrier, public hosting, real Stripe or external DNS was involved. The callback and mailbox were simulated. A support professional remains responsible for the independent evidence check. No existing business was published or taken offline. No payment was made.
