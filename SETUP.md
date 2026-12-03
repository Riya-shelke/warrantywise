# Setup (about 20 minutes)

## 1. Supabase (login and database)
1. Create a free project at supabase.com.
2. SQL Editor -> New query -> paste all of `schema.sql` -> Run.
3. Authentication -> Sign In / Providers -> Email: turn OFF "Confirm email".
4. Copy the Project URL and the anon (publishable) key into `js/config.js`.

## 2. EmailJS (email reminder)
1. Create a free account at emailjs.com.
2. Email Services -> add Gmail. Copy the Service ID.
3. Email Templates -> new template:
   - To Email: {{to_email}}
   - Subject: WarrantyWise reminders
   - Body: Hi {{to_name}}, then a new line with {{message}}
   Copy the Template ID.
4. Account -> copy the Public Key.
5. Put all three into `js/config.js`.

## 3. Deploy
Push the files to the same GitHub repo Vercel uses, or run `npx vercel --prod` in this folder.

## 4. Check on the live site
Register -> Load sample data -> see rows in Supabase Table Editor (`products`, `profiles`)
and the user under Authentication -> "Email me reminders" -> check inbox and spam
-> Log out -> log in again -> repeat on your phone.

Note: data saved earlier in the browser is not moved automatically. Use Backup on the old
site before deploying, then Restore after logging in.
