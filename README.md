# LanChat

LanChat is a browser-based messenger for devices on the same local network. It supports shared rooms, direct messages, typing indicators, live presence, and message history.

The React client, Express API, and Socket.IO endpoint are served from the same address. Socket.IO starts with HTTP polling and upgrades to WebSocket when available. MongoDB stores accounts and messages. Keep one LanChat server process per network since online presence lives in that process.

## Host on your Wi-Fi

1. Copy `server/.env.example` to `server/.env` for a new installation. For an existing installation, keep the current configuration and update any missing settings.
2. Set `MONGODB_URI` to a reachable MongoDB instance and set `JWT_SECRET` to a randomly generated secret. You can generate one with `openssl rand -hex 32`. Set `LAN_INVITE_CODE` with a random code from `openssl rand -hex 16` for invite signup. The alternative email signup uses SMTP or a verified Resend sender. The server accepts either local MongoDB or MongoDB Atlas.
3. Install dependencies, build the client, and start the server from the project root.

   ```sh
   npm --prefix server ci
   npm --prefix client ci
   npm --prefix client run build
   ./start-server.sh
   ```

4. Find the host's local IPv4 address in its Wi-Fi settings. Open `http://<host-ip>:3001` on the host and on other devices connected to the same LAN. If `PORT` is set, use that port. Keep the host awake and allow inbound access to that port on the LAN in its firewall.

Other devices open the host's LAN address. On a host with one IPv4 LAN interface, opening LanChat via `localhost` joins the same workspace. If the host has several LAN interfaces, set `LAN_INTERFACE` to the interface that localhost should join, for example `en0` on this Mac. Set `LAN_NETWORK_ID` to a stable value if you want to keep one workspace across interface or subnet changes. To keep existing room history, set it to the exact old network ID. The LAN workspace keeps its existing rooms and messages. Earlier `lan-127.0.0` and `net-…` workspace history stays under its original ID.

The Network panel displays the host’s current Wi-Fi name when the operating system exposes it. Set `LAN_NETWORK_NAME` to the Wi-Fi name when automatic detection is unavailable. The panel lists devices with an active, signed-in LanChat connection. Several tabs from one LAN address count as one device, and the same account can appear on multiple devices. A complete list of devices associated with the Wi-Fi needs the router's client list.

Chat access is based on the direct peer address and the host interface's IPv4 subnet. Devices on guest Wi-Fi with client isolation may be unable to reach one another. Use the host on a trusted LAN. For an ongoing installation where users enter real credentials, set `HTTPS_CERT_FILE` and `HTTPS_KEY_FILE` to the absolute paths of a certificate chain and private key trusted by your devices. Then open the HTTPS address that matches the certificate. Keep the application port private.

## Accounts

With `LAN_INVITE_CODE` set, people on the LAN create an account using the host’s invite code, name, phone number, and password. They can then return using the phone number and password. An account pending email verification can finish through **Create account** with the same phone number and password plus the invite code.

With `LAN_INVITE_CODE` empty, phone and password signup uses email verification. Configure one mail provider in `server/.env`:

- Resend with `RESEND_API_KEY` and a verified sender in `EMAIL_FROM`.
- SMTP with `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM`.

Google sign-in is optional. Copy `client/.env.example` to `client/.env`. Match its `REACT_APP_GOOGLE_CLIENT_ID` to `GOOGLE_CLIENT_ID` on the server and register the browser origin in Google Cloud before building. Google sign-in requires a supported origin such as HTTPS on a domain or HTTP on localhost for development. On a plain HTTP LAN address the app shows the phone and password flow.

## Development

Run `./start-server.sh` and `./start-client.sh` in separate terminals and open `http://localhost:3000`. The React development server proxies API and Socket.IO traffic to `http://127.0.0.1:3001`. Set `CLIENT_ORIGIN=http://localhost:3000` to allow a WebSocket upgrade from the development server. To run the development client against a separate API origin, export `REACT_APP_SERVER_URL` before running `./start-client.sh` and set `CLIENT_ORIGIN` to the development client origin. The production build uses its own origin.

## Render deployment with a Wi-Fi gateway

Render serves the public join page and hosts the chat backend. Each participant opens the workspace through a gateway running on the Wi-Fi. The gateway verifies the LAN connection for HTTP and WebSockets, and sends traffic to Render over HTTPS. Direct access to chat and signup endpoints on the public hostname requires the gateway's secret. Presence covers signed-in LanChat devices.

1. In Render, create a Blueprint from this repository and select `render.yaml`. Supply `LANCHAT_HOSTED_DB_URI` for an Atlas database user with access to `lanchat_hosted`, and `LANCHAT_LOCAL_URL` for the Wi-Fi gateway address, for example `http://192.168.1.20:3002`. Reserve that LAN address on the router. Add Render's outbound IP ranges to the Atlas project's IP access list.
2. Render generates the hosted invite code, session secret, and gateway key. Set `LAN_NETWORK_NAME` in Render if you want the hosted workspace to display your Wi-Fi name.
3. On the Wi-Fi host, set the following in `server/.env`. Use the same gateway URL and copy only the gateway key from the Render service's environment. Keep these values outside Git.

   ```dotenv
   LANCHAT_LOCAL_URL=http://192.168.1.20:3002
   LANCHAT_CLOUD_URL=https://your-service.onrender.com
   LANCHAT_GATEWAY_KEY=replace-with-render-gateway-key
   ```

4. On the Wi-Fi host, run `node server/gateway.js`. Open the Render URL and select **Open LanChat on Wi-Fi**. Use the hosted invite code for hosted accounts. The gateway can run alongside the standalone LAN server on a separate port.
5. For regular use, use an HTTPS gateway address with a certificate the devices trust. Set `HTTPS_CERT_FILE` and `HTTPS_KEY_FILE` on the gateway host. Keep the gateway on the local network and leave its port unforwarded.

The hosted workspace uses the separate `lanchat_hosted` database. Run one Render instance for the workspace because live presence is managed in that process.
