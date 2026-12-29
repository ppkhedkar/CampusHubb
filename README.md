# CampusHubb

## Password reset setup (Supabase dashboard)

1. **Authentication > URL Configuration**: set the Site URL to the address where the app is hosted, and add the same address under Redirect URLs. For GitHub Pages this is normally `https://ppkhedkar.github.io/CampusHubb/`, including the final slash.
2. **Custom SMTP**: Supabase's built-in email service only delivers to members of your Supabase project team, and only a few emails per hour. Connect your own SMTP server so that students receive reset emails.
