# Email on Render's free plan (sending and receiving)

Render's free web services block outbound SMTP (ports 25, 465, 587), so Gmail SMTP times out and invitation / password-reset emails fail
with a 502. The server can send over HTTPS instead (Brevo's API, port 443), which is not blocked. Reading mail (IMAP, port 993) is not blocked.

## 1. Brevo (free, 300 emails a day)

1. Sign up at https://www.brevo.com.
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender**: your Gmail address. Open the confirmation email Brevo sends and confirm it.
3. **SMTP & API → API keys → Generate a new API key**. Copy it once (it is shown only once).

## 2. Render → chatbot-server → Environment

| Variable | Value |
|---|---|
| `BREVO_API_KEY` | the key from step 1.3 |
| `EMAIL_FROM` | `Vartiq <your-gmail-address>` (exactly the sender you verified) |
| `EMAIL_REPLY_TO` | optional, where answers to system emails should go (default: the sender) |
| `TRUST_PROXY` | see "Client IP" below |

`EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS` can stay or be removed: when `BREVO_API_KEY` is set the API is used. **Save, rebuild, and deploy.**
The Render log should then say `Email ready (Brevo API): sending as Vartiq <...>`. If it says `Email check failed`, the key is wrong.

## 3. What goes through the API

- Agent invitations, password-reset codes, demo-account codes (anything sent by `helper.sendEmail`), and campaign emails.
- Replies from the **Email inbox** (Settings → Inboxes → Email): they try the mailbox's own SMTP first; when that cannot connect (blocked port),
  the same reply is sent through the API, from the mailbox address, still threaded (`In-Reply-To` / `References`). That sender address must
  be verified in Brevo (step 1.2).
- Receiving: the inbox reads the mailbox over IMAP (port 993), which Render allows. A customer's answer to your email arrives in the mailbox and
  is added to the same conversation.

## 4. Check it works

1. Team → Add agent → **Create & Send Invitation**. The agent's email arrives with an "Accept the invitation" link.
2. Forgot password on the sign-in page: the 6-digit code arrives.
3. Reply to one of those emails: it lands in the sender mailbox (and in the Email inbox if that mailbox is connected).

If the invitation fails with "We could not send the email right now", look in the Render **Logs** for `[team] Could not email the invitation`
followed by the reason (`Brevo API 400: ...` usually means the sender is not verified in Brevo).

## 5. Client IP (rate limits and Activity log)

On Render the server sees a private `10.x` address instead of the visitor's address, so every visitor shares rate limits and the Activity log shows
useless IPs. After deploying, fail one sign-in from your own computer and open the Activity log. If the IP is not your public IP (whatismyip.com),
raise `TRUST_PROXY` (try `2`, then `3`) and repeat. Never set it higher than the real number of proxies: a visitor could then fake their address.

## 6. Delivery tips

- A message sent "from" a Gmail address through Brevo can land in spam. Sending from a domain you own (verified in Brevo with SPF / DKIM) fixes that.
- Gmail and other providers still apply their own limits; Brevo's free plan is 300 emails a day.
