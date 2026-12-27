# Family money

One place for a family's bills, fixed deposits, bank accounts and statements. Plain HTML, CSS and JavaScript with nothing to build. The page is on GitHub Pages and the data is in Supabase.

This repository holds no family data, passwords or secret keys. The Supabase address and publishable key in `data.js` are meant to be public: without a sign-in on the family list they open nothing.

## Set up

1. **Database:** run `supabase/schema.sql` once in the Supabase SQL Editor, and add each member's email as its first lines show.
2. **Functions:** deploy `supabase/functions/family-money-read` with JWT checking on and `family-money-mail` with JWT checking off.
3. **Sign-ins:** in Supabase open Authentication, URL Configuration, and add the app's address under Redirect URLs. Each member then opens the app, taps First time here and chooses a password. Only emails in `family_money_members` can see data. Supabase's built-in email reaches only people in the Supabase organization; for anyone else use Authentication, Users, Add user.
4. **Pages:** in GitHub open Settings, Pages, and deploy the `main` branch from `/ (root)`.
5. **Instant reading (optional, paid):** in Supabase open Edge Functions, Secrets, and add `ANTHROPIC_API_KEY`. Without it the app still reads most PDFs by itself; the key adds photos, scans and unusual layouts.

## How documents are read

Files are opened in the browser. `read.js` reads them right there, at no cost. Layouts it knows, where the figures can be checked against each other, are saved at once: HDFC deposit advices and deposit lists, ICICI deposit summaries (they leave out the holder or some dates, so the app asks once), HDFC and HSBC cards, Empower, DEWA, Dubai service charges, Airtel, and bank statements whose running balance adds up. Anything else is read by its labels and shown in a form to check before saving. If nothing can be read, the app says so at once and offers to type it in or leave it for the daily check.

With `ANTHROPIC_API_KEY` set, layouts `read.js` does not know go to `family-money-read`, which asks Claude for the details. Long card and account numbers are masked first. The uploaded file is not stored. Statements that arrive by email stay in a private Supabase folder, still password protected, until they are unlocked.

## No duplicates

Uploads, typed entries and the daily check all look for an existing item first. A deposit is matched by bank and number, and a renewal updates it while the earlier term is kept in `past`. A bill is matched by company, amount and due date, a card by its number and month, an account by bank and number. Overlapping statements add only new entries, and repeated payments inside one statement are kept. Typing something similar asks whether to update it or keep both; the very same item can only be updated. Unique indexes in the database refuse a second copy as a last check. When a deposit list does not add up to its printed total, the app says so before saving.

A `proposals` row is a deposit change found in the email (`change`: add, renew, update or close). It is shown on the Home screen, and the deposit changes only when a person says yes.

On a deposit, `check` holds a question about whether it still runs and keeps it out of the totals, `closed` hides it so old emails cannot bring it back, and `withdrawn` is an amount taken out early.

## Saved statement passwords

Each member can save the passwords of their statements, and new statements then open by themselves when the app is opened. The browser encrypts the passwords (AES-GCM) with a key that is protected by the member's app password (PBKDF2-SHA-256, 600,000 rounds), so `family_money_vault` holds only scrambled text and nothing on the server can open a statement. The opened key stays in the browser's IndexedDB until sign-out. After a forgotten app password, a device that still holds the key carries the saved passwords over. On any other device they have to be typed again.

## Releasing a change

Raise the version number in `version.txt`, in `VERSION` in `app.js`, and in the `?v=` links in `index.html`. Open pages then refresh themselves.

## Files

| File | What it is |
|---|---|
| `index.html`, `app.js` | The screens |
| `read.js` | Reads bills, deposits and statements in the browser |
| `data.js` | Sign-in, saving, and calls to Supabase |
| `lib/` | supabase-js 2.121.0, pdf.js 4.10.38, SheetJS 0.18.5 |
| `supabase/` | Database setup and the two server functions |
