# Instagram userinfo API

Small Node.js API that reads profile data visible on Instagram's public profile page using a headless Chromium browser. It does not log in, access private posts, or bypass Instagram controls. Instagram may withhold fields or block requests, and its page format can change.

## Run

Requires Node.js 24 or newer and Playwright's Chromium browser.

```sh
npm install
npx playwright install chromium
npm start
```

Set `PORT` to change the default port (`3000`).
The default API key is `Yutabots`. Set `YUTABOTS_API_KEY` locally or in your hosting provider's environment settings to override it.

## Deploy

- **Docker:** `docker build -t insta-userinfo-api .`, then run it with `docker run --init --ipc=host -p 3000:3000 insta-userinfo-api`.
- **Render:** create a Blueprint from `render.yaml`. It uses the Dockerfile and `/health` check. The configured `standard` plan provides 2 GB RAM and is paid.

## Request

Open this URL in a browser, replacing the username as needed:

```text
http://localhost:3000/api?key=Yutabots&action=instagram&username=techmasterco
```

The `/api/instagram/:username` route is also available with the API key in the `x-api-key` header. Query-string keys can appear in browser history and server logs.

Success responses use the requested shape. Profile fields Instagram does not expose are `null`. Profile lookup failures return JSON with `status: "false"` and a `message`.
