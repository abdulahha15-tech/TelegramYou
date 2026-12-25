# TG You (Telegram You)

**Онлайн-мессенджер для Windows** в стиле Material 3 Expressive: переписка через интернет, поиск людей по номеру телефона, бейджи профиля, приватность, погода и расписание автобусов.

[![Release](https://img.shields.io/github/v/release/abdulahha15-tech/TelegramYou?color=7B3FB8&label=release)](https://github.com/abdulahha15-tech/TelegramYou/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/abdulahha15-tech/TelegramYou/total?color=FF8FC4&label=downloads)](https://github.com/abdulahha15-tech/TelegramYou/releases)
[![License: not set](https://img.shields.io/badge/license-not%20set-9C84B8)](#лицензия)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-7B3FB8)](#скачать-и-запустить)

**[Скачать для Windows](https://github.com/abdulahha15-tech/TelegramYou/releases/latest/download/TelegramYou-portable.zip)** · [Сайт проекта](https://abdulahha15-tech.github.io/TelegramYou/) · [English version](README.en.md)

![TG You — интерфейс](docs/shot-main.png)

## Что умеет

- **Настоящий онлайн-обмен сообщениями.** Личные чаты идут через MQTT-брокер по защищённому WebSocket (WSS). Сообщение приходит собеседнику в реальном времени; если он был не в сети — ждёт его в очереди и доставляется при подключении. Есть статус «в сети» и отметка «прочитано».
- **Поиск по номеру телефона.** Введите номер в строке поиска (например `+7 999 222-33-44`) — приложение найдёт зарегистрированного пользователя через онлайн-справочник и создаст с ним чат.
- **Профиль с бейджами.** Галочка подтверждённого аккаунта и знак разработчика `</>` рядом с ником. Поле «О себе» (до 200 символов).
- **Приватность.** В «Настройки → Конфиденциальность → Скрыть из профиля» можно скрыть номер телефона, @username, аватарку и описание — другие увидят «скрыт» вместо данных.
- **Группы и каналы** — создание своих (локально).
- **Вкладки-фильтры** «Все · Новые · Группы» в стиле Material 3 Expressive.
- **Погода и автобусы** — отдельная вкладка: 16 городов, все 7 районов Красноярска и 143 улицы, прогноз Open-Meteo по выбранной улице и расписание автобусов.
- **Настройки**: темы (тёмная, светлая, «Океан», «Закат»), акцентный цвет, уведомления, приватность, безопасность, данные.
- **Избранное** — заметки для себя.

Работает **только через интернет**: без сети приложение показывает экран «Ожидание сети…» и открывается, как только соединение появилось.

## Скриншоты

| Погода и автобусы | Профиль с бейджами |
|---|---|
| ![Погода и автобусы](docs/shot-weather.png) | ![Профиль](docs/shot-profile.png) |

| Создание группы или канала | Главный экран |
|---|---|
| ![Новый чат](docs/shot-newchat.png) | ![Главный экран](docs/shot-main.png) |

## Скачать и запустить

1. Скачайте архив [`TelegramYou-portable.zip`](https://github.com/abdulahha15-tech/TelegramYou/releases/latest/download/TelegramYou-portable.zip) со страницы [Releases](../../releases) и распакуйте в любую папку.
2. Запустите `TelegramYou.exe` (портативная сборка, установка не требуется; рядом должна лежать папка `www`).
3. При первом запуске войдите по номеру телефона: новому номеру код не нужен — аккаунт создаётся сразу; зарегистрированному номеру код приходит в официальный чат «Telegram You · Безопасность».

Требования: Windows 10/11 и установленный Microsoft Edge (есть в системе по умолчанию).

Готовая сборка также лежит в папке [`dist`](dist): `TelegramYou.exe` + `www\`.

## Как это устроено

- Интерфейс — `index.html`, `index.css`, `app.js` (без фреймворков), шрифты и иконки в `assets\`, лендинг — `docs\index.html`.
- Онлайн-транспорт — MQTT 3.1.1 по WebSocket (`wss://broker.hivemq.com:8884/mqtt`, резерв — `broker.emqx.io:8084`), библиотека `assets\vendor\mqtt.min.js`.
  - справочник пользователей: `tyou/2/dir/<цифры номера>` (retained-сообщения);
  - входящие сообщения: `tyou/2/in/<цифры получателя>/<id>` (retained до доставки, затем очищаются);
  - отчёты о прочтении: `tyou/2/ack/<цифры>/<id>`.
- Данные переписки и настроек хранятся в `localStorage` (в `%LOCALAPPDATA%\TelegramYou`).
- Собранный exe — тонкий лаунчер на C# (`src\Program.cs`), который открывает интерфейс в окне Microsoft Edge без рамок (`--app`).

### Важно о безопасности

Переписка идёт через **публичный** MQTT-брокер: транспорт шифруется (WSS), но сквозного шифрования и собственного сервера нет. Не отправляйте через приложение пароли, документы и другие секретные данные. Вход по номеру локальный — номер не подтверждается через SMS. TG You — независимый проект, не связанный с Telegram LLC.

## Сборка из исходников

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1
```

Скрипт создаёт иконку `assets\icon.ico`, компилирует `dist\TelegramYou.exe` (через `csc.exe` из .NET Framework 4.x), копирует интерфейс, шрифты и `assets\vendor` в `dist\www`.

## Структура

```
TelegramYou/
├─ app.js              логика приложения
├─ index.html, index.css
├─ assets/             иконки, шрифты, mqtt.min.js
├─ src/Program.cs      лаунчер окна (C#)
├─ build.ps1           сборка
├─ dist/               готовая сборка (exe + www)
├─ docs/               лендинг (GitHub Pages), скриншоты, тексты для продвижения
└─ README.md · README.en.md
```

## Лицензия

Лицензия пока не выбрана. Если хотите использовать код в своих проектах — откройте Issue.
