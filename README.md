# LAN Chat v2

Chat with people on your WiFi — rooms, direct messages, Google sign-in, real
email verification, and a cloud database. No terminal OTPs, no local JSON file.

## What changed from v1

1. **Google Sign-In** — one-tap sign in/up alongside phone+password. New
   Google users are asked for a phone number once, then they're in.
2. **Real email** — verification codes go to the person's actual inbox via
   Resend or SMTP (Gmail App Password). Nothing is printed to the terminal
   anymore.
3. **True per-WiFi isolation + DMs** — rooms, messages, and "who's online"
   are now scoped per network (see below), and you can DM anyone currently
   on your network, not just chat in rooms.
4. **Cloud database** — MongoDB Atlas (free M0 tier) instead of a local
   `lowdb` JSON file, so the server can run anywhere.
5. **Polish** — Framer Motion animations on login, room switches, sending
   messages, and logout; a proper divider/Google-button layout; live typing
   indicators for DMs too.

## Important architecture note: how "same WiFi" is now detected

The old version only worked if *you* ran the Node server on a laptop
plugged into the office/home WiFi — it checked whether each device's
*private* IP (192.168.x.x, etc.) was in range, and only ever compared IPs
against each other on that one physical network. That's also why v1 leaked
messages across networks: nothing was actually scoping rooms/messages by
which network people were on — every device that could reach the server at
all shared the same rooms.

Now that the data lives in the cloud, the server can run from anywhere, and
devices reach it over the internet instead of the local subnet. So "same
WiFi" is now detected differently:

- Every device connected to the same router shares that router's one
  **public IP address** (that's just how home/office WiFi + NAT works).
  We use that public IP as the `networkId` — rooms, messages, and the
  "who's online" list are all scoped to it.
- If you *do* still self-host on a real local network with private IPs,
  we fall back to grouping by subnet (first 3 octets), so local dev/testing
  behaves the same as before.

This means: your **account** is yours forever (phone/email login works from
anywhere), but the **rooms, messages, and contact list you see are tied to
whichever WiFi you're currently on**. Move to a different WiFi and you'll
see that network's rooms — which is exactly the "only chat with people on
this WiFi" behavior that was asked for, just made compatible with a shared
cloud backend. See `server/middleware/network.js` for the implementation.

## Stack

- **Backend**: Node.js + Express + Socket.IO + Mongoose (MongoDB Atlas)
- **Frontend**: React + Framer Motion
- **Auth**: Phone + password, or Google Sign-In, both requiring a
  verified email (via OTP for phone signup; Google already verifies it)

## Setup

### 1. MongoDB Atlas (free)
1. Sign up at https://www.mongodb.com/cloud/atlas/register
2. Create a free **M0** cluster
3. **Database Access** → add a database user + password
4. **Network Access** → allow `0.0.0.0/0` (the server may run from
   anywhere, or behind a home WiFi with a changing IP)
5. Copy the connection string (Drivers → Node.js)

### 2. Email — pick ONE
- **Resend** (easiest): sign up at https://resend.com → API Keys → create
  one → put it in `RESEND_API_KEY`
- **Gmail SMTP**: turn on 2FA, create an App Password at
  https://myaccount.google.com/apppasswords, use your Gmail address as
  `SMTP_USER` and the App Password as `SMTP_PASS`

### 3. Google Sign-In
1. https://console.cloud.google.com/apis/credentials
2. Create Credentials → OAuth client ID → Web application
3. Add your frontend URL (e.g. `http://localhost:3000`) under
   **Authorized JavaScript origins**
4. Copy the Client ID into **both** `server/.env` (`GOOGLE_CLIENT_ID`) and
   `client/.env` (`REACT_APP_GOOGLE_CLIENT_ID`) — they must match

### 4. Configure and run

```bash
# Server
cd server
cp .env.example .env    # fill in MONGODB_URI, email, Google Client ID, JWT_SECRET
npm install
node index.js

# Client (new terminal)
cd client
cp .env.example .env    # fill in REACT_APP_GOOGLE_CLIENT_ID
npm install
npm start
```

Open `http://localhost:3000`. Anyone else on the same WiFi who opens the
same URL (or your deployed URL) will land in the same rooms and can DM you.

## Deploying so it works for real WiFi networks

For the public-IP based network detection to matter, the server needs to be
reachable over the internet (e.g. Render, Railway, Fly.io, a small VPS) —
otherwise everyone testing from `localhost` looks like the same "network"
anyway, which is fine for local development. Point the client's
`REACT_APP_SERVER_URL` (or just serve the React build from the same Express
app) at your deployed backend URL.

## Feature tour

- **Rooms** — General/Random auto-created per network, plus custom rooms
- **Direct Messages** — tap anyone currently online on your network to DM
  them; conversations persist and reopen with history
- **Typing indicators** — in both rooms and DMs
- **Presence** — live online/offline per network, per room
- **Animations** — smooth transitions for login success, switching rooms,
  sending messages, and logging out

## Ideas for what to add next
- Push notifications (web push) for new DMs when the tab isn't focused
- Image/file sharing (S3 or Cloudinary free tier)
- Message reactions & read receipts
- "Nearby networks" merge — if two Wi-Fi routers are on the same building,
  let an admin manually link their networkIds together
- Rate limiting on OTP requests/login attempts (helpful against abuse)
- Admin/moderator role for rooms (mute, kick, delete messages)
