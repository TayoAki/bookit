# Niche Scorecard — Relay, booking software for small equipment-rental businesses (Gate 0)

**Date:** 2026-12-21 · **Data:** live pricing pages of 21 rental-software vendors (competitors-2026-12.md); Freelancer, Shopify App Store and Trustpilot posts from 2026-09-22 to 2026-12-21 (purchase-intent-2026-12.md); trade show, association, creator, directory and Census sources (watering-holes-2026-12.md). Reddit, Facebook groups, Capterra/G2, Upwork and Fiverr could not be read from this environment, so the intent count is a floor.

| Cluster | Signals (window) | ~Monthly run-rate | Typical budget | Clients w/ $10k+ spent | US/UK/EU buyers | Verdict |
|---|---|---|---|---|---|---|
| Rental businesses seeking or switching booking/rental software, all segments | 3 tight in 30 days; 9 tight in 90 days | ~3/month on reachable sources | one-off site builds $150–750; software $29–215/mo | unknown (Upwork blocked) | mixed: US, UK, AU, CA, UAE | ❌ below 20 as measured |

## Gate 0 Checklist
1. **20+ job cluster: ❌** 3 tight signals in 30 days (9 in 90), against 20. Software buyers mostly don't hire on freelance sites, and the places they do ask (Reddit, Facebook groups, review sites) were blocked here, so this is a floor, not a measure.
2. **Competitors with public pricing: ✅, and crowded.** 21 vendors with live pricing (e.g. Booqable $29/$69/$149 annual, $35/$87/$187 monthly; Goodshuffle Pro + site $178–228; InflatableOffice $124–164; TapGoods $177–207 for 3 users). 15+ similar offers means saturated: niche down by vertical. New in the last 30 days: Booked Weekends at $27/mo, built by a rental owner.
3. **≥50% GM: ✅ for Growth and Pro, ⚠️ for Starter.** Per-tenant cost = Stripe fees on the subscription ($1.34 / $2.78 / $5.66) + shared hosting (~$2) + email (~$0.40, Resend Pro $20 over 50 tenants) + support (15–30 min at $40/h = $10–20) + Stripe Connect platform fees if the platform pays them ($2/active account + 0.25% + $0.25 per payout: $8 at $2k/mo card volume, $15.50 at $5k).
   - Growth $69: 41–78% → passes in all but the worst case (busy tenant, platform pays Connect fees, human support).
   - Pro $149: 71–88% → passes.
   - Starter $29: 53% only with no Connect platform fees and light, AI-assisted support; −35% to 25% otherwise.
4. **Buyer watering holes: ✅** named and reachable:
   - Rental Pulse (ARA) event-rental-only email segment, 6,000 contacts, $3,500 per send.
   - IOA Expo & Conference, Feb 1–4 2027, Lebanon TN (inflatable operators only).
   - The Inflatable Roadshow, Mar 14–16 2027, Irving TX (free for operators; vendor applications open).
   - The ARA Show, Feb 14–16 2027, New Orleans (10,000+ rental professionals; mostly heavy equipment).
   - Creators: The Rental Guy (YouTube 37K, sends viewers to Booqable), Nick Glassett (YouTube 19.6K + Just Go podcast), How I Rent It podcast (American Tent).
   - Lists: Google Maps "Party equipment rental service"; Yelp partyequipmentrentals / bouncehouserentals / photoboothrentals; Texas Department of Insurance amusement-ride sticker registry (~426 inflatable operators, public CSV).
   - Referral partners: inflatable and tent manufacturers selling to new operators (Magic Jump, Tent and Table, Big & Bright, EyeCandy, HullaBalloo).
   - Market size: 5,321 US employer businesses and 18,483 non-employers under NAICS 532289 (Census 2023; an upper bound, as the code also covers other consumer-goods rental).

## Attention signal (30-day)
Crowded seller side: 15+ vendors publishing "best party rental software" posts; new tools at $27–49/mo; a party-rental coach (Event Hawk) teasing their own tool. Thin engagement: vendor videos get tens of views. Trust flows through trade shows, creators and manufacturers, not ads.

What buyers say they want (12 signals): show inventory and let customers request a date (6 of 12); request first, pay later; website and booking in one place; no add-on charges for basics such as waivers; quick support. Relay already has a request-based storefront, an included site and no transaction fee. It has no e-signed waivers or contracts, which inflatable operators commonly need.

## Decision
**🟡 RESEARCH SLOT, not yet PICKED.** Three of four criteria pass, and the off-platform money signal is strong: 21 vendors are paid by thousands of rental businesses at $29–215/mo. The purchase-intent cluster fails as measured because the places buyers ask were unreachable from here. Per the gate rules, Phase 1 (offer, ICP, discovery calls) does not start until the cluster is re-counted.

To close the gap (owner action, about an hour, read-only, from your own logged-in accounts):
- Reddit: search "party rental software", "bounce house booking software", "Booqable alternative", "Goodshuffle", "InflatableOffice" in r/smallbusiness, r/sweatystartup, r/Entrepreneur, r/BounceHouse, r/weddingplanning vendors, last 30 days.
- Facebook: the party-rental and bounce-house owner groups (RentalPros is run by InflatableOffice), same terms.
- Capterra / G2: recent reviews of Booqable, Goodshuffle, InflatableOffice, Check Cherry with "switched from" or 1–3 stars.
Count TIGHT signals only. 20+ in 30 days → re-score as ✅ PICKED.

Recommended vertical once picked: **inflatable / bounce-house operators.** This vertical has its own trade shows (Feb and Mar 2027), a free public lead list (the Texas registry), manufacturer referral partners, owner creators, and a clear gap Relay can fill (request-first storefront, no add-ons). It also needs e-signed waivers, which Relay lacks.

Allowed now (phase-0 exception): set up a separate sending domain and start warming it, since that takes 2–3 weeks.

## Risk notes
- **Price:** $29/$69/$149 copies Booqable exactly, so it gives no reason to switch; at $29 Relay is below the new entrants and above the free plans. Decide pricing in Phase 1 with buyers, not before.
- **Starter margin:** the $29 plan loses money if the platform pays Stripe Connect fees. Confirm in the Stripe dashboard who pays them, or add a small application fee.
- **Product gaps:** no e-signatures/waivers, contracts, delivery routing, QuickBooks sync or SMS. Competitors at $70–150 include these.
- **Not launch-ready:** hosting and a real Stripe/Resend sandbox run are still needed before any paid pilot.
- **Liability:** with Express accounts and direct charges, the platform carries dispute and negative-balance risk (see docs/research/payments-email.md).
