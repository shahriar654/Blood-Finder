# BloodLink / Blood Finder

A simple full-stack directory for finding available blood donors by blood group, district, and subdistrict.

## Run locally

1. Install [Node.js](https://nodejs.org/) (version 18 or newer).
2. From this folder, run ` node .\server.js`.
3. Open `http://localhost:3000` in your browser.

Donors are stored in the Supabase `donors` table once the Supabase setup below is complete.

## Supabase environment setup

For local development, create a `.env` file with your own values. This file is ignored by Git:

```text
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_SECRET_KEY=your-server-side-secret-key
TURNSTILE_SITE_KEY=your-cloudflare-turnstile-site-key
TURNSTILE_SECRET_KEY=your-cloudflare-turnstile-secret-key
```

- `SUPABASE_URL`: identifies your Supabase project.
- `SUPABASE_SECRET_KEY`: used only by the server. It bypasses Row Level Security (RLS), so never place it in browser code or commit a real value to Git. This app does not need a Supabase publishable key in its frontend.

Real `.env*` files are ignored by Git. For Vercel, enter these values in Project Settings rather than adding them to repository files.

## Deploy to Vercel from GitHub

1. Push the project to GitHub and import that repository in Vercel. Use the repository root as the Root Directory and select the **Other** framework preset. `vercel.json` sets `public/` as the static output directory; Vercel discovers serverless functions in the root `api/` directory. Do not set the Root Directory to `public`. See [Vercel Node.js Functions](https://vercel.com/docs/functions/runtimes/node-js) and [Vercel project configuration](https://vercel.com/docs/project-configuration/vercel-json).
2. In **Vercel → Project → Settings → Environment Variables**, add `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `TURNSTILE_SITE_KEY`, and `TURNSTILE_SECRET_KEY`. Use your Supabase project URL (without `/rest/v1`) for `SUPABASE_URL`; keep both secret keys server-side and mark them sensitive if that option is available. Select the Production and Preview environments you need. See [Vercel environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables).
3. Deploy from the connected GitHub branch. After adding or changing environment variables, trigger a new deployment so the functions receive the new values.

The `.env` file is for local development only. It is not uploaded to GitHub or used to configure Vercel; Vercel receives its values from the project settings.

## Bot protection with Cloudflare Turnstile

1. Create a widget in the [Cloudflare Turnstile dashboard](https://dash.cloudflare.com/?to=/:account/turnstile). Add your production hostname and, for local testing, `localhost` (and `127.0.0.1` if you use that address) to the widget's allowed hostnames.
2. Copy the widget's **site key** into `TURNSTILE_SITE_KEY` and its **secret key** into `TURNSTILE_SECRET_KEY`. Set both locally in your ignored `.env` file and in Vercel Project Settings → Environment Variables for the environments you deploy. Never commit either real key; the site key is public and is served to the browser by `/api/config`, while the secret stays server-side.
3. Reload the app after configuring the keys. Visitors complete Turnstile when opening any of the three platform pages. The browser sends the single-use token to `POST /api/verify`; the server validates its `platform_entry` action with Cloudflare Siteverify, then issues a signed, four-hour `HttpOnly`, `SameSite=Strict` cookie (also `Secure` on HTTPS). The page checks that session on entry and only runs another challenge after it expires. Donor and urgent-request POSTs require a valid signed session cookie and a same-origin request before any Supabase write, so removing the form-time challenge does not remove server-side protection. Missing, expired, forged, or invalid verification is rejected; if the server secret is missing or Cloudflare is unavailable, the system fails closed.

For Vercel troubleshooting, verify that the exact hostname visitors use (including a custom domain or the `*.vercel.app` address) is allowed in the Cloudflare widget, that both keys belong to that same widget, and that the variables are enabled for the deployment's Production or Preview environment. Redeploy after changing variables. A secret-key rejection is now reported separately from an expired or invalid challenge; use the Vercel function logs for the Cloudflare error code, and never share or log the token or either key.

Turnstile tokens are single-use and expire after five minutes; they are used only to establish the entry session, not reused for later submissions. The server session lasts up to four hours. See Cloudflare's [getting started guide](https://developers.cloudflare.com/turnstile/get-started/), [client-side rendering guide](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/), and [server-side validation guide](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).

## Connect the live donor database

1. In Supabase Dashboard, open **SQL Editor** and run [supabase-schema.sql](./supabase-schema.sql). It creates the `donors` table and its search index if they do not already exist.
2. For local runs, keep `SUPABASE_SECRET_KEY` in `.env`; for Vercel, configure it in Project Settings as described above. The API functions use it server-side and never send it to the browser.
3. Start the app with `npm start`. Registration sends `POST /api/donors` to insert a new row; donor search sends `GET /api/donors` to retrieve live rows.

The expected `donors` columns are: `id`, `name`, `blood_group`, `district`, `subdistrict`, `phone`, `last_donation`, `available`, and `created_at`.

## Extend it

- Add more districts/subdistricts in `public/app.js` under the `locations` object.
- Add a new page inside `public`, then link it from `public/index.html`.
- Add new API route logic in `server.js`, then expose the route through a matching function in `api/` for Vercel.
- Donor and urgent-request data are already stored in Supabase; keep all privileged database operations on the server.

No authentication is included, as requested. Donor phone numbers are shown in public search results; before public launch, obtain donor consent and add verification/moderation.

After a successful donor registration, the app displays a Bangla invitation with one-tap WhatsApp and Messenger sharing options. The invitation contains a direct link back to the registration page.

## Urgent blood requests

Before opening the live urgent-needs board, run `supabase-requests.sql` once in Supabase Dashboard → **SQL Editor**. It creates the `requests` table with `patient_area`, `blood_group`, `hospital`, `contact`, `status`, and `created_at` fields. Then visit `/urgent.html` to post and share public emergency requests.

## Donation eligibility

No extra Supabase column is required. The search results calculate eligibility live from `last_donation`: **Eligible now** after 90 days, otherwise **Available in X days**. This avoids stale availability dates and never requires manual database updates.


## Donor contact details

The donor search card shows each donor's blood group, name, area, donation-date/eligibility details, and the phone number already stored in `public.donors`. Call and WhatsApp actions use that existing phone field; no additional public-phone flag is needed.

The registration form tells donors that their phone number will be visible to people searching the public directory.
