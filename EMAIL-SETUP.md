# Email setup (Resend + Vercel)

The website's forms are emailed by `api/send.js`, a Vercel function that uses Resend.

| Form | Email subject |
|---|---|
| Apply page | New application: *Name* – *Position* (application PDF + resume attached) |
| Get Started pop-up | New enquiry: *Name* – *Service* |
| Request training pop-up | Training request: *Training* – *Name* |
| About Us → Send us a message | New message: *Subject* – *Name* |

Pressing **Reply** on any of these emails replies to the person who filled in the form.

## 1. Client: create the Resend account

1. Sign up at https://resend.com **using the Gmail address that should receive the forms**.
   (Until a domain is added, Resend can only deliver to the account's own email address.)
2. Go to **API Keys → Create API Key**, permission **Sending access**, and copy the key (starts with `re_`).

## 2. Add the settings in Vercel

Vercel → the project → **Settings → Environment Variables**. Add each for **Production** (and Preview if wanted):

| Name | Value |
|---|---|
| `RESEND_API_KEY` | the key from step 1 |
| `MAIL_TO` | the client's Gmail address (the one used to sign up to Resend) |
| `MAIL_FROM` | `Hope Beyond Care <onboarding@resend.dev>` |

Never put the API key in the code or commit it to GitHub.

## 3. Redeploy

Settings only apply to new deployments: Vercel → **Deployments** → latest → **⋯ → Redeploy**
(or push any change to GitHub).

## 4. Test

On the live site, send the Get Started form and a test application. Check the Gmail inbox,
and the **Spam** and **Promotions** tabs. Mark the first email **Not spam** so later ones land in the inbox.

If nothing arrives: Vercel → project → **Logs**, look for lines starting with `send:`.
Resend's dashboard (**Emails** / **Logs**) also shows every attempt.

## Later: when the client has a domain

1. In Resend: **Domains → Add Domain**, then add the DNS records it shows (at the domain registrar, or in Vercel if the domain is bought there). Wait until it shows **Verified**.
2. In Vercel, change `MAIL_FROM` to e.g. `Hope Beyond Care <applications@clientdomain.com>`.
   `MAIL_TO` can now be any address, or several separated by commas.
3. Redeploy. No code changes needed.

## Limits

- Resumes: up to 3 MB (Vercel allows about 4.5 MB per request).
- Resend free plan: check https://resend.com/pricing for current monthly and daily limits.
- A hidden "spam trap" field quietly discards most bot submissions.
