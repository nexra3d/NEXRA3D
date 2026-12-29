# Custom order staging on Windows

Use only feature/custom-order-advance-payments. This workspace already has its own PostgreSQL 19 cluster. Keep the same Windows user and TEMP directory. Keep the private nexra-advance-staging-2addced directory out of backups shared with others, version control and web roots. It contains local secrets. Use only the launcher. Leave .env files absent.

## Local review

```powershell
Set-Location 'D:\NEXRA 3D\NEXRA3D-Ecommerce'
git branch --show-current
python scripts/stage.py verify
python scripts/stage.py start
```

Verify exits after checking the database and HTTPS probes. Start prompts for two different disposable passwords (14–64 bytes each) on each launch. Use a separate browser profile. Check the local certificate against the printed SHA-256 fingerprint before allowing a local exception. Never disable system TLS validation. Sign in at https://127.0.0.1:9443/login as admin@example.invalid and open /admin → Custom Orders. The two customer profiles buyer@example.invalid and other@example.invalid use the second password. Offline mode supports review and preview. Request creation requires sandbox mode. Press Ctrl+C and wait for database shutdown before changing modes. Data persists. Run `python scripts/stage.py build` while stopped after any frontend edits.

On a fresh Windows workstation with PostgreSQL 19, OpenSSL, Git, Python 3.12+, Node, installed locked dependencies and generated Prisma client, the one-time initialization is `python scripts/stage.py prepare`. Skip it here. It creates a new local cluster, checks server ID, directory, role, database and loopback address/port, reconstructs an empty schema from 2addced, then applies only 20261229000000_custom_payment_ledger. There is no Prisma deployment history. Never run migrate deploy, reset or restore against this fixture. Stop on identity mismatch. Local certificate lifetime is 30 days.

## Sandbox session

Use only a dedicated hostname and TEST merchant account. Replace pay-stage.example.org below. The launcher sets these values without shell exports.

```ini
CUSTOM_ORDER_ADVANCE_PAYMENTS_ENABLED=true
CASHFREE_ENV=SANDBOX
VITE_CASHFREE_ENV=sandbox
NEXRA_LOCAL_STAGE=1
NODE_ENV=production
ALLOW_RUNTIME_DDL=false
```

It supplies DATABASE_URL, NX_STAGE_ID, JWT_SECRET, INVOICE_STORAGE_DIR, APP_URL, ALLOWED_ORIGINS, NX_ADMIN_PASSWORD and NX_CUSTOMER_PASSWORD privately. APP_URL is the public staging origin in sandbox mode. Local admin stays on 9443. No production secrets, provider aliases, SMTP, Resend or shipping configuration are needed. Notifications are suppressed. Use Store Pickup.

```powershell
python scripts/stage.py sandbox --origin https://pay-stage.example.org
```

Enter CASHFREE_APP_ID and CASHFREE_SECRET_KEY only at the hidden prompts. CASHFREE_WEBHOOK_SECRET uses the same test PG secret. The launcher permits only TEST-prefixed IDs and TEST or cfsk_ma_test_ secrets. Stop if your test keys use another format. Never rename keys to bypass the check. The server resolves SANDBOX to https://sandbox.cashfree.com/pg and the browser uses the server session environment to select sandbox. The launcher limits gateway calls to sandbox orders and rejects redirects. No live UPI fallback. Use only the simulator and synthetic inputs. Stop immediately on an unexpected host, real banking prompt or actual debit request.

### Operator-controlled HTTPS ingress

Use a trusted HTTPS reverse proxy with a dedicated public certificate and no caching or query-string logging. Publish only the restricted listener on 127.0.0.1 port 9444. Never publish 9443, PostgreSQL, the project directory or the state directory. Keep request bytes, query strings and Cashfree signature and timestamp headers intact. Disable edge challenges for the webhook. Keep signed URLs out of screenshots and logs.

Example for an operator-provisioned named Cloudflare tunnel with DNS already routed and cloudflared installed. Save as $HOME\.cloudflared\nexra-stage.yml outside the repository. Substitute your UUID and actual local paths. Trust only the staging certificate for this origin.

```yaml
tunnel: UUID
credentials-file: 'C:\Users\varun\.cloudflared\UUID.json'
ingress:
  - hostname: pay-stage.example.org
    service: https://127.0.0.1:9444
    originRequest:
      originServerName: localhost
      caPool: 'C:\Users\varun\AppData\Local\Temp\nexra-advance-staging-2addced\stage.crt'
  - service: http_status:404
```

In another PowerShell window, only when authorized to publish staging, run

```powershell
cloudflared tunnel --config "$HOME\.cloudflared\nexra-stage.yml" ingress validate
cloudflared tunnel --config "$HOME\.cloudflared\nexra-stage.yml" run UUID
```

Confirm /api/admin/custom-orders and /login return 404 publicly. A POST with unsigned JSON to the webhook must return 400. Stop on TLS errors or a different response. In Cashfree TEST Payment Gateway, whitelist the dedicated checkout domain and add https://pay-stage.example.org/api/payments/cashfree/webhook under Developers → Webhooks. Select payment success and the compatible 2023-08-01 payload version. Confirm signed deliveries receive 2xx and check actual settlement separately. Never use a production dashboard. End by disabling the test webhook, stopping the tunnel, then stopping the launcher. Keep staging private between sessions.

References include [Cashfree checkout](https://www.cashfree.com/docs/payments/online/web/redirect), [webhook setup](https://www.cashfree.com/blog/payment-gateway-integration-react-node-js/), [tunnel ingress](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/local-management/configuration-file/) and [origin TLS](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/origin-parameters/).

## Browser acceptance

Use the local admin session and a separate signed-out customer browser. For each new order use Stage buyer, buyer@example.invalid, the synthetic fixture phone, a test item and pickup. Adjust pricing so the final preview including taxes matches the specified total. Record the order ID privately. Use a separate order for each numbered scenario unless specified.

1. Before any changes, verify 24 orders, 22 paid, one expired, one cancelled, ₹2,200 collected. Check 20 then four rows and search for an ID from page two on page one. Totals must stay global.
2. Full payment of ₹100 should request ₹100. Complete in TEST checkout. Verify one paid order, ₹100 collected once and zero due after refresh and webhook retry.
3. Fixed advance on ₹10,000 should request ₹3,000. Before verification expect zero received. After success expect Partially Paid, ₹3,000 received, ₹7,000 due. Download the acknowledgement from history. Check the amount, reference and explicit non-tax-invoice wording. No final invoice yet.
4. On that same ID request another ₹2,000. A second simultaneous request must be refused. After success expect ₹5,000 received, ₹5,000 due and two separate acknowledgements. Generate Balance QR and settle ₹5,000. Verify three receipts, one fully paid order and zero due. Reload and replay a TEST delivery. Totals and invoice count must remain stable.
5. Check final invoice eligibility under the existing staging issuance settings. If payment-triggered and eligible, expect one invoice with ₹10,000 value, GST breakdown, all three payments and zero due. Otherwise verify deferral to the configured trigger. Do not change GST settings or arrange real dispatch. Repeated downloads must preserve the number and PDF bytes. Confirm the unrelated account cannot retrieve private PDFs.
6. At this point expect 26 orders, 24 fully paid and ₹12,300 collected. Compare booked value increase of ₹10,100 with actual collections. Each instalment changes collections and outstanding without adding an order.
7. For a new ₹10,000 order choose 30%. Check ₹3,000 requested. Open its signed QR URL on a phone over HTTPS. Check the order details, original value, previous receipts, request and balance without horizontal scrolling. Complete in simulator. Reopen a new balance request to verify ₹3,000 history and ₹7,000 due. Alter the access token and verify denial.
8. Leave that balance QR unused for over one hour. Verify expiry, regenerate under the same ID and confirm a fresh reference and expiry. Old QR must fail. Amount remains ₹7,000 and historical receipts stay unchanged. Never edit database timestamps.

## Outstanding unsigned links

The rollout flag controls advance creation. An old bare order ID cannot authenticate a guest. On the normal authenticated site, a verified, unblocked matching account can sign in and reopen an unexpired pending legacy full-payment request without a ledger. The restricted staging ingress deliberately strips login credentials. Use the local origin for account tests. Invalid signed tokens must fail. Before rollout, inventory pending unsigned internal requests and proactively reissue signed links for guests and anyone unable to verify their original email. Use the existing order and session and preserve expiry. Do not issue duplicate orders or collect again. Confirm this transition with synthetic users before rollout. No customer messages should be sent from staging.
