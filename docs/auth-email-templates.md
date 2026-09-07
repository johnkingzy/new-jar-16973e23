# Auth email templates (one-time setup)

The app asks for a **6-digit code**. Supabase only sends one if the auth email
template contains `{{ .Token }}`. The stock templates use `{{ .ConfirmationURL }}`
instead, which sends a bare link. That is exactly why the first email said
"verify your email" and the second said "log in with this link".

**Nothing is broken until you do this.** The emails currently carry a link, and
the app handles that: the link lands on `/auth/callback`, signs the user in, and
saves any jar they were mid-way through claiming. The code input simply has no
code to accept yet.

The two paths are also joined up now. The screen that asks for the code watches
for a session for that same address (`watchForSession` in `src/hooks/use-auth.ts`)
and carries straight on when one appears. So tapping the link in another tab
finishes whatever the user started — saving a jar, opening their jars — instead of
leaving a form waiting for six digits that were never sent. Nothing in the UI
promises a code without also offering the link.

## Two templates, not one

This is the part that's easy to miss. Which template fires depends on whether the
address already exists:

| Situation | Template that fires | Usual name |
| --- | --- | --- |
| Email has never been used | signup confirmation | **Confirm signup** |
| Email already has an account | magic link / OTP | **Magic link** |

`signInWithOtp({ shouldCreateUser: true })` hits the first one on a user's very
first attempt and the second one every time after. **Both** need `{{ .Token }}`,
or the flow works one time and then silently changes behaviour.

## This project is on Lovable Cloud

That changes where you go. Lovable Cloud provisions and abstracts the Supabase
project, so **there is no Supabase dashboard login for it** and you cannot mint a
Supabase Management API token (`sbp_...`) for it either. Ignore any advice that
starts with "open your Supabase dashboard".

Edit the templates here instead:

1. In the Lovable editor, open **More → Cloud → Emails** (paid plans).
2. Edit **Confirm signup** and **Magic link**.
3. In each, put the verification code front and centre and keep the link as a
   secondary "or just tap here" action. The reference markup is in
   [`supabase/templates/confirmation.html`](../supabase/templates/confirmation.html)
   and [`supabase/templates/magic_link.html`](../supabase/templates/magic_link.html).
4. Set both subjects to something like `{{ .Token }} is your Money Jar code`, so
   the code is visible from the notification shade without opening the email.

Lovable Cloud renders these as React Email components, so you can also ask
Lovable to point you at the template files and edit them as code.

**Check `{{ .Token }}` is actually available before going far.** Lovable Cloud's
editor is documented as customising copy, colours, layout and subject; whether it
exposes Supabase's raw template variables isn't confirmed. If `{{ .Token }}`
doesn't render a code, don't fight it — the link flow already works end to end
via `/auth/callback`, and the UI already tells users they can tap the link
instead. Keeping links is a perfectly good outcome.

Worth knowing about Lovable Cloud email:

- Paid workspaces include 50,000 transactional emails/month.
- Sending is capped at **100 emails/hour per workspace** — easy to hit while
  testing a login flow, and it looks identical to a broken app. Support can
  raise it.
- Unsubscribe links are appended automatically.

### If you ever move to your own Supabase project

Then the dashboard route applies: **Authentication → Email Templates**, edit both
templates, and add every `/auth/callback` origin to **Authentication → URL
Configuration → Redirect URLs**. Or script it:

```bash
export SUPABASE_ACCESS_TOKEN="sbp_..."   # supabase.com/dashboard/account/tokens
export PROJECT_REF="your-project-ref"

curl -X PATCH "https://api.supabase.com/v1/projects/$PROJECT_REF/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "$(jq -n \
    --arg magic "$(cat supabase/templates/magic_link.html)" \
    --arg confirm "$(cat supabase/templates/confirmation.html)" \
    '{
      mailer_subjects_magic_link: "{{ .Token }} is your Money Jar code",
      mailer_templates_magic_link_content: $magic,
      mailer_subjects_confirmation: "{{ .Token }} is your Money Jar code",
      mailer_templates_confirmation_content: $confirm
    }')"
```

## Why `supabase/config.toml` isn't enough

The `[auth]` blocks there only apply to `supabase start` and self-hosted
installs. Neither Lovable Cloud nor a hosted Supabase project reads them. They're
committed so local dev matches production and the intent is version-controlled.

## Good to know

- **Rate limit:** one code per address per 60 seconds. The UI counts this down
  instead of letting the request fail with a confusing error.
- **Expiry:** codes last 1 hour by default.
- **Code and link coexist fine.** Both derive from the same token; whichever is
  used first consumes it.
- **Link prefetching is a real failure mode.** Corporate scanners like Microsoft
  Defender Safe Links fetch URLs on delivery and can burn a magic link before the
  user ever clicks it, producing "Token has expired or is invalid". Codes are
  immune, which is the strongest argument for leading with one.
