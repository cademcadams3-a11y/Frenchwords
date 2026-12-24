# Sign-in email for French 1000 Speed: options and setup

**Status:** waiting on the owner's decision. Until then, sign-in uses Supabase's built-in email and a copy-and-paste key (see CHANGELOG). This doc lays out what's needed to replace that with a proper email service.

Prices and limits below are as I understand them in December 2026. Check each provider's pricing page before signing up: they change.

## Why a real email service is needed

Supabase's built-in email is meant for trying things out:

- **Who it reaches:** it only sends to people on your Supabase team, so other players can't sign in at all.
- **How many:** about 2 emails an hour, for the whole project.
- **What it says:** its templates can't be edited, so it sends a link, not a code. On iPhone a link is awkward: it opens Safari, not the Home Screen app, and pressing and holding it previews it, which uses it up. That's why the game has the key workaround.

With your own email service (SMTP), Supabase lets you:

- edit the template to show a **6-digit code**, so players just type the code into the game;
- raise the hourly limit;
- send to anyone.

## Option 1: Resend (recommended)

- **Free tier:** 3,000 emails a month, 100 a day. That covers about 100 sign-ins a day, which is plenty for testing with friends and an early launch.
- **Paid:** about $20 a month for 50,000 emails.
- **Why this one:** simple setup, made for apps, and good delivery (emails don't land in spam once the domain is verified).
- **Without a domain:** it can only send to the email you signed up with, from `onboarding@resend.dev`. That's fine for you alone.

## Other options

| Service | Free tier | Notes |
|---|---|---|
| Brevo | About 300 emails a day | Generous free tier; adds its branding to emails on the free plan. |
| Postmark | 100 a month (test only) | Excellent delivery; paid from about $15 a month. |
| Amazon SES | Very cheap (about $0.10 per 1,000) | Cheapest at scale, but the most setup: you have to apply to leave its "sandbox" before it sends to anyone. |

## The domain question (owner's decision)

To email players, you need a domain you own, e.g. `french1000.app`, so emails come from `hello@french1000.app`.

- **Cost:** about $10–20 a year, through a registrar such as Cloudflare Registrar, Porkbun or Namecheap. `.app` and `.com` are typical.
- **Setup:** the email service gives you 3–4 DNS records to add at the registrar. These are SPF, DKIM and usually DMARC, and they prove the emails really come from you. It takes about 15 minutes, plus up to a few hours to take effect.
- **Bonus, also your decision:** the same domain could later host the game itself (`play.french1000.app` instead of the github.io address). CLAUDE.md lists hosting and domains as owner decisions, so it's here only as a possibility.

## Setup steps (once decided): about 30 minutes, mostly in dashboards

You do these yourself; none of them need me. **Never paste the Resend API key into chat or the repo**: it goes only into Supabase's SMTP form.

1. **Resend:** sign up at resend.com.
   - If you have a domain: go to **Domains → Add domain**, add the DNS records it shows at your registrar, and wait for "Verified".
2. **Resend:** go to **API Keys → Create API key** with "Sending access" only. Copy it.
3. **Supabase:** go to **Authentication → Emails → SMTP Settings** and turn on **Enable custom SMTP**:
   - **Host:** `smtp.resend.com`
   - **Port:** `465`
   - **Username:** `resend`
   - **Password:** the API key from step 2
   - **Sender email:** `hello@yourdomain` (or `onboarding@resend.dev` without a domain)
   - **Sender name:** `French 1000 Speed`
4. **Supabase: rate limit.** Go to **Authentication → Rate Limits** and raise "emails sent per hour" to, say, 30.
5. **Supabase: templates.** Under **Authentication → Emails → Templates**, edit both **Magic Link** and **Confirm signup**:
   - **Subject:** `Your French 1000 Speed code`
   - **Body:** `<h2>Your sign-in code</h2><p style="font-size:28px;letter-spacing:4px"><b>{{ .Token }}</b></p><p>Type it in the game. It expires in 1 hour.</p>`
6. **Tell me.** I'll switch the game's wording back to "we'll email you a code". The code path is already built and tested. I'll keep the key method working as a fallback.

## Decisions for the owner

1. **Email service:** Resend, or another?
2. **Domain:** buy one now (which name?), or use Resend without a domain for now (only you can sign in)?
3. **Later:** host the game on that domain too, or keep github.io?
