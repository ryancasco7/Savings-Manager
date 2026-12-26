# Asset Manager

A multi-user personal finance dashboard for managing bank accounts, e-wallets, balances, loans, and transaction history.

## Stack
- Next.js 15 + React
- Supabase Auth + PostgreSQL
- Row Level Security (RLS)
- Vercel deployment
- Currency: PHP (₱)

## Features in this first build
- Email/password registration and login
- Private user profiles and financial records
- Bank and e-wallet account creation
- Manual balance additions and deductions
- Atomic account-to-account transfers
- Borrowed and lent money tracking
- Loan repayments and collections
- Transaction history
- Admin user list and account activation/suspension
- Responsive desktop and mobile layout

## 1. Supabase setup
1. Create or choose a Supabase project.
2. Open **SQL Editor**.
3. Run the complete contents of `supabase/schema.sql`.
4. Open **Project Settings → API** and copy the Project URL and publishable key (or legacy anon key).

## 2. Configure environment variables
Create `.env.local` for local development, or add these in Vercel:

```env
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

Never put a service-role key in frontend environment variables.

## 3. Create the first administrator
1. Register your account through the application.
2. In Supabase SQL Editor, run this statement with the email you registered:

```sql
update public.profiles
set role = 'admin'
where email = 'YOUR_ADMIN_EMAIL';
```

Only run this manually as the project owner. Do not allow users to set their own role.

## 4. Run locally
```bash
npm install
npm run dev
``

## 5. Deploy to Vercel
Import this GitHub repository into Vercel, add the two environment variables above, and deploy.

## Security notes
- Every financial record is scoped to its owner by RLS.
- Admin access is separate from financial-data access; the admin user list does not expose users' balances or loan details.
- Balance changes, transfers, loan creation and repayments use database functions so the balance update and transaction record happen atomically.
- All money columns use PostgreSQL `numeric(18,2)`.
- This app records balances manually. It does not connect to banks or initiate real bank transfers.


## 6. Build and download the Android APK

The repository includes a GitHub Actions workflow that builds a debug APK whenever code is pushed to `main`, or when started manually.

1. Open the repository **Settings → Secrets and variables → Actions**.
2. Add these two **Repository secrets** using the same values configured in Vercel:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
3. Open the **Actions** tab and select **Android APK**.
4. Open the latest successful run and scroll to **Artifacts**.
5. Download `asset-manager-debug-apk`, extract the ZIP, and install `app-debug.apk` on your Android device.

The APK is a debug-signed installable build for testing. It is not a Play Store release. Keep the Supabase service-role key out of GitHub secrets used by this frontend build; only the publishable/anon key belongs here.
