# Reddit (English) — for r/SideProject, r/opensource, r/Windows10

**Title:** TG You — a tiny online messenger for Windows (1.3 MB, no install)

**Body:**

Hey everyone!

I've built **TG You (Telegram You)** — a lightweight desktop messenger for Windows 10/11.

**What it does**
- Real online messaging over the internet via MQTT/WSS: messages arrive in real time, are queued if the recipient is offline, and there are online status and read receipts.
- Search for people by phone number (online directory).
- Profile with a verified check mark, a developer `</>` badge and an "About me" field.
- Privacy: hide your phone number, @username, avatar and bio from other users.
- Weather and bus schedule tab: 16 cities, 143 streets of Krasnoyarsk, Open-Meteo forecast.
- Dark/light themes, Material 3 Expressive look, animated transitions, groups & channels (local).
- Works online only — without internet it shows a "Waiting for network…" screen.

**How it's built**
- Plain HTML/CSS/JS UI, no frameworks.
- A tiny C# launcher opens the UI in a frameless Microsoft Edge window (--app).
- MQTT 3.1.1 over WebSocket (mqtt.js) using a public broker (HiveMQ, fallback EMQX).
- Portable: download the 1.3 MB zip, unpack, run TelegramYou.exe. Requires Windows and Edge.

**Honest limitations**
- Public MQTT broker: transport is encrypted (WSS), but there is no end-to-end encryption or own server. Don't use it for sensitive data.
- Phone sign-in is local (no real SMS verification).
- Windows only. Photos, voice messages, groups and channels are not sent over the network yet — only direct text chats are online.

**Links**
- Site: https://abdulahha15-tech.github.io/TelegramYou/
- GitHub: https://github.com/abdulahha15-tech/TelegramYou
- Download: https://github.com/abdulahha15-tech/TelegramYou/releases/latest/download/TelegramYou-portable.zip

Feedback, bug reports and ideas are very welcome. If you like the project, a star on GitHub helps a lot. Thanks for reading!
