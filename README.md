# Family money

One place for a family's bills, fixed deposits, bank accounts and statements. Plain HTML, CSS and JavaScript with nothing to build. The page is on GitHub Pages and the data is in Supabase.

This repository holds no family data, passwords or secret keys. The Supabase address and publishable key in `data.js` are meant to be public: without a sign-in on the family list they open nothing.

## Set up

1. **Database:** run `supabase/schema.sql` once in the Supabase SQL Editor, and add each member's email as its first lines show.
2. **Functions:** deploy `supabase/functions/family-money-read` with JWT checking on and `family-money-mail` with JWT checking off.
3. **Sign-ins:** in Supabase open Authentication, URL Configuration, and add the app's address under Redirect URLs. Each member then opens the app, taps First time here and chooses a password. Only emails in `family_money_members` can see data. Supabase's built-in email reaches only people in the Supabase organization; for anyone else use Authentication, Users, Add user.
4. **Pages:** in GitHub open Settings, Pages, and deploy the `main` branch from `/ (root)`.
5. **Instant reading (optional, paid):** in Supabase open Edge Functions, Secrets, and add `ANTHROPIC_API_KEY`. Without it, documents wait in the app until the next daily check.

## How documents are read

Files are opened in the browser. HDFC deposit advices and HDFC and HSBC card statements are read right there. For anything else, long card and account numbers are masked, then the text goes to `family-money-read`, which asks Claude for the details. The uploaded file is not stored. Statements that arrive by email stay in a private Supabase folder, still password protected, until they are unlocked.

## No duplicates

Uploads, typed entries and the daily check all look for an existing item first. A deposit is matched by bank and number, and a renewal updates it while the earlier term is kept in `past`. A bill is matched by company, amount and due date, a card by its number and month, an account by bank and number. Overlapping statements add only new entries, and repeated payments inside one statement are kept. Typing something that already exists asks whether to update it or keep both.

On a deposit, `check` holds a question about whether it still runs and keeps it out of the totals, `closed` hides it so old emails cannot bring it back, and `withdrawn` is an amount taken out early.

## Saved statement passwords

Each member can save the passwords of their statements, and new statements then open by themselves when the app is opened. The browser encrypts the passwords (AES-GCM) with a key that is protected by the member's app password (PBKDF2-SHA-256, 600,000 rounds), so `family_money_vault` holds only scrambled text and nothing on the server can open a statement. The opened key stays in the browser's IndexedDB until sign-out. After a forgotten app password, a device that still holds the key carries the saved passwords over. On any other device they have to be typed again.

## Releasing a change

Raise the version number in `version.txt`, in `VERSION` in `app.js`, and in the `?v=` links in `index.html`. Open pages then refresh themselves.

## Files

| File | What it is |
|---|---|
| `index.html`, `app.js` | The screens |
| `data.js` | Sign-in, saving, and calls to Supabase |
| `lib/` | supabase-js 2.121.0, pdf.js 4.10.38, SheetJS 0.18.5 |
| `supabase/` | Database setup and the two server functions |
