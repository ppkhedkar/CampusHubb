# CampusHub

A web app for college clubs and events. Students browse clubs and events, club admins run a club, and super admins approve clubs and events.

It is a static page (`index.html` and `app.js`) backed by a [Supabase](https://supabase.com) project. There is no build step.

## Set up from scratch

You need a Supabase account, a copy of this repository, and any static web server.

### 1. Create the Supabase project

In the [Supabase dashboard](https://supabase.com/dashboard), create a **new, empty** project. Keep the database password in a password manager. CampusHub never needs it, so do not put it in this repository.

### 2. Run `schema.sql`

1. Open **SQL Editor** in the project and start a new query.
2. Paste the whole of [`schema.sql`](schema.sql) and run it **once**.

Do this before anyone signs up. The script adds the trigger that creates a profile for each new account, so an account made earlier has no profile and cannot use the app.

The script is not safe to repeat. A second run stops with `relation "profiles" already exists`.

### 3. Connect the app

1. In the project, open the **Connect** dialog and copy the project URL and the **publishable** key (`sb_publishable_...`). All keys are also listed under **Settings > API Keys**.
2. Replace both values at the top of `app.js`. The values already there belong to an existing project, so change them both:

   ```js
   const SUPABASE_URL = "https://YOUR-PROJECT.supabase.co";
   const SUPABASE_KEY = "sb_publishable_...";
   ```

The publishable key is meant to be visible in the browser. Access is limited by the grants and row level security policies in `schema.sql`.

> **Never** put a secret key (`sb_secret_...`) or a legacy `service_role` key in `app.js` or in this repository. Those keys bypass row level security.

### 4. Set the site address and check email

Run the app locally from the repository folder:

```sh
python3 -m http.server 3000
```

It opens at <http://localhost:3000>. For a hosted copy, such as GitHub Pages, use its address instead.

In the Supabase dashboard, open **Authentication > URL Configuration** and set **Site URL** to the address where you open the app. Links in confirmation emails go there.

Add the same address under **Redirect URLs**, including the final slash, so that password reset links can return to the app. For GitHub Pages it is normally `https://ppkhedkar.github.io/CampusHubb/`; for a local copy, `http://localhost:3000/`.

New hosted projects require email confirmation, and Supabase's built-in email service has [limits](https://supabase.com/docs/guides/auth/auth-smtp): it only delivers to members of your Supabase organization, and only a few messages per hour. That is enough for the first super admin if you sign up with an address that belongs to your organization. Set up custom SMTP before you invite students, or they will not receive confirmation or password reset emails.

Leave email confirmation on. Without it, anyone can register an address they do not own.

### 5. Create the first super admin

Every new account is a student, and the app has no way to change a role. This is deliberate: signed-in users have no permission to update the `role` column. The first super admin is promoted by hand, by someone with access to the Supabase project.

1. **Create the account.** Open the app, leave **Log in as** on **Student**, fill in your name, email and a strong password, and choose **Create account**. Open the link in the confirmation email.
2. **Promote it.** In the Supabase **SQL Editor**, replace the email address below and run:

   ```sql
   update public.profiles p
   set role = 'super_admin'
   from auth.users u
   where u.id = p.id
     and u.email = lower('you@example.edu')
     and u.email_confirmed_at is not null
   returning u.email, p.full_name, p.role;
   ```

3. **Check the result.** It must show exactly one row, with your email and `super_admin`. If it shows no rows, nothing changed; see [Troubleshooting](#troubleshooting).
4. **Log in.** In the app, log out if you are logged in, set **Log in as** to **Super Admin**, and log in. You should land on the **Admin** tab under the heading **Approvals**. On a new project it says "Nothing waiting."

To test the whole path, request a club from another account using **Log in as: Club Admin**, then approve it from the **Admin** tab.

## Manage super admins

Promote further super admins with the same query. Only promote people you know, and use the exact address they signed up with.

List the current super admins:

```sql
select u.email, p.full_name
from public.profiles p
join auth.users u on u.id = p.id
where p.role = 'super_admin';
```

Remove the role from someone:

```sql
update public.profiles p
set role = 'student'
from auth.users u
where u.id = p.id
  and u.email = lower('person@example.edu')
returning u.email, p.role;
```

Do not add a "make me admin" button, a sign-up option, or a grant on `profiles.role` to the app. Any of these would let a student take over approvals.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| The promotion query returns no rows | Check the spelling of the email. Under **Authentication > Users**, check that the account exists and is confirmed. If the account was created before `schema.sql` ran, delete that user and sign up again. |
| "This account is not a super admin." | The account is still a student, or you promoted a different one. Run the list query above. |
| "Email address not authorized" | The built-in email service only sends to members of your Supabase organization. Use such an address, or set up custom SMTP. |
| The confirmation link opens the wrong page | Correct **Site URL** (step 4). The address may already be confirmed, so try logging in. |
| A password reset link does not return to the app | Add the app's address under **Redirect URLs** (step 4), then request a new link. |
| "Invalid API key", or a network error | Check that both values in `app.js` come from the same project. |
