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

## Deploy

- **Docker:** `docker build -t insta-userinfo-api .`, then run it with `docker run --init --ipc=host -p 3000:3000 insta-userinfo-api`.
- **Render:** create a Blueprint from `render.yaml`. It uses the Dockerfile and `/health` check. The configured `standard` plan provides 2 GB RAM and is paid.
- **Vercel:** deploy the repository as a Node.js project. The endpoint is `/api/instagram/:username`; `vercel.json` configures its timeout and Chromium files.

## Request

```http
GET http://localhost:3000/api/instagram/aadish2809
```

Success responses use the requested shape. Profile fields Instagram does not expose are `null`. Profile lookup failures return JSON with `status: "false"` and a `message`.
