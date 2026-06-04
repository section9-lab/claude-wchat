# OpenClaw Weixin Protocol Notes

These notes are distilled from Tencent/openclaw-weixin for this skill's lightweight bridge.

## Login

- Fixed login base URL: `https://ilinkai.weixin.qq.com`
- QR endpoint: `POST /ilink/bot/get_bot_qrcode?bot_type=3`
- QR request body: `{ "local_token_list": ["previous-token", "..."] }`
- Status endpoint: `GET /ilink/bot/get_qrcode_status?qrcode=<qrcode>`
- Optional status query: `verify_code=<digits>` when the server returns `need_verifycode`

Important statuses:

- `wait`: keep polling.
- `scaned`: scanned, wait for confirmation.
- `need_verifycode`: ask for the digits shown on mobile WeChat.
- `verify_code_blocked`: refresh or stop after repeated failures.
- `expired`: refresh or ask the user to run login again.
- `scaned_but_redirect`: switch polling to `https://<redirect_host>`.
- `binded_redirect`: already connected; existing credentials should still work.
- `confirmed`: save `bot_token`, `ilink_bot_id`, `baseurl`, and `ilink_user_id`.

## Authenticated API

Authenticated requests use JSON over HTTP POST with headers:

- `Content-Type: application/json`
- `AuthorizationType: ilink_bot_token`
- `Authorization: Bearer <bot_token>`
- `X-WECHAT-UIN: <base64 random uint32 decimal string>`
- `iLink-App-Id: bot`
- `iLink-App-ClientVersion: 132099`

The client version is encoded from upstream version `2.4.3` as `(major << 16) | (minor << 8) | patch`.

## Long Poll

Endpoint: `POST /ilink/bot/getupdates`

Body:

```json
{
  "get_updates_buf": "",
  "base_info": {
    "channel_version": "wchat-skill/0.1.0",
    "bot_agent": "WChatSkill/0.1.0"
  }
}
```

Response contains `msgs`, `get_updates_buf`, and optionally `longpolling_timeout_ms`.

Persist `get_updates_buf` per account and send it back on the next request.

## Send Text

Endpoint: `POST /ilink/bot/sendmessage`

Body shape:

```json
{
  "msg": {
    "from_user_id": "",
    "to_user_id": "<peer>",
    "client_id": "<unique id>",
    "message_type": 2,
    "message_state": 2,
    "item_list": [
      {
        "type": 1,
        "text_item": {
          "text": "hello"
        }
      }
    ],
    "context_token": "<context token from inbound message>"
  },
  "base_info": {
    "channel_version": "wchat-skill/0.1.0",
    "bot_agent": "WChatSkill/0.1.0"
  }
}
```

Use the inbound `context_token` whenever available so WeChat keeps the conversation context.
