# Agent Management & Authentication — Prompt Pack (Vartiq / chatbot-ai)

Ye 17 prompts tumhare **asli code** (chatbot-server + chatbot-react, 5 Nov 2026) padh kar likhe gaye hain — generic nahi.
Har file = ek step. Files ka number = chalane ka order.

---

## Sabse pehle — uncomfortable sach

1. **Doc ka ~40% kaam already bana hua hai.** Invite link (SHA-256 hash, 7 din expiry, one-time), pending status, bcrypt, reset code,
   deactivate + socket disconnect, role guards — sab already hai, aur unke tests bhi hain. Agar AI tool ko "poora system banao" bologe,
   to wo kaam karne wala code tod dega. Isliye prompts 05, 06, 07, 16 **verify-only** hain.
2. **Asli naya kaam = refresh token + sessions (09–13) aur reactivate (14).** Abhi ek hi JWT 7 din ka hai. Logout sirf cookie hatata hai.
3. **Sabse risky jagah: Step 09 ke baad socket.** Server abhi socket ko JWT expiry par band karta hai, aur client `io server disconnect`
   ko "logout" maanta hai. Access token 15 min ka hua → **har 15 min auto-logout**. Isliye:
   - Step 09 se Step 12 tak local `.env` me `JWT_ACCESS_EXPIRES_IN=1d` rakho.
   - Step 11 (socket ko session se bandhna) + Step 12 (frontend silent refresh) dono hone ke baad hi 15m karo.

---

## Audit: Doc vs current code

| Doc § | Requirement | Abhi code me | Baaki kaam | Prompt |
|---|---|---|---|---|
| 1 | Existing check | — | baseline tests + branch | 01 |
| 2 | Agent DB fields | User model me sab hai: name, email (unique, lowercase), countryCallingCode, mobileNumber, maxActiveConversations, password (select:false, pending me null), status, timestamps, lastLoginAt, inviteTokenHash, inviteExpiresAt ✅ | Sessions collection ❌ | 02 |
| 4 | Create backend | admin-only ✅, 409 duplicate ✅, pending ✅, email fail → account delete ✅. **Lekin `password` bhejo to seedha active agent ban jata hai ❌** | API se admin-password path hatana | 03 |
| 3 | Add Agent form | "Set a password" option + password/confirm fields abhi bhi hain ❌; button "Create" | hatao, button "Create & Send Invitation" | 04 |
| 5 | Invitation email | sab ✅ (resend = `POST /team/agents/:id/send-code`) | sirf missing tests | 05 |
| 6 | Set password page | `/accept-invitation` — email OTP → password + confirm + rules ✅ | verify + success redirect | 06 |
| 7 | Password security | bcrypt, select:false, HMAC reset code, `passwordChangedAt` ✅ | 72-byte bcrypt limit | 07 |
| 8 | Agent login | `/v1/auth/admin/login` (admin+agent), pending 401, inactive 403, IP rate limit, lastLoginAt ✅ | per-email failed-login limit | 08 |
| 9 | Access token | 1 JWT, 7 din, cookie `chatbot_session`; har request par DB status check ✅ | 15 min + session id (`sid`) | 09 |
| 10 | Refresh token | ❌ nahi hai | endpoint + rotation + reuse detection + frontend | 10, 12 |
| 11 | Logout / sessions | logout sirf cookie clear ❌; multi-device ❌ | session revoke, admin sessions API | 11, 13 |
| 12 | Activate / deactivate | Deactivate ✅ (socket bhi band) ; **Reactivate ❌** | activate endpoint, sessions revoke | 14 |
| 13 | Agent table | Name, Email, Status, Availability, Created; actions View/Edit/Deactivate/Delete | Phone, Invitation status, Last login, status-wise actions, Activate, Resend | 15 |
| 14 | Role-based | `authorize(permission)` + `AdminOnly/StaffOnly` guards ✅ | naye routes ke tests | 16 |
| 15–17 | QA | 50+ server test files ✅ | final pass | 17 |

---

## Order (isi order me chalao)

| # | File | Doc § | Kis repo me | Type |
|---|---|---|---|---|
| 01 | 01-baseline-audit.md | §1 | dono | sirf check, code change nahi |
| 02 | 02-session-model.md | §2 | server | naya model |
| 03 | 03-agent-create-backend.md | §4 | server | change |
| 04 | 04-add-agent-form.md | §3 | client | change |
| 05 | 05-invitation-email-verify.md | §5 | server | verify + tests |
| 06 | 06-password-setup-page-verify.md | §6 | client (+server check) | verify + chhote fixes |
| 07 | 07-password-security.md | §7 | dono | verify + 72-byte fix |
| 08 | 08-agent-login.md | §8 | server (+1 line client) | change |
| 09 | 09-session-access-token.md | §9 | server | **bada change** |
| 10 | 10-refresh-token-endpoint.md | §10 | server | **bada change** |
| 11 | 11-socket-session-binding.md | §11 | server | change |
| 12 | 12-frontend-silent-refresh.md | §10 | client | **bada change** |
| 13 | 13-logout-and-sessions.md | §11 | dono | change |
| 14 | 14-activate-deactivate.md | §12 | server | change |
| 15 | 15-agent-management-table.md | §13 | dono | change |
| 16 | 16-role-based-access.md | §14 | dono | verify + tests |
| 17 | 17-final-qa-regression.md | §15–17 | dono | final pass |

Note: Doc me §3 (form) pehle hai, lekin yahan §4 (backend) pehle hai. Wajah: form ko test karne ke liye API pehle sahi honi chahiye.

---

## Har prompt kaise chalana hai

1. Har step ke liye AI tool (Cursor / Claude Code) me **naya chat** kholo. Purani chat ka context galat assumptions laata hai.
2. `===== PROMPT START =====` se `===== PROMPT END =====` tak copy karke paste karo.
3. AI pehle files ki list dega, phir diff dega. **Diff padho** — khaas kar ye dekho ki koi aisi file na badli ho jo prompt me nahi thi.
4. Tests green hone chahiye (AI summary paste karega). Red hai → usi chat me fix karwao, aage mat badho.
5. File ke neeche "Tumhara manual check" karo.
6. Commit karo (message har file me diya hai). Phir next file.

Branch: dono repos me `feature/agent-auth` (Step 01 banayega). chatbot-server aur chatbot-react alag git repos hain.

---

## Decisions jo maine default liye hain (galat lage to batao, prompt badal dunga)

1. **Admin password set nahi karega — create aur edit dono me.** Doc kehta hai "Admin ko manually agent password create karne ka option nahi dena".
   Edit me bhi password set karna wahi cheez hai. Active agent ko help chahiye → "Send password reset code" (already bana hai).
2. **Email fail → account delete (existing behaviour) rakha.** Pichli baar maine "rollback mat karo" bola tha. Wo naye code ka assumption tha.
   Yahan rollback already bana hai aur tested hai; badalna extra kaam + risk hai. Form khula rehta hai, to admin ko dobara type nahi karna.
3. **Invite link par email OTP verify rakha** (existing). Doc se zyada strict hai, nuksaan nahi.
4. **`tokenVersion` field nahi banaya.** Har access token me `sid` hoga aur har request par session check hoga. Session revoke = token turant
   dead, aur reactivate ke baad bhi purana token dead hi rahega. Ek hi mechanism, kam bugs.
5. **Refresh expiry 7 din absolute** (login se). Rotation par extend nahi hota → agent ko hafte me ek baar login.
6. **Pending agent ko Deactivate nahi kar sakte** — sirf Resend / Edit / Delete. Doc ke §12-A ke hisaab se.
7. **Agent ka alag login endpoint nahi** — `/auth/admin/login` role allow-list ke saath; agent ka alag page already hai.
8. **Delete = hard delete** (existing): open conversations queue me wapas, resolved me naam history me rehta hai.
