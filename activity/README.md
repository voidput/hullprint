# Hullprint Party (Discord Activity)

Multiplayer ship ID inside a Discord voice channel: everyone sees the same contact, and faster correct answers score more,
with a ⚡ bonus for the first correct answer. Uses the same ship renders and data as the web game (`../site`, symlinked into `client/public`).

- `client/`: Vite and vanilla JS. Embedded App SDK auth inside Discord; `?dev=Name&room=x` joins without Discord for local tests.
- `server/`: Express (`POST /api/token` OAuth exchange, production static files) and WebSocket rooms on `/ws`, one per `instanceId`.
  The server plans every round from a seed and keeps the answers; clients only get the image and the options.

## Local (browser only)
```bash
npm install
ALLOW_DEV=1 npm run dev        # Vite :5173 + server :3001
# open http://localhost:5173/?dev=Alice&room=test and ?dev=Bob&room=test in two tabs
```

## In Discord
1. Developer Portal: new app. Turn on **Activities → Settings → Enable Activities**, add the redirect `https://127.0.0.1` under OAuth2, and enable both install types under Installation.
2. `cp .env.example .env` and fill in `VITE_DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET`; or keep the secret in 1Password and mount the `.env` from there. Never commit `.env`.
3. `TUNNEL=1 npm run dev`, then `cloudflared tunnel --url http://localhost:5173`.
4. **Activities → URL Mappings**: set `/` to `<tunnel>.trycloudflare.com`, with no protocol.
5. Join a voice channel, open the Activities shelf, then pick the app.

Production: `npm run build && npm start` (serves `dist/`, `/api`, and `/ws` on one port), behind a public HTTPS host mapped at `/`.
