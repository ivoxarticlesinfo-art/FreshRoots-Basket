# FreshRoots Marketplace

FreshRoots is a Ghana-focused vegetable marketplace frontend built with React, TypeScript and Vite. The current storefront, cart, checkout and role workspaces are a preview; real customer accounts, orders, delivery and payments are not connected.

## Run locally

Requirements: Node.js 22.

```powershell
npm.cmd ci
npm.cmd run dev
```

Open the local URL printed by Vite.

Platform source is grouped by target: `web/` contains the browser app, `android/` the Capacitor Android project, and `computer/` the desktop app. Shared scripts and dependencies stay at the repository root. GitHub hosts the whole project; its workflow configuration stays in `.github/`.

## Build and validate

```powershell
npm.cmd run lint
npm.cmd run build
npm.cmd run preview
```

## Hosting and launch guide

See [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) for the GitHub-to-Netlify setup, Supabase configuration, secret handling, and the remaining work required before accepting real customers or payments.

The repository includes:

- `netlify.toml` for Vite build settings, SPA routing and cache headers; the deployable site is built to `web/dist`.
- `.env.example` listing the public Supabase configuration needed by the app.
- `.github/workflows/ci.yml` to run tests, lint and production builds on GitHub pushes and pull requests.

GitHub stores the source and runs checks; Netlify hosts the built website. Deploy through Netlify’s GitHub import rather than GitHub Pages.

## Backend status

When configured, Supabase provides Row Level Security, administrator authentication, product/category/vendor/promotion management, order records, customer profiles and product-image storage. Open the unlinked `/admin` route and sign in with an account promoted to the `admin` profile role. Shopper sign-in and checkout remain demo-only, so the Orders and Customers screens do not populate from the storefront yet. See the deployment guide before connecting production data.

Never put Supabase service-role keys, payment-provider secrets, SMS credentials or webhook secrets in `VITE_*` variables or frontend code. Those values must only exist in a trusted server-side function.

## Native app wrappers

An Android Capacitor shell is present for later packaging:

```powershell
npm.cmd run android:sync
npm.cmd run android:apk
```

Building the APK also requires the Android SDK. Install it through Android Studio, then set `ANDROID_HOME` or add an `sdk.dir` entry to `android/local.properties`; that machine-specific file is ignored by Git.

The debug APK is written under `android/app/build/outputs/apk/debug`. Native release still requires signing, deep links, push services and store privacy declarations.

## Windows desktop app

Build the installable Windows package with:

```powershell
npm.cmd run package:win
```

Desktop installers and portable builds are written to `computer/release`.
