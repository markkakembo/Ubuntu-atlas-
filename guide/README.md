# Guide server

This lets visitors who are not signed in to Claude ask the atlas questions. It is a small Cloudflare Worker that holds the API key. It is not deployed yet, and the site uses the free on-device national lookup while `GUIDE_URL` in `js/guide.js` is empty.

- The server fixes the instructions, tools, model and answer length. Visitors send only the conversation and what is on screen.
- The tools run in the visitor's browser on the atlas's own files. A visitor can therefore alter what their own guide sees, but nobody else's.
- Before each call it books the most that call could cost, and refuses once the day's or month's limit is reached. The limits are in `wrangler.jsonc`: $2 a day and $20 a month. Set a spending limit in the Claude Console too, as a second stop.
- Each visitor gets 20 calls a minute and 60 a day. One question uses two or three. Visitors are counted under a keyed hash that changes daily. Questions are not stored or logged here. Anthropic handles them under its own API terms.

`prompt.json` is generated from `js/ask.js`, and the browser tests fail if the two differ. After changing the instructions or tools, run `npm run build && npm run guide:prompt` and deploy the server again.

## Turning it on

You need a Cloudflare account and a Claude API key. Never commit the key.

```sh
npx wrangler deploy --config guide/wrangler.jsonc
npx wrangler secret put ANTHROPIC_API_KEY --config guide/wrangler.jsonc
```

Put the address it prints in `GUIDE_URL`, then publish the site.
