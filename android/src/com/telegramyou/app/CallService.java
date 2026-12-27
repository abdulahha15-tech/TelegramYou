package com.telegramyou.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

import org.json.JSONObject;

import java.net.SocketTimeoutException;
import java.util.HashSet;
import java.util.Set;

/* Фоновая служба для Android: пока приложение свёрнуто или закрыто, держит MQTT-соединение
   с брокером и показывает системное уведомление о входящем звонке и новых сообщениях. */
public class CallService extends Service {
    private static final String TAG = "TYCallService";
    private static final String NS = "tyou/2/";
    private static final String PREFS = "telegramyou_bg";
    private static final String CH_SERVICE = "ty_service";
    private static final String CH_CALLS = "ty_calls";
    private static final String CH_MSGS = "ty_messages";
    private static final int NOTIF_SERVICE = 9101;
    private static final int NOTIF_CALL = 9102;
    private static final int NOTIF_MSG = 9103;

    /* Брокеры в порядке предпочтения: сначала тот же WebSocket-вход, что и у веб-приложения. */
    private static final String[][] BROKERS = {
        { "broker.hivemq.com", "8884", "ws", "/mqtt" },
        { "broker.hivemq.com", "8883", "tls", "" },
        { "broker.emqx.io", "8084", "ws", "/mqtt" },
        { "broker.emqx.io", "8883", "tls", "" }
    };

    public static volatile boolean appVisible = false;
    private static volatile String sDigits = "";
    private static volatile String sName = "";
    private volatile boolean running = false;
    private volatile String lastCallFrom = "";
    private Thread worker;
    private final Set<String> seen = new HashSet<String>();

    private static String clean(String digits) {
        return digits == null ? "" : digits.replaceAll("\\D", "");
    }

    /** Вызывается со страницы приложения (через мост) и при запуске службы. */
    public static void setAccount(Context ctx, String digits, String name) {
        String d = clean(digits);
        sDigits = d;
        sName = name == null ? "" : name;
        try {
            SharedPreferences p = ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            p.edit().putString("digits", d).putString("name", sName).apply();
        } catch (Exception e) { }
        try {
            if (d.length() > 0) ensureStarted(ctx); else clearNotifications(ctx);
        } catch (Exception e) { }
    }

    /** Запуск при старте активности: если аккаунт уже сохранён, поднимаем службу сразу. */
    public static void restoreAndStart(Context ctx) {
        try {
            SharedPreferences p = ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            if (sDigits.length() == 0) sDigits = clean(p.getString("digits", ""));
            if (sName.length() == 0) sName = p.getString("name", "");
            if (sDigits.length() > 0) ensureStarted(ctx);
        } catch (Exception e) { }
    }

    public static void ensureStarted(Context ctx) {
        try {
            Intent i = new Intent(ctx, CallService.class);
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i); else ctx.startService(i);
        } catch (Exception e) { }
    }

    public static void clearNotifications(Context ctx) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getApplicationContext().getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) { nm.cancel(NOTIF_CALL); nm.cancel(NOTIF_MSG); }
        } catch (Exception e) { }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannels();
        try {
            SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
            if (sDigits.length() == 0) sDigits = clean(p.getString("digits", ""));
            if (sName.length() == 0) sName = p.getString("name", "");
        } catch (Exception e) { }
        showServiceNotification();
        running = true;
        worker = new Thread(new Runnable() { public void run() { loop(); } }, "ty-mqtt-bg");
        worker.start();
    }

    private int piFlags() {
        return PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
    }

    private void showServiceNotification() {
        try {
            Intent open = new Intent(this, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pi = PendingIntent.getActivity(this, NOTIF_SERVICE, open, piFlags());
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH_SERVICE) : new Notification.Builder(this);
            b.setContentTitle("Telegram You")
                .setContentText(sDigits.length() == 0 ? "Ожидание входа в аккаунт" : "Приём звонков и сообщений")
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentIntent(pi)
                .setOngoing(true);
            Notification n = b.build();
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_SERVICE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            else startForeground(NOTIF_SERVICE, n);
        } catch (Exception e) {
            try {
                Notification.Builder b2 = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH_SERVICE) : new Notification.Builder(this);
                startForeground(NOTIF_SERVICE, b2.setContentTitle("Telegram You").setSmallIcon(R.mipmap.ic_launcher).build());
            } catch (Exception e2) { }
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        return START_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onDestroy() {
        running = false;
        try { if (worker != null) worker.interrupt(); } catch (Exception e) { }
        super.onDestroy();
    }

    private void ensureChannels() {
        if (Build.VERSION.SDK_INT < 26) return;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel svc = new NotificationChannel(CH_SERVICE, "Приём звонков", NotificationManager.IMPORTANCE_LOW);
            svc.setDescription("Фоновое ожидание входящих звонков и сообщений");
            svc.setShowBadge(false);
            nm.createNotificationChannel(svc);
            NotificationChannel calls = new NotificationChannel(CH_CALLS, "Входящие звонки", NotificationManager.IMPORTANCE_HIGH);
            calls.setDescription("Уведомления о входящих звонках");
            calls.enableVibration(true);
            calls.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(calls);
            NotificationChannel msgs = new NotificationChannel(CH_MSGS, "Сообщения", NotificationManager.IMPORTANCE_HIGH);
            msgs.setDescription("Уведомления о новых сообщениях");
            msgs.enableVibration(true);
            nm.createNotificationChannel(msgs);
        } catch (Exception e) { }
    }

    private void sleep(long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException ie) { }
    }

    private void loop() {
        int ci = 0;
        while (running) {
            try {
                if (sDigits.length() == 0) {
                    try {
                        SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
                        sDigits = clean(p.getString("digits", ""));
                        sName = p.getString("name", "");
                    } catch (Exception e) { }
                }
                String digits = sDigits;
                if (digits.length() == 0) { sleep(2000); continue; }
                boolean ok = connectAndListen(digits, ci);
                if (ok) ci = 0; else ci = (ci + 1) % BROKERS.length;
            } catch (Exception e) {
                Log.w(TAG, "loop: " + e);
                ci = (ci + 1) % BROKERS.length;
            }
            if (!running) break;
            sleep(4000);
        }
    }

    private boolean connectAndListen(String digits, int ci) {
        String[] br = BROKERS[ci % BROKERS.length];
        String host = br[0];
        int port = Integer.parseInt(br[1]);
        boolean ws = "ws".equals(br[2]);
        MqttLite m = null;
        boolean connectedOnce = false;
        try {
            m = new MqttLite(host, port, ws, br[3], "tyb_" + Long.toHexString(System.nanoTime()), 30);
            m.connect(10000);
            connectedOnce = true;
            m.setSoTimeout(12000);
            m.subscribe(NS + "in/" + digits + "/#");
            while (running && digits.equals(sDigits)) {
                try {
                    MqttLite.Packet pkt = m.nextPacket();
                    if (pkt == null) break;
                    if (pkt.type == 3) handlePublish(pkt, digits);
                } catch (SocketTimeoutException te) {
                    m.ping();
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "mqtt " + host + ":" + port + ": " + e);
        } finally {
            try { if (m != null) m.close(); } catch (Exception e) { }
        }
        return connectedOnce;
    }

    private void handlePublish(MqttLite.Packet pkt, String digits) {
        try {
            byte[] body = pkt.body;
            if (body == null || body.length < 2) return;
            int tlen = ((body[0] & 0xFF) << 8) | (body[1] & 0xFF);
            if (2 + tlen > body.length) return;
            String topic = new String(body, 2, tlen, "UTF-8");
            int off = 2 + tlen;
            int qos = (pkt.flags >> 1) & 3;
            if (qos > 0) off += 2;
            if (off > body.length) return;
            String json = new String(body, off, body.length - off, "UTF-8");
            String prefix = NS + "in/" + digits + "/";
            if (!topic.startsWith(prefix)) return;
            JSONObject o = new JSONObject(json);
            String action = o.optString("action", "");
            String id = o.optString("id", "");
            long t = o.optLong("time", 0);
            long now = System.currentTimeMillis();
            String fromDigits = clean(o.optString("fromDigits", "") + o.optString("from", ""));
            if (id.isEmpty() && action.isEmpty()) return;

            if (action.equals("call")) {
                if (id.isEmpty() || seen.contains(id)) return;
                if (t > 0 && now - t > 60000) return; /* устаревший вызов из retained-очереди */
                remember(id);
                lastCallFrom = fromDigits;
                if (!appVisible) notifyCall(o.optString("fromName", "Собеседник"));
                return;
            }
            if (action.equals("end") || action.equals("decline") || action.equals("missed")) {
                if (lastCallFrom.length() == 0 || fromDigits.equals(lastCallFrom)) {
                    lastCallFrom = "";
                    cancelCallNotification();
                }
                return;
            }
            if (!action.isEmpty()) return; /* accept/sdp/candidate/note — не уведомляем */
            if (id.isEmpty() || seen.contains(id)) return;
            if (appVisible) return;
            if (t > 0 && now - t > 15 * 60000) return;
            if (fromDigits.equals(digits)) return;
            remember(id);
            String type = o.optString("type", "text");
            String text = o.optString("text", "");
            if (type.equals("photo")) text = "Фото" + (text.isEmpty() ? "" : ": " + text);
            else if (type.equals("voice")) text = "Голосовое сообщение";
            else if (type.equals("file")) text = "Файл: " + o.optString("file", "");
            else if (type.equals("sticker")) text = "Стикер " + o.optString("emoji", "");
            if (text.length() > 120) text = text.substring(0, 120) + "…";
            notifyMessage(o.optString("fromName", "Новое сообщение"), text);
        } catch (Exception e) {
            Log.w(TAG, "publish: " + e);
        }
    }

    private void remember(String id) {
        if (seen.size() > 400) seen.clear();
        seen.add(id);
    }

    private void cancelCallNotification() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(NOTIF_CALL);
        } catch (Exception e) { }
    }

    private void notifyCall(String fromName) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            Intent open = new Intent(this, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pi = PendingIntent.getActivity(this, NOTIF_CALL, open, piFlags());
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH_CALLS) : new Notification.Builder(this);
            b.setContentTitle("Входящий звонок: " + fromName)
                .setContentText("Откройте Telegram You, чтобы ответить")
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_CALL)
                .setDefaults(Notification.DEFAULT_ALL)
                .setVibrate(new long[] { 0, 500, 300, 500 });
            try { b.setFullScreenIntent(pi, true); } catch (Exception e) { }
            Notification n = b.build();
            n.flags |= Notification.FLAG_INSISTENT;
            nm.notify(NOTIF_CALL, n);
        } catch (Exception e) { }
    }

    private void notifyMessage(String fromName, String text) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            Intent open = new Intent(this, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pi = PendingIntent.getActivity(this, NOTIF_MSG, open, piFlags());
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH_MSGS) : new Notification.Builder(this);
            b.setContentTitle(fromName)
                .setContentText(text.isEmpty() ? "Новое сообщение" : text)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_MESSAGE)
                .setDefaults(Notification.DEFAULT_ALL);
            nm.notify(NOTIF_MSG, b.build());
        } catch (Exception e) { }
    }
}
