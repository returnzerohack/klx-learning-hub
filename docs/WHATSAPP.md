# ReturnZero on WhatsApp

People can use the assistant from WhatsApp with the same role and scope as in the hub.

What they can do:

- **Ask questions.** "Who is at risk next month?" gets the same answer as in the app.
- **Ask for actions.** For example "assign C00043 to Ana Silva by 2027-03-31", "approve pending requests" or "remind my team". The assistant lists numbered actions. Nothing runs until the user replies **confirm 1**, **confirm 1,3** or **confirm all**, or taps **Confirm**. **cancel** drops them.
- **Send a CSV or Excel file** to get the same analysis as in the app.
- **"open compliance"** replies with a link to that screen.
- **help** lists examples. **unlink** disconnects the number.

## How a number gets linked

1. In the hub, the user opens **Settings → ReturnZero on WhatsApp → Link my WhatsApp**. The hub shows a code such as `LINK 482913` and a button that opens WhatsApp with the message ready.
2. The user sends that message to the business number. The code works once and expires after 15 minutes.
3. The number is now tied to that user **and role**. A manager who also has a Training session links each role separately.

Before every message, the session is checked again. If the person has left, has no direct reports any more or lost approver rights, the link stops working. Links, messages, file analyses and confirmed actions are all in the audit log with `channel: whatsapp`. Phone numbers are shown masked in the app.

## Server setup (Meta WhatsApp Business Cloud API)

1. In [Meta for Developers](https://developers.facebook.com/), create an app of type **Business** and add the **WhatsApp** product.
2. Under **WhatsApp → API Setup**, note:
   - the **Phone number ID**;
   - the business phone number;
   - a token: use a **permanent system-user token** with the `whatsapp_business_messaging` permission. The temporary token expires after 24 h.
3. Under **App settings → Basic**, copy the **App secret**.
4. Add these to the server's `.env` (see `backend/.env.example`):

   ```dotenv
   KLX_PUBLIC_URL=https://hub.example.com
   WHATSAPP_TOKEN=<permanent token>
   WHATSAPP_PHONE_NUMBER_ID=<phone number id>
   WHATSAPP_APP_SECRET=<app secret>
   WHATSAPP_VERIFY_TOKEN=<any random string you choose>
   WHATSAPP_DISPLAY_NUMBER=+351210000000
   ```

   Then restart: `docker compose up -d`.
5. Under **WhatsApp → Configuration → Webhook**:
   - Callback URL: `https://hub.example.com/api/whatsapp/webhook`. It must be public and use HTTPS. The web app forwards `/api/*` to the backend, so the hub's address works.
   - Verify token: the same `WHATSAPP_VERIFY_TOKEN`.
   - Click **Verify and save**, then subscribe to the **messages** field.
6. While the app is in development mode, add your test phone numbers under **API Setup → To**.

## Security notes

- Every webhook call must carry a valid `X-Hub-Signature-256` made with the app secret. Calls without it are refused with 401.
- WhatsApp retries deliveries. Message ids are remembered, so a retried "confirm" never runs an action twice.
- Uploaded files are read in memory and are not stored.
- WhatsApp messages leave your infrastructure through Meta. Check that this matches your data-protection rules before you enable it for real employee data.
