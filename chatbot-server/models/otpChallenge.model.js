// OtpChallenge model ("otpchallenges" collection): the one live one-time code a person has been sent to verify an email address
// or a mobile number. Only an HMAC hash of the code is kept (never the code), together with the exact address / number it was sent to,
// so a code stops working when that address or number is changed. One row per person and channel; sending again replaces it. A row
// disappears when it is used, when too many wrong codes were tried, and on its own at `expiresAt` (TTL index).
// Imported by services/otpService.js.
import mongoose from 'mongoose'

/**
 * Schema for one pending verification code.
 * Used in: this file (OtpChallenge model below).
 */
const OtpChallengeSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // Which proof this code gives: 'email' (emailVerified) or 'phone' (phoneVerified). Email and phone codes are generated apart.
    channel: { type: String, enum: ['email', 'phone'], required: true },
    // The address / E.164 number the code was sent to when it was issued (also part of the hash).
    target: { type: String, required: true },
    // HMAC-SHA256 of the code, keyed with a server secret and bound to user, channel and target.
    codeHash: { type: String, required: true },
    // Wrong codes so far; the row is deleted when it reaches constant.otp.maxAttempts.
    attempts: { type: Number, default: 0 },
    // When the code was sent: the resend cooldown counts from here.
    sentAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)

// The row goes away at `expiresAt`.
OtpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })
// One live code per person and channel. This is also what makes the resend cooldown race-proof (services/otpService.js issue).
OtpChallengeSchema.index({ user: 1, channel: 1 }, { unique: true })

// Used in: services/otpService.js.
const OtpChallenge = mongoose.model('OtpChallenge', OtpChallengeSchema)

export default OtpChallenge
