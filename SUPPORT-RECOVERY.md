# Relay lost-factor recovery

This procedure covers a Relay business owner or staff member who has lost their authenticator and every recovery code. It does not apply to storefront shoppers using ordinary password reset. The affected login may belong to several businesses.

## Before accepting cases

Set RELAY_ADMIN to the authorized operator's exact verified email. The operator must enroll their own authenticator under Business → Security and store the backup codes separately. Sign in again and open Business → Platform → Account recovery. Test that the queue loads. Until enrollment, support cannot approve requests. The operator cannot approve their own recovery. Maintain a separate, access-controlled administrator continuity procedure.

For hosted service configure RELAY_ORIGIN, RELAY_MFA_KEY and verified email delivery. Run the mail worker and monitor delivery. In desktop mode the local server inbox is a test tool controlled by the Mac owner. It does not independently verify an external customer's email. Do not share that inbox.

Maintain an independent record of verified contacts before a loss occurs. Examples include onboarding records verified by an authorized administrator or an established organization directory with an approved verification process. A contact copied from a mutable Relay profile is insufficient on its own. Record who verified the channel and when. Keep the records in your existing restricted support system.

## 1. Intake

Direct the claimant to sign in with their email and password and press **Lost your authenticator and recovery codes?** below the field for the code, or to open `/recover` at Relay's address. They enter the original work email and confirm the emailed link within 30 minutes. The same message offers a cancellation link. The app does not disclose whether an address qualifies. Existing sign-in credentials remain active until a replacement succeeds.

The operator sees a case after email verification. A review expires after 48 hours. Compare the case ID with the claimant's report. Knowing the case ID, email, company name, invoice amount or store URL does not establish identity.

## 2. Independent verification

1. Open a restricted support ticket. Record the case ID, reviewer, time and source of the trusted contact. Never request a password, authentication code, recovery code, QR image, payment card number or ID scan.
2. Initiate contact using the independently verified channel that predates the loss. Do not use caller ID, a number or link supplied in the ticket, or a recent profile change. If using a verified representative, independently establish their authority and require them to confirm the individual through the organization's established process.
3. Confirm that this individual controls the entire affected login. A manager of one workspace cannot authorize takeover of a shared multi-business identity. Verify the individual directly before handing over any code. If there is a contact change, account dispute, unexplained urgency, forwarding request or inconsistent record, stop and escalate.
4. Record the outcome and external ticket reference. Put only the opaque reference in Relay. Do not paste evidence or personal documents into the case.

If verification is inconclusive, use **Deny recovery** with a reference, your own operator password and a fresh authenticator code. A denial invalidates the pending links and leaves credentials unchanged. If no trusted record exists, deny the request and escalate through an independently authorized business identity process. Do not edit database credentials, disable MFA, change the email or create a replacement owner.

## 3. Verified handoff

Select the verification method, enter the reference, attest to the checks and reauthenticate with your own password and a fresh six-digit authenticator code. Select **Approve verified recovery**. A recovery code cannot approve a case. Approval does not sign anyone in.

Relay displays a 16-character callback code once. Read it to the verified claimant on the established independent channel. Do not email, log, screenshot or send it through the request thread. Dismiss the code. Relay sends the separate completion link to the existing work email. An unexpected request can be canceled using the latest cancellation link. If the handoff fails or a compromise is suspected, deny the pending case and begin again.

## 4. Replacement and closure

The claimant has one hour to open the completion link and enter the callback code. Five incorrect attempts close the case. After successful handoff they have ten minutes to scan the new authenticator QR code, set a new password and confirm a fresh code. Reloading loses the one-time setup screen. Deny an abandoned setup or let it expire before starting again.

Successful replacement signs out all previous sessions, retires the old password, authenticator and recovery codes, and issues eight new single-use codes. The claimant saves those privately, then signs in using the next authenticator code. Support must never receive the new credentials. Relay sends a completion notice. Record the outcome in the restricted ticket. Investigate any disputed completion immediately and use the incident process to contain affected workspaces.

## What Relay checks

The service enforces mailbox-link possession, review permissions, operator reauthentication, a verification attestation and reference, separate handoff proof, timers, single-use transitions, new MFA confirmation and session invalidation. A human operator must verify the independent evidence and deliver the callback code. Relay does not independently validate an external ticket or place a phone call.
