package com.telegramyou.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Window;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    private static final int REQ_FILE = 1001;
    private static final int REQ_AUDIO = 2002;
    private static final int REQ_NOTIF = 3003;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingPerm;
    private boolean audioReqPending = false;

    /* Мост «страница → Android»: сообщает номер аккаунта для фоновой службы уведомлений. */
    public class TyBridge {
        @JavascriptInterface
        public void setAccount(String digits, String name) {
            CallService.setAccount(MainActivity.this, digits, name);
        }
        @JavascriptInterface
        public void clearNotifications() {
            CallService.clearNotifications(MainActivity.this);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        CallService.appVisible = true;
        CallService.clearNotifications(this);
    }

    @Override
    protected void onPause() {
        CallService.appVisible = false;
        super.onPause();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window w = getWindow();
        w.setStatusBarColor(Color.parseColor("#130A1D"));
        w.setNavigationBarColor(Color.parseColor("#130A1D"));

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#130A1D"));
        web.addJavascriptInterface(new TyBridge(), "TYAndroid");
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                String scheme = u.getScheme();
                if ("file".equals(scheme)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    String[] types = params.getAcceptTypes();
                    String[] mimes = null;
                    if (types != null && types.length > 0) {
                        for (String t : types) {
                            if (t != null && t.trim().length() > 0) {
                                if (mimes == null) mimes = new String[types.length];
                                mimes[types.length - 1] = t;
                            }
                        }
                    }
                    // Построим список MIME из accept-атрибута
                    java.util.ArrayList<String> list = new java.util.ArrayList<String>();
                    if (types != null) {
                        for (String t : types) {
                            if (t == null) continue;
                            for (String part : t.split(",")) {
                                String p = part.trim();
                                if (p.length() > 0) list.add(p);
                            }
                        }
                    }
                    if (list.size() == 1 && !"*/*".equals(list.get(0))) {
                        i.setType(list.get(0));
                    } else {
                        i.setType("*/*");
                        if (list.size() > 0) i.putExtra(Intent.EXTRA_MIME_TYPES, list.toArray(new String[0]));
                    }
                    startActivityForResult(Intent.createChooser(i, "Выберите файл"), REQ_FILE);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                // Запрос микрофона из WebView (запись голосового и звонки). Нельзя выдавать разрешение,
                // пока пользователь не подтвердил системный диалог RECORD_AUDIO — ждём onRequestPermissionsResult.
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        try {
                            String[] res = request.getResources();
                            boolean wantAudio = false;
                            if (res != null) {
                                for (String r : res) {
                                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) wantAudio = true;
                                }
                            }
                            if (!wantAudio) { request.deny(); return; }
                            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                                if (pendingPerm != null) { try { pendingPerm.deny(); } catch (Exception e) { } }
                                pendingPerm = request;
                                /* Если системный диалог микрофона уже открыт (запросили при старте) — не вызываем
                                   requestPermissions повторно: Android отменит первый запрос и getUserMedia получит отказ.
                                   Разрешение выдадим в onRequestPermissionsResult, когда пользователь ответит. */
                                if (!audioReqPending) {
                                    audioReqPending = true;
                                    requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, REQ_AUDIO);
                                }
                                return;
                            }
                            grantAudio(request);
                        } catch (Exception e) {
                            try { request.deny(); } catch (Exception e2) { }
                        }
                    }
                });
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingPerm == request) pendingPerm = null;
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage m) { return true; }
        });

        setContentView(web);
        CallService.restoreAndStart(this);
        requestStartupPermissions();
        if (savedInstanceState == null) {
            web.loadUrl("file:///android_asset/www/index.html");
        } else {
            web.restoreState(savedInstanceState);
        }
    }

    /* Android показывает только один системный диалог разрешений за раз: второй вызов requestPermissions
       во время первого отменяется. Поэтому сначала просим микрофон (чтобы к звонку разрешение уже было),
       а уведомления — отдельно, после ответа на диалог микрофона. */
    private void requestStartupPermissions() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            audioReqPending = true;
            requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, REQ_AUDIO);
            return;
        }
        requestNotifPermissionIfNeeded();
    }

    private void requestNotifPermissionIfNeeded() {
        /* Android 13+: без разрешения на уведомления звонок и сообщения в фоне не покажутся. */
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            try { requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, REQ_NOTIF); } catch (Exception e) { }
        }
    }

    private void grantAudio(PermissionRequest request) {
        try {
            String[] res = request.getResources();
            java.util.ArrayList<String> allow = new java.util.ArrayList<String>();
            if (res != null) {
                for (String r : res) {
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) allow.add(r);
                }
            }
            if (allow.isEmpty() || checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                request.deny();
            } else {
                request.grant(allow.toArray(new String[0]));
            }
        } catch (Exception e) {
            try { request.deny(); } catch (Exception e2) { }
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_AUDIO) {
            audioReqPending = false;
            PermissionRequest pr = pendingPerm;
            pendingPerm = null;
            if (pr != null) {
                if (grantResults != null && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                    grantAudio(pr);
                } else {
                    try { pr.deny(); } catch (Exception e) { }
                }
            }
            requestNotifPermissionIfNeeded();
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE) {
            if (fileCallback != null) {
                Uri[] results = null;
                if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                    results = new Uri[] { data.getData() };
                }
                fileCallback.onReceiveValue(results);
                fileCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (web != null) web.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }
}
