# Deploy FreshRoots and prepare for launch

## Important: preview versus production

The current site is deployable as a **preview**, not yet as a functioning commerce service. Real checkout/payment, customer sign-in, order creation, live tracking, vendor/rider operations, and transactional notifications are not connected. Cart and favorites are stored in the visitor's browser. Do not accept real orders or payments until those flows are implemented and tested.

The Supabase-backed admin console is available at the unlinked `/admin` route after the database and Netlify environment variables are configured. It supports products, categories, vendors, promotions, orders and customer profiles. Admin sign-in checks the Supabase profile role; database Row Level Security remains the actual access control. Do not add a public admin link or rely on hiding UI as access control.

## 1. Put the source in GitHub

1. Create an empty repository on GitHub. Choose private if the source should not be public. Do not initialize it with a README or license if you plan to push this existing folder.
2. From PowerShell, open the project directory and run:

   ```powershell
   Set-Location "I:\IA-Models\FreshRoot Basket\FreshRoots Basket"
   npm.cmd test
   npm.cmd run lint
   npm.cmd run build
   git init -b main
   git add .
   git status
   ```

3. Before committing, confirm `.env.local`, `.env`, `node_modules`, `web/dist` and `computer/release` are not staged. `.gitignore` excludes local environment files, dependencies and build output. Never force-add secrets.
4. Create the first commit and connect the empty GitHub repository (replace the URL):

   ```powershell
   git commit -m "Prepare FreshRoots deployment"
   git remote add origin https://github.com/YOUR_ACCOUNT/YOUR_REPOSITORY.git
   git push -u origin main
   ```

   If `git init` reports that the folder is already a repository, check its remote and existing changes rather than initializing it again.
5. The included GitHub Actions workflow runs `npm ci`, tests, lint and the production build on pushes and pull requests to `main`.

## 2. Deploy from GitHub to Netlify

1. Sign in to Netlify and choose **Add new site → Import an existing project**.
2. Connect GitHub, authorize the account/repository, and select the FreshRoots repository.
3. Keep the build command `npm run build` and publish directory `web/dist`. `netlify.toml` already sets these values and Node.js 22.
4. Deploy. Netlify builds the static site and will automatically build subsequent pushes to the connected branch.
5. Open the Netlify URL on desktop and a phone-sized viewport. Confirm the page loads, refresh a non-home route if applicable, and check the build/deploy logs.

GitHub is the source repository and CI runner; Netlify is the website host. The site should not be deployed through GitHub Pages because the included Netlify config provides the SPA fallback.

## 3. Configure the Supabase catalogue and admin console

The admin console requires Supabase. Until configured, `/admin` only shows setup instructions and no edits can be made.

1. Create a Supabase project and save its database password in a password manager.
2. In Supabase **SQL Editor**, inspect and run [`../supabase/schema.sql`](../supabase/schema.sql). It creates the catalogue, vendor, category, promotion, order and profile tables and their RLS policies. Review the SQL before applying it to a production project. It is designed to be re-run as the schema grows.
3. In **Authentication → URL Configuration**, set the production Site URL to your Netlify domain. Add the exact local development URL and production URL to the allowed redirect URLs if used.
4. In Supabase **Authentication → Users**, create your own account. Then promote only that account through the trusted Supabase SQL editor:

   ```sql
   update public.profiles
   set role = 'admin'
   where id = (
     select id
     from auth.users
     where email = lower('admin@example.com')
   );
   ```

   Replace the email. Verify exactly one intended account was promoted. Do not expose role assignment to public signup or share the service-role key.
5. In Netlify site environment variables, add:

   - `VITE_SUPABASE_URL`: the project URL.
   - `VITE_SUPABASE_ANON_KEY`: the project's publishable/anon client key.

   These `VITE_*` values are included in browser code. They are not secrets; RLS must enforce access. Never put a Supabase service-role key here.
6. Trigger a new deploy after adding or changing build environment variables. Vite embeds them during the build.
7. Open `https://YOUR_SITE.netlify.app/admin`, sign in with the promoted account, and test that a normal shopper account is denied. Admin access can manage the catalogue, categories, vendors and scheduled promotions. Order and customer screens will remain empty until real shopper identity and checkout/order creation are implemented.

For local development, copy `.env.example` to `.env.local`, fill in only the values above, then run `npm.cmd run dev`. `.env.local` is ignored by Git.

## 4. Work required before taking real orders

Implement and test these as separate production features:

1. **Customer identity:** Replace the demo OTP/sign-in with a real Supabase Auth flow and chosen email/phone verification provider. Remove the hard-coded preview OTP and demo identities.
2. **Order backend:** Add trusted order creation. Re-read current prices and stock on the server, validate address and seller, reserve/decrement stock transactionally, and persist status history. Do not trust totals or stock values sent by the browser. The admin Orders screen only manages records already written to Supabase.
4. **Payments:** Choose a Ghana-supported provider (for example Paystack or Hubtel). Create payments from a server-side Netlify Function or trusted backend. Keep private keys only in Netlify server-side environment variables. Verify signed webhooks server-side, make event handling idempotent, and update order state only after verified payment. Never treat a browser redirect as proof of payment.
5. **Delivery and operations:** Implement vendor acceptance, rider assignment/status changes, delivery fees and live order tracking in the backend. Define who may read/change each order and apply database policies for each role.
6. **Notifications:** Configure a transactional email/SMS provider and send from trusted server-side code after verified order events. Keep API secrets out of the frontend.
7. **Business readiness:** Add real catalogue/store data, delivery coverage and pricing, customer support details, privacy notice, terms/refund policy and operational monitoring. Test failed payments, duplicate webhooks, out-of-stock items, cancellation/refund paths and mobile checkout before launch.

Add backend secrets to server-side Netlify environment variables or another trusted backend, never to `VITE_*`. Netlify Functions are suitable for lightweight endpoints; a separate API may be preferable as order volume and real-time requirements grow.

## 5. Final pre-launch checklist

- [ ] GitHub Actions passes lint and build.
- [ ] Netlify production deploy succeeds and custom domain/HTTPS works.
- [ ] Supabase production RLS tested with anonymous, regular and admin accounts.
- [ ] Admin access is reachable only through its protected route.
- [ ] Demo sign-in, preview checkout and placeholder order data are removed or unmistakably disabled.
- [ ] Order totals, stock checks and payment verification happen server-side.
- [ ] Provider webhooks are signature-verified and idempotent.
- [ ] Mobile and desktop flows, errors, empty states and offline behavior are tested.
- [ ] Backups, monitoring, privacy/terms, support and incident/refund procedures are in place.
