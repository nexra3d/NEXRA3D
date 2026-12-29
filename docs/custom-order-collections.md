# Custom order advance and balance payments

Local feature branch `feature/custom-order-advance-payments` based on `2addced`. No environment changes or production actions are part of this handoff.

## Activation and access

`CUSTOM_ORDER_ADVANCE_PAYMENTS_ENABLED=false` is the default. Only the exact value `true` on the server enables a new advance, partial, balance or regenerated ledger QR. Apply the same setting to all serving processes. Full payments, existing payment verification, callback processing, reconciliation and authorized history remain available while paused.

Guest checkout and QR retrieval require a signed order-specific capability valid for 24 hours. Each ledger replacement rotates its reference. Payment expiry remains one hour. Resend unsigned internal checkout links before use. Guest checkout does not grant invoice access. Use the existing authenticated downloads or separately issued private invoice links. Treat signed links as secrets, redact query strings in logs and configure a stable shared JWT secret and trusted HTTPS APP_URL across workers.

## Database permissions

The migration enables RLS and removes public and browser-role privileges. It intentionally does not guess the production backend role. A non-owner role without policies will be denied. Before activation, verify the deployed role in staging and review inherited grants and default privileges. For a dedicated non-owner backend role, the local harness demonstrates these grants and policies on isolated data only.

- Attempts require SELECT, INSERT and UPDATE of status only.
- Receipts require SELECT and INSERT. No ledger DELETE or TRUNCATE privilege is needed.
- Restrict RLS policies to the server role. Never grant ledger permissions to anonymous or authenticated client roles.
- Verify existing permissions for order updates, webhook events, invoice job insertion and claims, invoicing and storage. A transaction error requires retrying the provider callback or reconciliation. A committed settlement retains a pending invoice job if processing stops before issuance. Confirm a retry worker is running.

## Operator workflow

1. Choose Full Payment to use the existing single-payment workflow. For an advance select INR or a percentage of the final GST-inclusive, shipping-inclusive total. The preview signs the computed advance in paise. Percentage inputs allow two decimal places and round half up to one paise. Each request and any nonzero remainder must be at least INR 1.
2. Check the order value and requested amount before confirming. An unpaid request does not reduce the balance. A one-hour Cashfree PG order backs each advance, additional payment or balance QR. The QR and checkout session use the same merchant reference. There is no second independent payment link fallback on this path.
3. Under Details & payments, inspect receipts and download acknowledgements. Enter a smaller amount for an additional request, or leave the field blank to collect the remaining balance. The administrator can share the new QR or resend the payment message. No extra order is created.
4. For expired requests, recheck Cashfree before replacement. Cancel only an unpaid order with no live reservation. An uncertain provider response leaves the reservation in place. Check the exact Cashfree order before retrying. Do not create another custom order to bypass a reservation.
5. Review LATE and EXCESS receipts and signed REVIEW webhook events against the provider statement. Do not mark the order paid manually. Check any outstanding provider session and suspend collection during reconciliation. There is no automatic refund. An exact verified receipt on a cancelled order is retained without reopening it. An amount or currency mismatch never settles an attempt.

## Accounting and issuance

The booked total excludes cancelled orders. Outstanding is the sum of nonnegative balances for noncancelled orders, including unpaid expired orders. Collections include all verified INR receipts, including excess and late receipts, plus historical and standard PAID orders once. Fully paid order counts use PAID. Product, GST and shipping breakdowns still use settled orders only.

Ledger orders are identified by their reserved `cf_nxpay_` merchant reference. The first claim and order are inserted together. An order row lock, a unique open-attempt index and the provider payment ID primary key protect funds against duplicate settlement. Receipt amounts are whole paise. The acknowledgement is stored with the receipt. Invoice jobs run after settlement using existing timing, numbering, storage and notification controls. The existing invoice recovery process remains necessary if a process exits after commit. The payment schedule is an additional page of the initially issued PDF. Later receipts never rewrite an invoice.

**Issuance review** — The legacy manual issuance route permits unpaid invoices. This feature blocks that route for unsettled ledger orders. ON_DISPATCH and MANUAL_ADMIN do not auto-issue at payment. Confirm the required dispatch and advance documentation with the responsible finance team before allowing an unpaid dispatch. An acknowledgement does not replace required statutory documentation.

## Staging checklist

- [ ] Use a separate synthetic PostgreSQL database, provider sandbox keys and notification sinks. Verify the database identity and deny all production endpoints.
- [ ] Verify the 11 baseline migrations and review the [additive SQL](../prisma/migrations/20261229000000_custom_payment_ledger/migration.sql). Apply it to staging and generate Prisma Client. Confirm the server role can read and write both tables, and public and authenticated browser roles cannot. RLS is enabled with no end-user policies. Do not disable it to remedy a role problem.
- [ ] Test normal full payment and a signed fixed or percentage advance for both pickup and delivery. Check the one-hour expiry, request amount, payment session, mobile QR, email and SMS. Confirm no live external recipients.
- [ ] Use two independent application instances. Race balance requests, replay a signed callback concurrently and race the API verification with the webhook. Confirm a single open request, one receipt per payment ID and one final invoice. Recheck the same order after restart.
- [ ] Simulate network loss after provider creation, expired and late callbacks, an over-collection, missing or invalid signatures and mismatched INR amounts. Verify the previous provider order is non-payable before reissuing. Reconcile every flagged receipt.
- [ ] Verify advance 3000, partial 1000 and balance 6000 on a 10000 order. Check the customer page and admin history after each receipt. Check global totals across at least 21 orders and search across pages, including historical and blocked-contact cases.
- [ ] Test ON_PAYMENT, ON_DISPATCH and MANUAL_ADMIN. Check unchanged tax layout, numbering, PDF hash, delivery retries, access control and acknowledgement downloads. Confirm existing issued PDFs are byte-identical.

## Production procedure requiring separate approval

1. Obtain finance and release sign-off, confirm the backup restore rehearsal, database identity, server role and the exact reviewed release. Pause new order submissions during cutover. Keep provider callbacks available.
2. From the approved release environment run `npm ci`, `npx prisma generate` and `npx prisma migrate status`. Stop on unexpected pending migrations, drift or failed migrations. Only `20261229000000_custom_payment_ledger` should be pending. Check for pre-existing tables or conflicting merchant reference prefixes.
3. With separate production authorization run `npx prisma migrate deploy` once through the approved migration connection. Verify migration status, foreign keys, unique indexes, RLS and empty new tables before accepting advances. No backfill is required.
4. Release matching server and UI together. Ensure old workers cannot process these callbacks. Confirm historical totals and PDF hashes before opening submissions. Monitor provider events, payment receipts, outstanding QRs and invoice job failures. Reconcile against Cashfree.

## Rollback

Pause new collections. If no ledger attempts have been created, revert the application release and leave the additive schema intact. Once any attempt exists, keep a ledger-aware webhook and reconciliation worker running. An old server can misinterpret a balance payment. Set CUSTOM_ORDER_ADVANCE_PAYMENTS_ENABLED=false across all workers, quarantine outstanding requests, and reconcile every provider reference, including late payments. Use an approved forward fix or a compatible server release. Preserve receipts, acknowledgement bytes, issued invoices, sequences and audit events. Never roll back by dropping the tables, resetting the database or restoring an old snapshot over later payments.

## Verification boundary

The standard tests use the isolated memory adapter and PGlite. The separate opt-in command `python scripts/audit-collections-postgres.py` creates a temporary password-protected loopback PostgreSQL cluster from the 2addced schema, exercises concurrent workers, checks RLS and removes the cluster. Never supply an existing database. Actual provider delivery, browser QR scanning, deployed permissions, production storage and notification delivery require staging. The admin list still reads the full history for global statistics. Ledger metadata is batched and PDF contents are excluded from list queries. Recheck scale before large-volume use. A provider timeout or missing provider order can require manual investigation before the next QR is allowed.
