// Checks a real mailbox with the same code the Email inbox uses (helpers/mailbox.js): IMAP sign-in, SMTP sign-in, how many
// mails are waiting, and optionally sends a test mail. Nothing is saved or changed in the mailbox or the database.
//
// Run from chatbot-server (PowerShell example, Gmail with an app password):
//   $env:MAIL_ADDRESS='you@gmail.com'; $env:MAIL_PASSWORD='your app password'
//   $env:IMAP_HOST='imap.gmail.com'; $env:SMTP_HOST='smtp.gmail.com'
//   node scripts/checkMailbox.js            # sign-in checks + reads the newest mail count
//   node scripts/checkMailbox.js --send     # also sends a test mail to the same address
// Optional: MAIL_USER (login if different), IMAP_PORT (993), SMTP_PORT (465), IMAP_SECURE / SMTP_SECURE ('false' for 143 / 587).
// Outlook: IMAP_HOST=outlook.office365.com, SMTP_HOST=smtp.office365.com, SMTP_PORT=587, SMTP_SECURE=false.
process.env.MONGO_URI ??= 'mongodb://unused/unused'
process.env.JWT_SECRET ??= 'x'.repeat(40)

const { mailbox } = await import('../helpers/mailbox.js')

const env = process.env
const need = ['MAIL_ADDRESS', 'MAIL_PASSWORD', 'IMAP_HOST', 'SMTP_HOST'].filter((name) => !env[name])
if (need.length) {
  console.error(`Missing environment variables: ${need.join(', ')}`)
  process.exit(1)
}

const config = {
  address: env.MAIL_ADDRESS,
  user: env.MAIL_USER || env.MAIL_ADDRESS,
  password: env.MAIL_PASSWORD,
  imapHost: env.IMAP_HOST,
  imapPort: Number(env.IMAP_PORT || 993),
  imapSecure: env.IMAP_SECURE !== 'false',
  smtpHost: env.SMTP_HOST,
  smtpPort: Number(env.SMTP_PORT || 465),
  smtpSecure: env.SMTP_SECURE !== 'false',
}

try {
  const { uidValidity, lastUid } = await mailbox.verify(config)
  console.log(`OK  IMAP + SMTP sign-in work (uidValidity ${uidValidity}, newest uid ${lastUid})`)

  // Read the last few mails without touching them, as the poller would after connecting.
  const found = await mailbox.fetchNew(config, { uidValidity, lastUid: Math.max(0, lastUid - 3) })
  console.log(`OK  read ${found.mails.length} mail(s):`)
  for (const mail of found.mails) console.log(`    uid ${mail.uid}  ${mail.from}  "${mail.subject}"  auto=${Boolean(mail.automatic)}`)

  if (process.argv.includes('--send')) {
    const id = await mailbox.send(config, {
      to: config.address,
      subject: 'Vartiq email test',
      text: 'If you can read this, replies from the Email inbox will be delivered.',
      messageId: `<vartiq-test-${Date.now()}@${config.address.split('@')[1]}>`,
    })
    console.log(`OK  test mail sent (${id}); check the inbox of ${config.address}`)
  }
} catch (error) {
  console.error(`FAILED at ${error.stage ?? 'unknown'} step: ${error.message}`)
  process.exitCode = 1
}
