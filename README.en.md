# TG You (Telegram You)

**An online messenger for Windows** in the Material 3 Expressive style: real-time chatting over the internet, people search by phone number, profile badges, privacy controls, weather and bus schedules.

[![Release](https://img.shields.io/github/v/release/abdulahha15-tech/TelegramYou?color=7B3FB8&label=release)](https://github.com/abdulahha15-tech/TelegramYou/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/abdulahha15-tech/TelegramYou/total?color=FF8FC4&label=downloads)](https://github.com/abdulahha15-tech/TelegramYou/releases)

**[Download for Windows](https://github.com/abdulahha15-tech/TelegramYou/releases/latest/download/TelegramYou-portable.zip)** · **[Download for Android (APK)](https://github.com/abdulahha15-tech/TelegramYou/releases/latest/download/TelegramYou-android.apk)** · [Project site](https://abdulahha15-tech.github.io/TelegramYou/) · [Русская версия](README.md)

![Telegram You cover](docs/cover.png)

![TG You UI](docs/shot-main.png)

## Features

- **Real online messaging.** Direct chats run over an MQTT broker via secure WebSocket (WSS). Messages arrive in real time; if the recipient is offline, the message waits in a queue and is delivered on connect. Online status and read receipts included.
- **Search by phone number.** Type a number in the search box — the app looks it up in the online directory and opens a chat.
- **Profile badges.** Verified check mark and a developer `</>` sign next to your name. "About me" field (up to 200 characters).
- **Privacy.** Choose who sees your phone number, @username, avatar and "About me": "Everyone", "Contacts only" (people you already have a personal chat with) or "Nobody". Hidden items show as "hidden", and a hidden avatar is replaced with a neutral person silhouette (no question mark). You always see your own data.
- **Contacts, blocking and chat removal.** In a person's profile (click their name/avatar in the chat header) there are "Add to contacts", "Block" and "Delete chat" buttons. Contacts are stored on the device permanently and separately from the account: a **"Contacts"** section appears in the chat list so you can message someone in one click without typing their number — and the list survives signing in to a new account. Blocked users cannot message you (their messages are dropped) and are hidden from phone search; unblock them in Settings → Privacy → Blocked.
- **Groups and channels** (local).
- **Filter tabs** "All · New · Groups" in the Material 3 Expressive style.
- **Weather & buses tab** — 16 cities, all 7 districts and 143 streets of Krasnoyarsk, Open-Meteo forecast for the selected street and bus schedules.
- **Settings**: themes (dark, light, Ocean, Sunset), accent colours, notifications, privacy, security, data.
- **Saved messages** — personal notes.

### What's new in 2.15

- **Messages on iPhone without reloading the page.** iOS suspends the PWA and silently drops the WebSocket: when you return to the app it checks connection health and reconnects (forced reconnect if the app was hidden for more than 5 seconds), and a watchdog reconnects after 75 seconds without any packets. Missed messages arrive immediately — no refresh needed.
- **Outgoing messages are never lost.** If the connection is down at the moment of sending (for instance right after unlocking the iPhone), the message is queued and sent automatically once the connection is back — including Saved Messages notes.
- **Updates on iPhone without manually refreshing the site.** The service worker now uses a network-first strategy: fresh files are loaded on every open and the cache is used offline.
- **Android:** updates are installed from the in-app banner or the new APK `TelegramYou-android.apk` (Android does not update apps automatically).

### What's new in 2.14

- **Call microphone on Android.** Pressing Call no longer opens the microphone twice at the same time (the second parallel request made Android WebView fail with "microphone busy"). If the microphone has not been released after the previous call yet, capture retries automatically after a short pause — in calls and voice messages alike.
- **Notifications on Android 13+.** The notification permission is now requested separately, after the microphone dialog (previously two requests in a row cancelled the notification dialog, so background call and message notifications never appeared).
- **Clearer microphone errors on phones.** Android and iPhone no longer show Windows settings hints: error texts are now platform-specific.
- **Android:** updates are installed from the in-app banner or the new APK `TelegramYou-android.apk` (Android does not update apps automatically).

### What's new in 2.13

- **Android notifications.** A background service listens for incoming calls and messages. When someone calls your account from the desktop app (or another device) or a message arrives, the phone shows a system notification: "Incoming call" (with the caller's name, tap opens the app) or a message card with sender and text — even when the app is minimised or closed. On Android 13+ allow notifications on first launch. While the app is open no notifications are shown; call notifications disappear when the call ends or is declined.
- **Microphone on the PC.** Instead of the confusing "close the app" error you now see the real cause: microphone access is blocked in Windows settings, or the device is busy with another program. Capture tries several format options and a specific device from the list, so it works with non-standard formats or when the microphone is used by another app.
- **Call microphone on iPhone and Android.** Microphone capture starts at the moment the call button is pressed (within the user gesture); on iPhone the audio session switches to `play-and-record` during the call and back to `auto` afterwards. On Android the app asks for microphone permission at startup.
- **Android:** updates are installed from the in-app banner or the new APK `TelegramYou-android.apk` (Android does not update apps automatically).

### What's new in 2.12

- **iOS (iPhone and iPad).** TG You works as a PWA: open `https://abdulahha15-tech.github.io/TelegramYou/app/` in Safari → Share → Add to Home Screen. It opens full-screen and supports chats, contacts, phone search, weather, photos and calls; call audio is unlocked after the first tap on the call screen.
- **In-app update check.** The app learns about new versions from `version.json` on GitHub Pages: on Android a banner "Доступна версия … — Скачать APK" appears at the top of the chat list, and Settings → About has a "Проверить обновления" button.
- **PC ↔ phone calls.** After a network drop the app reconnects to the same MQTT broker (switching to the fallback only after three failures in a row) and returns from the fallback to the primary broker every 2 minutes, so both devices end up in the same network again.
- **Photos.** Lazy image loading removed; if a photo fails to load, a clear placeholder is shown instead of the "Фото" alt text.
- **Android:** updates are installed from the in-app banner or the new APK (Android does not update apps automatically).

### What's new in 2.11

- **Call log entries are the same for both sides.** "Call declined", "Call cancelled" and "Call ended · 0:05" appear in the chat for both the caller and the callee. If the caller cancels, the callee stops ringing and sees "Call cancelled".
- **PC↔phone calls.** Extra STUN servers added; the callee no longer drops ICE candidates that arrive before the offer; remote audio plays through a DOM element with playsinline (needed by Android WebView) and resumes on tapping the call screen; the call screen shows clear hints about the connection state, unavailable microphone and reconnection.
- **Android:** microphone permission is requested at app start instead of when a call begins.
- **Photos to the phone.** Photos are sized to the network limit (≤ ~170 KB) before sending, so a photo sent to Saved from the PC reaches Android and opens. Publish errors are shown, and an undelivered photo shows a placeholder instead of a broken image. Tapping a photo opens it full-screen (previously it downloaded immediately).

### What's new in 2.10

- **Updates install themselves.** The launcher (even in the tray with the window closed) periodically checks for new versions, downloads them and automatically restarts the app on the new version — no manual downloading needed.
- **Honest presence.** "Online" only while the Telegram You window is open (not minimized). The launcher publishes presence, so it no longer sticks at "last seen recently" when the window is open, and does not show "online" when minimized or closed.
- **Read ticks.** One tick means sent; two ticks mean the recipient actually opened the chat and a read receipt arrived. Local chats show no ticks.
- **Calls.** An incoming call is shown in Telegram You, and a standard Windows notification arrives when the window is closed (custom popup cards removed). Declined, ended and missed calls are shown as translucent text without a message bubble. Stale calls no longer ring — they are logged as missed.
- **Photos, voice messages and files are delivered online** (photos are compressed before sending); Saved messages sync between devices of the same account.
- **Sign in from another device.** Enter your phone on a new device — Telegram You finds the existing account (no duplicate sign-up) and asks for the code from the "Security" chat on the device where you are already signed in.
- **Channels can be found by @username** — created channels and groups are added to the shared search index.
- **Multiple accounts per device**: Settings → Accounts — "Add account", "Switch" (each account keeps its own chats and settings).
- **Delete chat or channel** from the chat profile — the button is visible only to the creator.
- **Android:** fixed the microphone in calls (system permission and WebView grant), and Settings and Weather now open on phones.

### What's new in 2.9

- **Windows notifications now arrive even when Telegram You is closed.** The launcher shows its own always-on-top notification card in the bottom-right corner (visible even if Windows suppresses toast banners), auto-enables Windows notifications if they were turned off, and keeps a tray icon. While the app window is closed, the launcher stays in the tray and listens for incoming calls to your number: a call shows a "Name is calling you" notification, a missed call shows "Missed call from …". Clicking the notification, double-clicking the tray icon or launching the shortcut again reopens Telegram You. Microphone access is pre-granted and no longer asked again for voice messages or calls; the app window fits the screen.

### What's new in 2.8

- **The microphone works in calls.** Previously the app window (Edge in `--app` mode on `file://`) blocked the microphone permission request. Now the launcher starts the browser with microphone access pre-granted and autoplay enabled. If an error occurs, a clear reason is shown: microphone not found, busy in another app, or blocked.

### What's new in 2.7

- **Real Windows notifications.** The launcher keeps a tray icon and shows native Windows notifications (Action Center): incoming call, missed call, and new messages in the background. The incoming-call notification now appears **for the person being called**, including the offline case ("Missed call"). Removed the `--disable-notifications` flag that previously blocked browser notifications.

### What's new in 2.6

- **The checkmark and developer sign belong only to @bluedibless.** Badges are now tied to the username `@bluedibless`: other users never get them, even if their app sends verified/dev flags (for example an older version). On launch, badges on all other chats and contacts are reset; the badge shows in the chat header, chat list, profile, contacts and search.

### What's new in 2.5

- **Chats are saved.** Fixed the reset: on every launch the app deleted personal online chats (mistaking them for old local bots) — now your conversation history survives restarts.
- **Honest "online" status.** Presence is valid only while fresh heartbeats arrive (every 20 s): if the other person closes the app or disappears, "online" turns off (~65 s even after a crash). Receiving a message no longer marks someone as online.
- **"Read" only for real.** Read receipts are sent only when the chat is open in the focused window; in the background or minimised, messages stay unread. The "Send read receipts" setting is respected.
- **Calling an offline person.** The call is delivered through the server (retained): if they open Telegram You within 45 s — it rings and can be answered; later — they get a "Missed call" entry and a Windows notification. The caller sees that the peer is offline; cancelling the call sends no notification.

### What's new in 2.4

- **A call connects only after Accept.** Previously the call and timer started right after pressing Call — it looked as if the other person had already answered. Now the caller sees **"Calling…"** and hears a ringback tone until the other side presses Accept; only then does the talk timer start. If declined — "The other person declined the call"; no answer in 45 s — "No answer".
- **Calls only in personal online chats.** In groups, channels and local chats the call button is hidden; trying to call shows a hint.

### What's new in 2.3

- **Real audio calls.** Press the phone icon in the chat header or "Аудиозвонок" in a profile — the other person gets a call over the online network (MQTT): an **Incoming call** window with the caller's name and avatar, a **ringtone melody**, a **Windows notification** ("… is calling you") and vibration on mobile. Accept / decline buttons. Once accepted, voice flows peer-to-peer via **WebRTC** (microphone on both sides), with a mute button and a call timer; End closes the call for both. No answer in 45 s — "No answer".
- **Checkmark and developer sign removed.** Previously every new profile had the verified badge and the `< />` developer mark by default. They are no longer granted: existing profiles have the badges and the "Разработчик Telegram You" bio reset on launch.

### What's new in 2.2

- **Search by @username.** Type `@username` (or just a latin username) in the search bar — the app looks it up in the online username index and shows the person under "Поиск по @username": name, `@username`, bio and online status. Click to open a chat and start messaging. Only users whose Settings → Privacy → "@username" visibility is "Everyone" are indexed; changing the username removes the old entry.

### What's new in 2.1

- **Attachment menu.** The paperclip button now opens a menu: **Photo**, **File** and **Poll** — the file picker opens only after you choose an item (photo picker is filtered to images).
- **Caption before sending.** A selected photo or file is first shown in a preview bar above the input; the text you type becomes its caption. Send with the button or Enter, remove the attachment with the × button.
- **Poll creation from the menu.** Instead of typing `/poll` by hand, open **Poll**, enter the question and the options (one per line) and send.
- **Auto-update.** On launch the app checks GitHub for the latest release in the background and downloads the new version automatically; it is installed on the next launch.

### What's new in 2.0

- **Online extras.** The other party sees "typing…", "online" / "last seen recently", and profile changes (name, avatar, description) update live. Your own messages can be **edited** and **deleted for everyone** — the change reaches the other person in real time.
- **Polls.** Send `/poll Question | Option 1 | Option 2` (or `/опрос …`) — the chat shows a poll with option buttons and vote counts; votes are synced online.
- **Chat archive.** "Архивировать чат" in the chat info panel; archived chats appear in a separate "Архив" section of the list.
- **Chat export.** "Экспорт переписки" in the chat info panel saves the conversation as a `.txt` file.
- **Backup.** Settings → Data & storage: download a JSON backup and restore from it (chats, profile, settings).
- **Windows notifications and sound.** A new message in an inactive chat triggers a system notification and a soft sound; grant permission in Settings → Notifications & input.
- **Quick replies.** Type `/` in the message box to see canned replies, editable in the notification settings.
- **Who can message me** (everyone / contacts only / favourites only) — unwanted incoming messages are dropped.
- **Auto-delete messages** (after 1/7/30 days) and **media retention** (week / month / forever).
- **Passcode lock** on launch with auto-lock after 1/5/15 minutes.
- **Message search** — search results include a "Сообщения" section that jumps to matching messages.

The app works **online only**: without internet it shows a "Waiting for network…" screen and opens as soon as a connection appears.

## Screenshots

| Weather & buses | Profile with badges |
|---|---|
| ![Weather](docs/shot-weather.png) | ![Profile](docs/shot-profile.png) |

| New group or channel | Main screen |
|---|---|
| ![New chat](docs/shot-newchat.png) | ![Main](docs/shot-main.png) |

## Download & run

1. Download [`TelegramYou-portable.zip`](https://github.com/abdulahha15-tech/TelegramYou/releases/latest/download/TelegramYou-portable.zip) from [Releases](../../releases) and extract it anywhere.
2. Run `TelegramYou.exe` (portable, no installation; keep the `www` folder next to it).
3. On first launch, sign in with a phone number: a new number creates an account immediately; for a registered number the code is delivered to the built-in "Telegram You · Security" chat.

Requires Windows 10/11 and any modern browser: **Microsoft Edge** (default), **Google Chrome**, **Opera / Opera GX**, **Firefox**, **Brave**, **Yandex Browser** or **Vivaldi**. The launcher picks an installed browser automatically. Force a specific one with `TelegramYou.exe --browser=chrome` (`edge`, `opera`, `operagx`, `firefox`, `brave`, `yandex`, `vivaldi`) or put its name into `%LOCALAPPDATA%\TelegramYou\browser.txt`. Edge, Chrome, Brave, Yandex and Vivaldi open the app in a frameless window; Opera / Opera GX and Firefox — in a regular window.

**Desktop shortcut.** `TelegramYou.exe` is now self-contained: the UI is embedded inside the file. Copy the single `TelegramYou.exe` (1.3 MB) anywhere — desktop, a folder — or create a shortcut: on launch it unpacks the UI to `%LOCALAPPDATA%\TelegramYou\app` and opens. The `www` folder next to it is optional (if present, it is used).

### Android version (APK)

The release includes `TelegramYou-android.apk` — the same TG You online experience for Android 7+ phones and tablets (WebView shell with the same chats, contacts, weather, polls and attachments). To install:

1. Download [`TelegramYou-android.apk`](https://github.com/abdulahha15-tech/TelegramYou/releases/latest/download/TelegramYou-android.apk) and open it on your phone.
2. Allow installation from unknown sources if prompted.
3. Launch "Telegram You" from the home screen — the app is online-only, just like the Windows build.

Android sources live in [`android`](android): `src\com\telegramyou\app\MainActivity.java` (WebView shell with file picker and microphone support), `AndroidManifest.xml`, resources and `android\build-apk.ps1` (requires Android SDK build-tools 34, platform android-34 and JDK 21). On narrow screens navigation moves to a bottom bar.

### iOS version (iPhone and iPad)

No separate iOS file is needed: TG You runs as a PWA — a web app that installs to the home screen and opens full-screen.

1. Open <https://abdulahha15-tech.github.io/TelegramYou/app/> in **Safari** on an iPhone or iPad.
2. Tap Share → Add to Home Screen → Add.
3. Open TG You from the home screen and sign in by phone number: if the account already exists on the desktop, the code arrives in the "Security" chat there.

Chats, contacts, phone search, weather, photos and calls work (the microphone permission is requested on the first call). Call audio is unlocked after the first tap on the call screen. Data is stored on the device (localStorage). PWA sources live in [`docs/app`](docs/app), with `manifest.webmanifest` and the `sw.js` service worker.

## How it works

- UI: `index.html`, `index.css`, `app.js` (no frameworks); landing page: `docs/index.html`.
- Transport: MQTT 3.1.1 over WebSocket (`wss://broker.hivemq.com:8884/mqtt`, fallback `broker.emqx.io:8084`), library `assets/vendor/mqtt.min.js`.
  - directory: `tyou/2/dir/<digits>` (retained);
  - inbox: `tyou/2/in/<recipient digits>/<id>` (retained until delivered, then cleared);
  - read receipts: `tyou/2/ack/<digits>/<id>`.
- Chat data and settings are stored in `localStorage` (`%LOCALAPPDATA%\TelegramYou`).
- `TelegramYou.exe` is a tiny C# launcher (`src/Program.cs`) that opens the UI in a frameless Edge window (`--app`).

### Security note

Chatting goes through a **public** MQTT broker: transport is encrypted (WSS), but there is no end-to-end encryption and no own server. Do not send passwords, documents or other secrets. Phone sign-in is local — the number is not verified by SMS. TG You is an independent project, not affiliated with Telegram LLC.

## Build from source

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1
```

## License

No license chosen yet. Open an Issue if you want to reuse the code.
