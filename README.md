# BloodLink / Blood Finder

A simple full-stack directory for finding available blood donors by blood group, district, and subdistrict.

## Run locally

1. Install [Node.js](https://nodejs.org/) (version 18 or newer).
2. From this folder, run ` node .\server.js`.
3. Open `http://localhost:3000` in your browser.

Donors are stored in the Supabase `donors` table once the Supabase setup below is complete.

## Supabase environment setup

The project includes `.env.example` as a safe template. Copy it to a new file named `.env`, then fill in your own values:

```text
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...
```

- `SUPABASE_URL`: identifies your Supabase project.
- `SUPABASE_PUBLISHABLE_KEY`: may be used by browser code, but only with Row Level Security (RLS) configured in Supabase.
- `SUPABASE_SECRET_KEY`: only belongs in server-side code. It bypasses RLS, so never paste it into frontend files, share it, or commit `.env` to Git.

`.env` is already ignored by Git. Do not remove it from `.gitignore`.

## Connect the live donor database

1. In Supabase Dashboard, open **SQL Editor** and run [supabase-schema.sql](./supabase-schema.sql). It creates the `donors` table and its search index if they do not already exist.
2. Keep `SUPABASE_SECRET_KEY` only in `.env`. The Node server uses it for database requests and never sends it to the browser.
3. Start the app with `npm start`. Registration sends `POST /api/donors` to insert a new row; donor search sends `GET /api/donors` to retrieve live rows.

The expected `donors` columns are: `id`, `name`, `blood_group`, `district`, `subdistrict`, `phone`, `last_donation`, `available`, and `created_at`.

## Extend it

- Add more districts/subdistricts in `public/app.js` under the `locations` object.
- Add a new page inside `public`, then link it from `public/index.html`.
- Add endpoints in `server.js` (for example, editing availability or donor removal).
- When you are ready for multi-user deployment, replace the JSON read/write functions in `server.js` with a database such as PostgreSQL or MongoDB.

No authentication is included, as requested. Donor phone numbers are shown in public search results; before public launch, obtain donor consent and add verification/moderation.

After a successful donor registration, the app displays a Bangla invitation with one-tap WhatsApp and Messenger sharing options. The invitation contains a direct link back to the registration page.

## Urgent blood requests

Before opening the live urgent-needs board, run `supabase-requests.sql` once in Supabase Dashboard → **SQL Editor**. It creates the `requests` table with `patient_area`, `blood_group`, `hospital`, `contact`, `status`, and `created_at` fields. Then visit `/urgent.html` to post and share public emergency requests.

## Donation eligibility

No extra Supabase column is required. The search results calculate eligibility live from `last_donation`: **Eligible now** after 90 days, otherwise **Available in X days**. This avoids stale availability dates and never requires manual database updates.


## Donor contact details

The donor search card shows each donor's blood group, name, area, donation-date/eligibility details, and the phone number already stored in `public.donors`. Call and WhatsApp actions use that existing phone field; no additional public-phone flag is needed.

The registration form tells donors that their phone number will be visible to people searching the public directory.
