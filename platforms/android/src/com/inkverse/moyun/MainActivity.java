package com.inkverse.moyun;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.net.VpnService;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import net.burningtnt.terracotta.TerracottaAndroidAPI;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLEncoder;
import java.net.URLDecoder;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSession;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.Map;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipInputStream;

/**
 * 云昭·曦月 · Android 版
 * 使用系统 WebView 承载与桌面端同源的水墨界面，并内置：
 * 1) 离线 PojavLauncher 安装包（assets/engine/PojavLauncher.apk）：由系统 PackageInstaller 会话唤起一次确认后安装，
 *    无需联网下载；安装完成后自动回传结果并刷新页面。Android 禁止静默安装应用，因此必须由用户点一次「安装」。
 * 2) 「云泽摇杆」控制布局（assets/control/yunze-joystick.json）：通过只读 ContentProvider 暴露给 Pojav 的导入页面。
 * 3) 应用内热更新：files/hotfix/current 下存在合法更新时优先加载，失败可一键回退内置版本。
 */
public class MainActivity extends Activity {
    private static final String TAG = "YunzhaoWeb";
    private static final String START_URL = "file:///android_asset/www/index.html";
    public static final String POJAV_PKG = "net.kdt.pojavlaunch";
    /** 内置离线包的实际 applicationId（PojavLauncher debug 签名版为 net.kdt.pojavlaunch.debug） */
    public static final String BUNDLED_POJAV_PKG = "net.kdt.pojavlaunch.debug";
    private static final String BUNDLED_ENGINE_ASSET = "engine/PojavLauncher.apk";
    private static final String BUNDLED_ENGINE_LABEL = "PojavLauncher";
    private static final String BUNDLED_ENGINE_VERSION = "gladiolus";
    private static final long BUNDLED_ENGINE_SIZE_FALLBACK = 154187535L;
    private static final String JOYSTICK_URI = "content://" + ControlProvider.AUTHORITY + "/yunze-joystick.json";

    public static final String PREFS = "yunzhao_prefs";
    public static final String PREF_JOYSTICK_IMPORTED = "joystick_imported";
    public static final String PREF_INSTALL_RESULT_PENDING = "install_result_pending";
    public static final String PREF_INSTALL_RESULT_OK = "install_result_ok";
    public static final String PREF_INSTALL_RESULT_MSG = "install_result_msg";
    private static final String HOTFIX_DIR = "hotfix";
    private static final String HOTFIX_META = "meta.json";
    private static final String HOTFIX_STATE = "state.json";
    private static final int MAX_HOTFIX_ZIP = 96 * 1024 * 1024;
    private static final long MAX_HOTFIX_EXTRACT = 220L * 1024 * 1024;
    private static final int MAX_HOTFIX_ENTRIES = 1200;
    private static final int MAX_STATE_SNAPSHOT = 2 * 1024 * 1024;

    private static final String[][] KNOWN_ENGINES = {
            {BUNDLED_POJAV_PKG, "PojavLauncher（内置离线）"},
            {POJAV_PKG, "PojavLauncher"},
            {"com.tungsten.fclauncher", "Fold Craft Launcher"},
            {"com.tungsten.fcl", "Fold Craft Launcher"}
    };

    private static boolean isPojavPkg(String pkg) {
        return POJAV_PKG.equals(pkg) || BUNDLED_POJAV_PKG.equals(pkg);
    }

    /** 已安装的 PojavLauncher 包名（内置离线版优先，其次官方版）；都没有时返回空串。 */
    private String installedPojavPkg() {
        if (isEngineInstalled(BUNDLED_POJAV_PKG)) return BUNDLED_POJAV_PKG;
        if (isEngineInstalled(POJAV_PKG)) return POJAV_PKG;
        return "";
    }
    private static WeakReference<MainActivity> sInstance = new WeakReference<>(null);

    private WebView webView;
    private boolean pageReady = false;

    // ---- 陶瓦联机（Terracotta，基于 EasyTier） ----
    private static final int REQ_TALK_VPN = 4711;
    private final Object talkLock = new Object();
    private boolean terracottaReady = false;
    private boolean terracottaInitializing = false;
    private String terracottaError = "";
    private TerracottaAndroidAPI.Metadata terracottaMeta = null;
    private String pendingTalkType = "";
    private String pendingTalkPlayer = "";
    private String pendingTalkRoom = "";
    private boolean pendingTalkArmed = false;
    private WifiManager.MulticastLock multicastLock = null;

    public static MainActivity peekInstance() {
        return sInstance.get();
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        sInstance = new WeakReference<>(this);
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 21) {
            window.setStatusBarColor(Color.parseColor("#F3EEE2"));
            window.setNavigationBarColor(Color.parseColor("#F3EEE2"));
        }
        if (Build.VERSION.SDK_INT >= 23) {
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 26) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            window.getDecorView().setSystemUiVisibility(flags);
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#F3EEE2"));
        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#F3EEE2"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setTextZoom(100);
        settings.setSaveFormData(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        if (Build.VERSION.SDK_INT >= 21) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        }
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        webView.addJavascriptInterface(new InkBridge(), "InkNative");
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                Log.d(TAG, message.message() + " (" + message.sourceId() + ":" + message.lineNumber() + ")");
                return true;
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request.getUrl() == null ? null : request.getUrl().toString());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUrl(url);
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                try {
                    Uri u = request.getUrl();
                    if (u != null && XIYUE_HOST.equalsIgnoreCase(u.getHost()) && u.getPath() != null && u.getPath().startsWith("/xiyue")) {
                        return xiyueServe(u, request.getRequestHeaders());
                    }
                    if (u != null && MUSIC_PROXY_HOST.equalsIgnoreCase(u.getHost())) {
                        return musicServe(u, request.getRequestHeaders());
                    }
                } catch (Throwable ignored) { /* 交给 WebView 默认处理 */ }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                pageReady = true;
                deliverPendingInstallResult();
            }
        });

        startMusicServer();
        MusicService.setSink(new MusicService.EventSink() {
            @Override public void onMusicEvent(final String json) {
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        if (webView != null) {
                            try {
                                webView.evaluateJavascript("window.__moyunBgEvent&&window.__moyunBgEvent(" + json + ");", null);
                            } catch (Throwable ignored) { /* ignore */ }
                        }
                    }
                });
            }
        });
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 24);
                }
            } catch (Throwable ignored) { /* ignore */ }
        }
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(currentStartUrl());
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (pageReady) {
            deliverPendingInstallResult();
            if (webView != null) {
                try { webView.evaluateJavascript("window.__moyunBgSync&&window.__moyunBgSync();", null); } catch (Throwable ignored) { /* ignore */ }
            }
        }
    }

    private boolean handleUrl(String url) {
        if (url == null) return false;
        String lower = url.toLowerCase(Locale.ROOT);
        if (lower.startsWith("http://") || lower.startsWith("https://") || lower.startsWith("mailto:")) {
            openExternalUrl(url);
            return true;
        }
        // file:///android_asset、热更新目录 file:// 及站内 hash 路由交给 WebView 自己处理
        return false;
    }

    private void openExternalUrl(String url) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            toast(getString(R.string.app_name) + "：未找到可打开此链接的应用");
        } catch (Exception e) {
            toast("无法打开链接：" + e.getMessage());
        }
    }

    private void toast(final String message) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void vibrate(final int milliseconds) {
        try {
            Vibrator vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE);
            if (vibrator == null || !vibrator.hasVibrator()) return;
            int ms = Math.max(1, Math.min(120, milliseconds));
            if (Build.VERSION.SDK_INT >= 26) {
                vibrator.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                vibrator.vibrate(ms);
            }
        } catch (Exception ignored) { /* 某些设备无马达或权限受限 */ }
    }

    // =====================================================================
    // 运行引擎：检测 / 启动（带版本号 Intent）/ 内置离线安装
    // =====================================================================

    private boolean isKnownEngine(String pkg) {
        for (String[] engine : KNOWN_ENGINES) {
            if (engine[0].equals(pkg)) return true;
        }
        return false;
    }

    private boolean isEngineInstalled(String pkg) {
        try {
            return getPackageManager().getLaunchIntentForPackage(pkg) != null;
        } catch (Exception e) {
            return false;
        }
    }

    /** 返回本机已安装的可调用运行引擎（JSON 数组字符串） */
    private String installedEnginesJson() {
        JSONArray list = new JSONArray();
        PackageManager pm = getPackageManager();
        for (String[] engine : KNOWN_ENGINES) {
            try {
                if (pm.getLaunchIntentForPackage(engine[0]) == null) continue;
                JSONObject item = new JSONObject();
                item.put("pkg", engine[0]);
                item.put("name", engine[1]);
                item.put("bundled", isPojavPkg(engine[0]));
                try {
                    PackageInfo info = pm.getPackageInfo(engine[0], 0);
                    item.put("version", info.versionName == null ? "" : info.versionName);
                } catch (Exception ignored) { /* 版本号可选 */ }
                list.put(item);
            } catch (Exception ignored) { /* 单引擎探测失败不影响其他引擎 */ }
        }
        return list.toString();
    }

    private String getAppVersionName() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return info.versionName == null ? "1.3.0" : info.versionName;
        } catch (Exception e) {
            return "1.3.0";
        }
    }

    private boolean launchEngine(String pkg, String versionId) {
        if (pkg == null || !isKnownEngine(pkg)) return false;
        try {
            Intent launch = getPackageManager().getLaunchIntentForPackage(pkg);
            if (launch == null) return false;
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (isPojavPkg(pkg) && versionId != null && versionId.trim().length() > 0) {
                // PojavLauncher 主界面读取 intent_version，用于预填要启动的 Minecraft 版本
                launch.putExtra("intent_version", versionId.trim());
            }
            startActivity(launch);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private String bundledEngineInfoJson() {
        JSONObject obj = new JSONObject();
        try {
            boolean available = false;
            long size = BUNDLED_ENGINE_SIZE_FALLBACK;
            try {
                InputStream in = getAssets().open(BUNDLED_ENGINE_ASSET);
                in.close();
                available = true;
                try {
                    size = getAssets().openFd(BUNDLED_ENGINE_ASSET).getLength();
                } catch (Exception ignored) { /* 压缩存储时 openFd 不可用，使用构建时已知大小 */ }
            } catch (Exception ignored) { /* 资产缺失 */ }
            String installedPkg = installedPojavPkg();
            obj.put("available", available);
            obj.put("installed", installedPkg.length() > 0);
            obj.put("pkg", installedPkg.length() > 0 ? installedPkg : BUNDLED_POJAV_PKG);
            obj.put("label", BUNDLED_ENGINE_LABEL);
            obj.put("version", BUNDLED_ENGINE_VERSION);
            obj.put("sizeBytes", size);
            obj.put("note", "内置离线安装包，无需联网下载");
        } catch (Exception e) {
            try { obj.put("available", false); } catch (Exception ignored) { /* ignore */ }
        }
        return obj.toString();
    }

    private static String errorJson(String message) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("ok", false);
            obj.put("error", message == null ? "操作失败" : message);
        } catch (Exception ignored) { /* ignore */ }
        return obj.toString();
    }

    /** 唤起系统 PackageInstaller 安装内置 PojavLauncher APK（后台线程调用，不阻塞 UI）。 */
    private String installBundledEngine() {
        try {
            String already = installedPojavPkg();
            if (already.length() > 0) {
                JSONObject obj = new JSONObject();
                obj.put("ok", true);
                obj.put("alreadyInstalled", true);
                obj.put("pkg", already);
                obj.put("message", "内置引擎已安装，可直接点击「启动引擎（PojavLauncher）」。");
                return obj.toString();
            }
            if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:" + getPackageName()));
                            startActivity(intent);
                        } catch (Exception e) {
                            toast("无法打开安装权限设置：" + e.getMessage());
                        }
                    }
                });
                JSONObject obj = new JSONObject();
                obj.put("ok", true);
                obj.put("needPermission", true);
                obj.put("message", "已打开「允许安装未知应用」开关：请开启「云昭·曦月」的开关后返回，再点一次「安装内置引擎」。");
                return obj.toString();
            }
            File tmpApk = new File(getCacheDir(), "bundled-PojavLauncher.apk");
            if (tmpApk.exists()) tmpApk.delete();
            long size = copyAssetToFile(BUNDLED_ENGINE_ASSET, tmpApk);
            if (size <= 0) return errorJson("内置引擎包为空，请重新下载安装本应用");

            PackageInstaller installer = getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                    PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setSize(size);
            if (Build.VERSION.SDK_INT >= 31) {
                params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED);
            }
            int sessionId = installer.createSession(params);
            PackageInstaller.Session session = installer.openSession(sessionId);
            try {
                InputStream in = new BufferedInputStream(new java.io.FileInputStream(tmpApk));
                OutputStream out = session.openWrite("base.apk", 0, size);
                try {
                    byte[] buf = new byte[1024 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    out.flush();
                    session.fsync(out);
                } finally {
                    try { out.close(); } catch (IOException ignored) { /* ignore */ }
                    try { in.close(); } catch (IOException ignored) { /* ignore */ }
                }
            } finally {
                try { session.close(); } catch (Exception ignored) { /* ignore */ }
            }
            try { tmpApk.delete(); } catch (Exception ignored) { /* ignore */ }

            Intent intent = new Intent(InstallResultReceiver.ACTION_INSTALL_RESULT);
            intent.setClass(this, InstallResultReceiver.class);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
            PendingIntent pending = PendingIntent.getBroadcast(this, 1001, intent, flags);
            session.commit(pending.getIntentSender());

            JSONObject obj = new JSONObject();
            obj.put("ok", true);
            obj.put("pending", true);
            obj.put("message", "已拉起系统安装确认，请点「安装」；装好后回到云昭会自动刷新为已安装。");
            return obj.toString();
        } catch (Exception e) {
            Log.e(TAG, "installBundledEngine failed", e);
            return errorJson("内置引擎安装失败：" + describeError(e));
        }
    }

    private long copyAssetToFile(String assetPath, File dst) throws IOException {
        InputStream in = getAssets().open(assetPath);
        BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(dst));
        long total = 0;
        try {
            byte[] buf = new byte[256 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                total += n;
            }
            out.flush();
        } finally {
            try { out.close(); } catch (IOException ignored) { /* ignore */ }
            try { in.close(); } catch (IOException ignored) { /* ignore */ }
        }
        return total;
    }

    // =====================================================================
    // 云泽摇杆：交给 Pojav 的 ImportControlActivity 导入
    // =====================================================================

    private String joystickInfoJson() {
        JSONObject obj = new JSONObject();
        try {
            SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
            obj.put("available", true);
            obj.put("imported", sp.getBoolean(PREF_JOYSTICK_IMPORTED, false));
            obj.put("name", "云泽摇杆");
            String joystickPkg = installedPojavPkg();
            obj.put("pkg", joystickPkg.length() > 0 ? joystickPkg : BUNDLED_POJAV_PKG);
            obj.put("note", "精简 8 键 · 半透明浮动大圆摇杆（opacity 0.42）");
        } catch (Exception ignored) { /* ignore */ }
        return obj.toString();
    }

    private String importJoystickLayout() {
        final String pojavPkg = installedPojavPkg();
        if (pojavPkg.length() == 0) {
            return errorJson("请先安装内置 PojavLauncher 引擎，再导入云泽摇杆布局。");
        }
        try {
            final Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(Uri.parse(JOYSTICK_URI), "application/json");
            intent.setPackage(pojavPkg);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            ResolveInfo resolved = getPackageManager().resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY);
            if (resolved == null) {
                return errorJson("当前 PojavLauncher 版本不支持从布局文件导入，请更新引擎后重试。");
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startActivity(intent);
                    } catch (Exception e) {
                        toast("无法打开 Pojav 导入页：" + e.getMessage());
                    }
                }
            });
            JSONObject obj = new JSONObject();
            obj.put("ok", true);
            obj.put("name", "云泽摇杆");
            obj.put("fileName", ControlProvider.LAYOUT_NAME);
            obj.put("message", "已打开 Pojav 导入页：文件名已自动填好「云泽摇杆.json」，直接点导入按钮即可；之后在 Pojav「控制设置」里启用「云泽摇杆」。");
            return obj.toString();
        } catch (Exception e) {
            return errorJson("打开摇杆布局导入失败：" + describeError(e));
        }
    }

    // =====================================================================
    // 应用内热更新：files/hotfix/current 优先加载
    // =====================================================================

    private File hotfixRoot() {
        File dir = new File(getFilesDir(), HOTFIX_DIR);
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private File currentDir() { return new File(hotfixRoot(), "current"); }
    private File previousDir() { return new File(hotfixRoot(), "previous"); }
    private File metaFile() { return new File(hotfixRoot(), HOTFIX_META); }
    private File stateFile() { return new File(hotfixRoot(), HOTFIX_STATE); }

    private String readText(File file, int maxBytes) {
        if (file == null || !file.isFile()) return "";
        if (file.length() > maxBytes) return "";
        InputStream in = null;
        try {
            in = new java.io.FileInputStream(file);
            byte[] data = new byte[(int) file.length()];
            int off = 0;
            while (off < data.length) {
                int n = in.read(data, off, data.length - off);
                if (n <= 0) break;
                off += n;
            }
            return new String(data, 0, off, StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "";
        } finally {
            if (in != null) try { in.close(); } catch (IOException ignored) { /* ignore */ }
        }
    }

    private boolean writeTextAtomic(File dst, String text) {
        try {
            File tmp = new File(dst.getParentFile(), dst.getName() + ".tmp");
            OutputStream os = new FileOutputStream(tmp);
            try {
                os.write(text.getBytes(StandardCharsets.UTF_8));
                os.flush();
            } finally {
                os.close();
            }
            if (dst.exists() && !dst.delete()) { /* 覆盖 */ }
            if (!tmp.renameTo(dst)) {
                // 极端文件系统：退化为直接写入
                OutputStream os2 = new FileOutputStream(dst);
                try { os2.write(text.getBytes(StandardCharsets.UTF_8)); } finally { os2.close(); }
                tmp.delete();
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** 体验服（assets/trial.flag）：忽略并禁用一切应用内热更新。 */
    private boolean isTrialBuild() {
        InputStream in = null;
        try {
            in = getAssets().open("trial.flag");
            return true;
        } catch (Exception e) {
            return false;
        } finally {
            if (in != null) try { in.close(); } catch (IOException ignored) { /* ignore */ }
        }
    }

    /** 当前生效的热更新入口文件；没有合法热更新时返回 null。 */
    private File activeHotfixIndex() {
        if (isTrialBuild()) return null;
        File cur = currentDir();
        if (!cur.isDirectory()) return null;
        String start = "";
        String metaRaw = readText(metaFile(), 32 * 1024);
        if (metaRaw.length() > 0) {
            try {
                JSONObject meta = new JSONObject(metaRaw);
                start = meta.optString("start", "");
            } catch (Exception ignored) { /* 元数据损坏时尝试自动探测 */ }
        }
        List<String> candidates = new ArrayList<>();
        if (start.length() > 0 && isSafeRelative(start)) candidates.add(start);
        candidates.add("www/index.html");
        candidates.add("src/renderer/index.html");
        candidates.add("index.html");
        for (String rel : candidates) {
            File idx = new File(cur, rel);
            if (isInside(cur, idx) && idx.isFile()
                    && new File(idx.getParentFile(), "app.js").isFile()) {
                return idx;
            }
        }
        return null;
    }

    private String currentStartUrl() {
        File idx = activeHotfixIndex();
        if (idx != null) return Uri.fromFile(idx).toString();
        return START_URL;
    }

    private String hotfixInfoJson() {
        JSONObject obj = new JSONObject();
        try {
            File idx = activeHotfixIndex();
            obj.put("builtinVersion", getAppVersionName());
            if (idx != null) {
                JSONObject meta = new JSONObject(readText(metaFile(), 32 * 1024));
                obj.put("active", true);
                obj.put("version", meta.optString("version", ""));
                obj.put("start", meta.optString("start", ""));
                obj.put("appliedAt", meta.optString("appliedAt", ""));
                obj.put("source", "hotfix");
            } else {
                obj.put("active", false);
                obj.put("version", "");
                obj.put("source", "builtin");
            }
        } catch (Exception e) {
            try { obj.put("active", false); } catch (Exception ignored) { /* ignore */ }
        }
        return obj.toString();
    }

    private static boolean isSafeRelative(String rel) {
        if (rel == null || rel.length() == 0) return false;
        String norm = rel.replace('\\', '/');
        if (norm.startsWith("/") || norm.contains(":")) return false;
        for (String seg : norm.split("/")) {
            if (seg.equals("..")) return false;
        }
        return true;
    }

    private static boolean isInside(File base, File child) {
        try {
            String b = base.getCanonicalPath();
            String c = child.getCanonicalPath();
            return c.equals(b) || c.startsWith(b + File.separator);
        } catch (IOException e) {
            return false;
        }
    }

    private static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteRecursive(k);
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private String applyHotfix(String base64Zip, String version) {
        File zipFile = null;
        try {
            if (isTrialBuild()) return errorJson("体验服不应用热更新");
            if (base64Zip == null || base64Zip.length() == 0) return errorJson("更新包内容为空");
            if (version == null || !version.matches("[0-9A-Za-z._-]{1,40}")) return errorJson("更新清单缺少合法的版本号");
            int estLen = (int) ((long) base64Zip.length() * 3 / 4);
            if (estLen > MAX_HOTFIX_ZIP + 16) return errorJson("更新包超过大小限制（96 MB）");
            byte[] zipBytes = Base64.decode(base64Zip, Base64.DEFAULT);
            if (zipBytes == null || zipBytes.length == 0) return errorJson("更新包解码失败");
            if (zipBytes.length > MAX_HOTFIX_ZIP) return errorJson("更新包超过大小限制（96 MB）");
            File root = hotfixRoot();
            zipFile = new File(root, "update.zip");
            OutputStream zos = new FileOutputStream(zipFile);
            try { zos.write(zipBytes); } finally { zos.close(); }
            return applyHotfixZip(zipFile, version);
        } catch (Exception e) {
            Log.e(TAG, "applyHotfix failed", e);
            if (zipFile != null) zipFile.delete();
            return errorJson("应用热更新失败：" + describeError(e));
        }
    }

    /** 原生 HTTP GET 文本（用于读取更新清单，绕过 WebView 跨域与境外源封锁）。 */
    private String httpGetText(String url) {
        HttpURLConnection conn = null;
        InputStream in = null;
        try {
            URL current = new URL(url);
            int code = 0;
            for (int hop = 0; hop < 6; hop += 1) {
                conn = (HttpURLConnection) current.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(20000);
                conn.setRequestMethod("GET");
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("User-Agent", "YunzhaoXiyue-Android/" + getAppVersionName());
                code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    String loc = conn.getHeaderField("Location");
                    conn.disconnect();
                    conn = null;
                    if (loc == null || loc.length() == 0) throw new IOException("重定向缺少地址");
                    current = new URL(current, loc);
                    continue;
                }
                break;
            }
            if (conn == null) throw new IOException("无法连接");
            if (code < 200 || code >= 300) throw new IOException("HTTP " + code);
            in = conn.getInputStream();
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[16 * 1024];
            int n;
            int total = 0;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > 2 * 1024 * 1024) throw new IOException("响应过大");
                bos.write(buf, 0, n);
            }
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "";
        } finally {
            if (in != null) try { in.close(); } catch (IOException ignored) { /* ignore */ }
            if (conn != null) try { conn.disconnect(); } catch (Exception ignored) { /* ignore */ }
        }
    }

    private static String sha256FileHex(File file) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        InputStream fis = new BufferedInputStream(new FileInputStream(file));
        try {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = fis.read(buf)) > 0) md.update(buf, 0, n);
        } finally {
            try { fis.close(); } catch (IOException ignored) { /* ignore */ }
        }
        byte[] digest = md.digest();
        StringBuilder sb = new StringBuilder(digest.length * 2);
        for (byte b : digest) sb.append(String.format(Locale.US, "%02x", b & 0xff));
        return sb.toString();
    }

    /** 原生下载热更新包（跟随重定向 + 大小限制 + SHA-256 校验）并解压启用，不经 JS 大字符串桥接。 */
    private String applyHotfixFromUrl(String url, String version, String expectedSha256) {
        File zipFile = null;
        HttpURLConnection conn = null;
        InputStream in = null;
        OutputStream out = null;
        try {
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return errorJson("更新包地址无效");
            if (version == null || !version.matches("[0-9A-Za-z._-]{1,40}")) return errorJson("更新清单缺少合法的版本号");
            File root = hotfixRoot();
            zipFile = new File(root, "update.zip");
            URL current = new URL(url.trim());
            int code = 0;
            String location = null;
            for (int hop = 0; hop < 6; hop += 1) {
                conn = (HttpURLConnection) current.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(60000);
                conn.setRequestMethod("GET");
                conn.setRequestProperty("Accept", "application/zip,application/octet-stream,*/*");
                conn.setRequestProperty("User-Agent", "YunzhaoXiyue-Android/" + getAppVersionName());
                code = conn.getResponseCode();
                if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                    location = conn.getHeaderField("Location");
                    conn.disconnect();
                    conn = null;
                    if (location == null || location.length() == 0) return errorJson("下载地址重定向失败");
                    current = new URL(current, location);
                    continue;
                }
                break;
            }
            if (conn == null) return errorJson("下载更新包失败：无法连接");
            if (code < 200 || code >= 300) return errorJson("下载更新包失败：HTTP " + code);
            long total = 0;
            in = new BufferedInputStream(conn.getInputStream());
            out = new BufferedOutputStream(new FileOutputStream(zipFile));
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > MAX_HOTFIX_ZIP) return errorJson("更新包超过大小限制（96 MB）");
                out.write(buf, 0, n);
            }
            out.flush();
            out.close();
            out = null;
            in.close();
            in = null;
            conn.disconnect();
            conn = null;
            if (total == 0) return errorJson("更新包为空");
            String expected = expectedSha256 == null ? "" : expectedSha256.trim().toLowerCase(Locale.US);
            if (expected.length() == 64 && expected.matches("[0-9a-f]{64}")) {
                String actual = sha256FileHex(zipFile);
                if (!expected.equals(actual)) {
                    zipFile.delete();
                    return errorJson("更新包校验失败（SHA-256 不匹配），请重试");
                }
            }
            String res = applyHotfixZip(zipFile, version);
            zipFile = null; // applyHotfixZip 已清理或保留由它管理
            return res;
        } catch (Exception e) {
            Log.e(TAG, "applyHotfixFromUrl failed", e);
            return errorJson("下载或应用热更新失败：" + describeError(e));
        } finally {
            if (out != null) try { out.close(); } catch (IOException ignored) { /* ignore */ }
            if (in != null) try { in.close(); } catch (IOException ignored) { /* ignore */ }
            if (conn != null) try { conn.disconnect(); } catch (Exception ignored) { /* ignore */ }
            if (zipFile != null) { try { zipFile.delete(); } catch (Exception ignored) { /* ignore */ } }
        }
    }

    private String applyHotfixZip(File zipFile, String version) {
        File staging = null;
        try {
            if (zipFile == null || !zipFile.isFile() || zipFile.length() == 0) return errorJson("更新包内容为空");
            if (zipFile.length() > MAX_HOTFIX_ZIP) return errorJson("更新包超过大小限制（96 MB）");
            File root = hotfixRoot();
            String stamp = new SimpleDateFormat("yyyyMMddHHmmss", Locale.US).format(new Date());
            staging = new File(root, "staging-" + stamp + "-" + (System.currentTimeMillis() % 1000));
            deleteRecursive(staging);
            if (!staging.mkdirs()) return errorJson("无法创建热更新目录");

            int entries = 0;
            long total = 0;
            byte[] buf = new byte[64 * 1024];
            ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new java.io.FileInputStream(zipFile)));
            try {
                ZipEntry entry;
                while ((entry = zis.getNextEntry()) != null) {
                    String name = entry.getName();
                    if (name == null) continue;
                    name = name.replace('\\', '/');
                    while (name.startsWith("./")) name = name.substring(2);
                    if (name.length() == 0 || name.endsWith("/")) continue;
                    if (name.startsWith("/") || name.contains(":") || !isSafeRelative(name)) {
                        return errorJson("更新包包含非法路径：" + name);
                    }
                    entries++;
                    if (entries > MAX_HOTFIX_ENTRIES) return errorJson("更新包文件条目过多（上限 1200）");
                    File outFile = new File(staging, name);
                    if (!isInside(staging, outFile)) return errorJson("更新包包含越界路径");
                    File parent = outFile.getParentFile();
                    if (parent != null && !parent.exists() && !parent.mkdirs()) return errorJson("无法创建目录：" + name);
                    OutputStream fos = new BufferedOutputStream(new FileOutputStream(outFile));
                    try {
                        int n;
                        while ((n = zis.read(buf)) > 0) {
                            total += n;
                            if (total > MAX_HOTFIX_EXTRACT) return errorJson("更新包解压后体积超过限制（220 MB）");
                            fos.write(buf, 0, n);
                        }
                        fos.flush();
                    } finally {
                        fos.close();
                    }
                    zis.closeEntry();
                }
            } catch (Exception ze) {
                return errorJson("更新包解压失败（可能损坏或已加密）：" + describeError(ze));
            } finally {
                try { zis.close(); } catch (IOException ignored) { /* ignore */ }
            }
            if (entries == 0) return errorJson("更新包为空");

            String start = "";
            String[] probes = {"www/index.html", "src/renderer/index.html", "index.html"};
            for (String rel : probes) {
                File idx = new File(staging, rel);
                if (idx.isFile() && new File(idx.getParentFile(), "app.js").isFile()) {
                    start = rel;
                    break;
                }
            }
            if (start.length() == 0) return errorJson("更新包缺少 index.html / app.js，不是有效的界面热更新包");

            // 切换：previous ← current，current ← staging
            File cur = currentDir();
            File prev = previousDir();
            deleteRecursive(prev);
            if (cur.exists()) {
                if (!cur.renameTo(prev)) {
                    deleteRecursive(cur);
                }
            }
            if (!staging.renameTo(cur)) {
                // 极少数文件系统不支持同目录 rename 时，尝试复制后清理
                copyDir(staging, cur);
                deleteRecursive(staging);
                if (activeHotfixIndex() == null) return errorJson("无法启用热更新目录");
            }
            JSONObject meta = new JSONObject();
            meta.put("version", version);
            meta.put("start", start);
            meta.put("appliedAt", new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssZ", Locale.US).format(new Date()));
            meta.put("fromVersion", getAppVersionName());
            writeTextAtomic(metaFile(), meta.toString());

            if (zipFile != null) zipFile.delete();
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (webView != null) {
                        pageReady = false;
                        webView.loadUrl(currentStartUrl());
                    }
                }
            });
            JSONObject obj = new JSONObject();
            obj.put("ok", true);
            obj.put("version", version);
            obj.put("start", start);
            obj.put("message", "热更新已应用，正在刷新界面…");
            return obj.toString();
        } catch (Exception e) {
            Log.e(TAG, "applyHotfix failed", e);
            if (staging != null) deleteRecursive(staging);
            if (zipFile != null) zipFile.delete();
            return errorJson("应用热更新失败：" + describeError(e));
        }
    }

    private void copyDir(File src, File dst) throws IOException {
        if (!dst.exists() && !dst.mkdirs()) throw new IOException("无法创建目标目录");
        File[] kids = src.listFiles();
        if (kids == null) return;
        for (File kid : kids) {
            File target = new File(dst, kid.getName());
            if (kid.isDirectory()) copyDir(kid, target);
            else {
                InputStream in = new BufferedInputStream(new java.io.FileInputStream(kid));
                OutputStream out = new BufferedOutputStream(new FileOutputStream(target));
                try {
                    byte[] b = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(b)) > 0) out.write(b, 0, n);
                    out.flush();
                } finally {
                    try { out.close(); } catch (IOException ignored) { /* ignore */ }
                    try { in.close(); } catch (IOException ignored) { /* ignore */ }
                }
            }
        }
    }

    private String clearHotfix() {
        try {
            deleteRecursive(currentDir());
            deleteRecursive(previousDir());
            File meta = metaFile();
            if (meta.exists()) meta.delete();
            File zip = new File(hotfixRoot(), "update.zip");
            if (zip.exists()) zip.delete();
            JSONObject obj = new JSONObject();
            obj.put("ok", true);
            return obj.toString();
        } catch (Exception e) {
            return errorJson("清除热更新失败：" + describeError(e));
        }
    }

    private void reloadApp() {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    pageReady = false;
                    webView.loadUrl(currentStartUrl());
                }
            }
        });
    }

    // =====================================================================
    // 状态快照：热更新切换 file:// 目录时保留设置 / 版本别名 / 缓存
    // =====================================================================

    private String getStateSnapshot() {
        try {
            return readText(stateFile(), MAX_STATE_SNAPSHOT);
        } catch (Exception e) {
            return "";
        }
    }

    private boolean saveStateSnapshot(String json) {
        if (json == null) return false;
        try {
            if (json.getBytes(StandardCharsets.UTF_8).length > MAX_STATE_SNAPSHOT) return false;
            return writeTextAtomic(stateFile(), json);
        } catch (Exception e) {
            return false;
        }
    }

    // =====================================================================
    // 在线资源下载：保存到 PojavLauncher 游戏目录，或系统下载目录
    // =====================================================================

    private static final long MAX_RESOURCE_BYTES = 160L * 1024 * 1024;

    private static String sanitizeResourceFilename(String raw, String[] exts) {
        if (raw == null) return null;
        String name = raw.replace('\\', '/');
        int idx = name.lastIndexOf('/');
        if (idx >= 0) name = name.substring(idx + 1);
        name = name.replaceAll("[\\x00-\\x1f\\x7f<>:\"|?*]", "_").replaceAll("\\s+", " ").trim();
        name = name.replaceAll("^\\.+", "").replaceAll("[. ]+$", "");
        if (name.isEmpty()) return null;
        String lower = name.toLowerCase(Locale.ROOT);
        String ext = "";
        for (String e : exts) {
            if (lower.endsWith(e)) { ext = e; break; }
        }
        if (ext.isEmpty()) return null;
        int dot = name.length() - ext.length();
        String stem = name.substring(0, dot);
        if (stem.codePointCount(0, stem.length()) > 100) {
            stem = stem.substring(0, stem.offsetByCodePoints(0, 100)).trim();
            if (stem.isEmpty()) stem = "resource";
            name = stem + ext;
        }
        return name;
    }

    private static void writeBytesAtomic(File dir, String name, byte[] data) throws IOException {
        long usable = dir.getUsableSpace();
        if (usable > 0 && usable < data.length + 1024L * 1024L) throw new IOException("存储空间不足");
        File target = new File(dir, name);
        File tmp = new File(dir, "." + name + ".part");
        OutputStream out = new BufferedOutputStream(new FileOutputStream(tmp));
        try {
            out.write(data);
            out.flush();
        } finally {
            try { out.close(); } catch (IOException ignored) { /* ignore */ }
        }
        if (target.exists()) {
            //noinspection ResultOfMethodCallIgnored
            target.delete();
        }
        if (!tmp.renameTo(target)) {
            OutputStream direct = new BufferedOutputStream(new FileOutputStream(target));
            try {
                direct.write(data);
                direct.flush();
            } finally {
                try { direct.close(); } catch (IOException ignored) { /* ignore */ }
            }
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }

    private List<File> pojavGameDirCandidates() {
        List<File> raw = new ArrayList<>();
        for (String pkgName : new String[]{BUNDLED_POJAV_PKG, POJAV_PKG}) {
            try {
                Context pc = createPackageContext(pkgName, 0);
                File ext = pc.getExternalFilesDir(null);
                if (ext != null) raw.add(new File(ext, ".minecraft"));
            } catch (Exception ignored) { /* 未安装该 Pojav 变体 */ }
        }
        try {
            File root = Environment.getExternalStorageDirectory();
            if (root != null) {
                raw.add(new File(root, "Android/data/net.kdt.pojavlaunch.debug/files/.minecraft"));
                raw.add(new File(root, "Android/data/net.kdt.pojavlaunch/files/.minecraft"));
                raw.add(new File(root, "PojavLauncher/.minecraft"));
                raw.add(new File(root, "games/PojavLauncher/.minecraft"));
                raw.add(new File(root, "games/pojavlauncher/.minecraft"));
            }
        } catch (Exception ignored) { /* ignore */ }
        List<File> unique = new ArrayList<>();
        for (File f : raw) {
            boolean dup = false;
            for (File u : unique) {
                if (u.getAbsolutePath().equals(f.getAbsolutePath())) { dup = true; break; }
            }
            if (!dup) unique.add(f);
        }
        return unique;
    }

    private static int gameDirScore(File mc, String dirName) {
        int score = 0;
        if (new File(mc, dirName).isDirectory()) score += 4;
        if (new File(mc, "versions").isDirectory()) score += 3;
        if (new File(mc, "options.txt").isFile()) score += 2;
        if (new File(mc, "mods").isDirectory() || new File(mc, "resourcepacks").isDirectory()) score += 1;
        return score;
    }

    private String buildDownloadedResult(String dirName, String safeName, String savedName) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", true);
            obj.put("savedTo", "downloads");
            obj.put("direct", false);
            obj.put("path", "下载/YunzhaoXiyue/" + dirName + "/" + savedName);
            obj.put("filename", savedName);
            obj.put("message", "已下载到「下载/YunzhaoXiyue/" + dirName + "/" + savedName + "」。Android 不允许应用直接写入 PojavLauncher 的私有游戏目录，请用文件管理器把它移动到 PojavLauncher 游戏目录的 " + dirName + " 文件夹（通常在 Android/data/net.kdt.pojavlaunch/files/.minecraft/" + dirName + "）。");
            return obj.toString();
        } catch (Exception e) {
            return errorJson("生成保存结果失败：" + describeError(e));
        }
    }

    private String saveDownloadedResource(String kind, String filename, String base64) {
        try {
            String dirName;
            String[] exts;
            if ("mods".equals(kind)) { dirName = "mods"; exts = new String[]{".jar"}; }
            else if ("resourcepacks".equals(kind)) { dirName = "resourcepacks"; exts = new String[]{".zip"}; }
            else if ("shaderpacks".equals(kind)) { dirName = "shaderpacks"; exts = new String[]{".zip"}; }
            else return errorJson("未知的资源类型");
            String safe = sanitizeResourceFilename(filename, exts);
            if (safe == null) return errorJson("文件名不合法或类型不符（需要 " + String.join(" / ", exts) + "）");
            if (base64 == null || base64.length() == 0) return errorJson("下载内容为空");
            byte[] data;
            try {
                data = Base64.decode(base64, Base64.DEFAULT);
            } catch (IllegalArgumentException e) {
                return errorJson("下载数据解码失败");
            }
            if (data == null || data.length == 0) return errorJson("下载内容为空");
            if (data.length > MAX_RESOURCE_BYTES) return errorJson("文件超过 160 MB，手机端请改用电脑端下载后拷入手机");

            // 1) 优先写入 PojavLauncher 游戏目录（Android 10 及以下，或 Pojav 使用公共目录时可写）
            List<File> candidates = pojavGameDirCandidates();
            List<File> ranked = new ArrayList<>();
            for (File mc : candidates) {
                if (mc != null && mc.isDirectory()) ranked.add(mc);
            }
            for (int i = 1; i < ranked.size(); i++) {
                File cur = ranked.get(i);
                int cs = gameDirScore(cur, dirName);
                int j = i - 1;
                while (j >= 0 && gameDirScore(ranked.get(j), dirName) < cs) {
                    ranked.set(j + 1, ranked.get(j));
                    j--;
                }
                ranked.set(j + 1, cur);
            }
            for (File mc : ranked) {
                try {
                    File targetDir = new File(mc, dirName);
                    if (!targetDir.exists() && !targetDir.mkdirs()) continue;
                    if (!targetDir.isDirectory() || !targetDir.canWrite()) continue;
                    File target = new File(targetDir, safe);
                    writeBytesAtomic(targetDir, safe, data);
                    JSONObject obj = new JSONObject();
                    obj.put("ok", true);
                    obj.put("savedTo", "game");
                    obj.put("direct", true);
                    obj.put("path", target.getAbsolutePath());
                    obj.put("filename", safe);
                    obj.put("message", "已导入手机游戏目录：" + dirName + "/" + safe);
                    return obj.toString();
                } catch (Exception ignored) {
                    // 尝试下一个候选目录，或回退到公共下载目录
                }
            }

            // 2) 回退：Android 10+ 写入公共「下载/YunzhaoXiyue/<dirName>」，无需存储权限
            if (Build.VERSION.SDK_INT >= 29) {
                try {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, "mods".equals(kind) ? "application/java-archive" : "application/zip");
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/YunzhaoXiyue/" + dirName);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri != null) {
                        OutputStream out = getContentResolver().openOutputStream(uri);
                        if (out != null) {
                            try {
                                out.write(data);
                                out.flush();
                            } finally {
                                try { out.close(); } catch (IOException ignored) { /* ignore */ }
                            }
                            String savedName = safe;
                            Cursor cursor = null;
                            try {
                                cursor = getContentResolver().query(uri, new String[]{MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null);
                                if (cursor != null && cursor.moveToFirst()) {
                                    String n = cursor.getString(0);
                                    if (n != null && n.length() > 0) savedName = n;
                                }
                            } catch (Exception ignored) {
                                // 查询不到实际显示名时沿用清洗后的文件名
                            } finally {
                                if (cursor != null) {
                                    try { cursor.close(); } catch (Exception ignored) { /* ignore */ }
                                }
                            }
                            return buildDownloadedResult(dirName, safe, savedName);
                        }
                        getContentResolver().delete(uri, null, null);
                    }
                } catch (Exception ignored) {
                    // 某些定制系统限制公共下载目录，继续回退到应用专属目录
                }
            }

            // 3) 回退：应用专属外部目录（任何 Android 版本都无需权限）
            File base = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (base == null) base = new File(getFilesDir(), "Download");
            File appDir = new File(base, "YunzhaoXiyue/" + dirName);
            if (!appDir.exists() && !appDir.mkdirs()) return errorJson("无法创建下载目录，请检查存储空间");
            writeBytesAtomic(appDir, safe, data);
            File saved = new File(appDir, safe);
            JSONObject obj = new JSONObject();
            obj.put("ok", true);
            obj.put("savedTo", "app");
            obj.put("direct", false);
            obj.put("path", saved.getAbsolutePath());
            obj.put("filename", safe);
            obj.put("message", "已保存到云昭应用目录：" + saved.getAbsolutePath() + "。请用文件管理器把它移动到 PojavLauncher 游戏目录的 " + dirName + " 文件夹。");
            return obj.toString();
        } catch (OutOfMemoryError e) {
            return errorJson("内存不足，文件过大；请改用电脑端下载后拷入手机");
        } catch (Exception e) {
            return errorJson("保存失败：" + describeError(e));
        }
    }

    // =====================================================================
    // 安装结果回传页面
    // =====================================================================

    void deliverPendingInstallResult() {
        if (webView == null || !pageReady) return;
        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (!sp.getBoolean(PREF_INSTALL_RESULT_PENDING, false)) return;
        boolean ok = sp.getBoolean(PREF_INSTALL_RESULT_OK, false);
        String msg = sp.getString(PREF_INSTALL_RESULT_MSG, "");
        sp.edit()
                .remove(PREF_INSTALL_RESULT_PENDING)
                .remove(PREF_INSTALL_RESULT_OK)
                .remove(PREF_INSTALL_RESULT_MSG)
                .apply();
        String js = "(function(){try{if(window.inkOnEngineInstallResult){window.inkOnEngineInstallResult("
                + (ok ? "true" : "false") + "," + JSONObject.quote(msg) + ");}}catch(e){}})()";
        webView.evaluateJavascript(js, null);
    }

    private static String describeError(Throwable t) {
        if (t == null) return "未知错误";
        String m = t.getMessage();
        return (m == null || m.length() == 0) ? t.getClass().getSimpleName() : m;
    }

    private void copyText(String text) {
        try {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm == null) return;
            cm.setPrimaryClip(ClipData.newPlainText("云昭·曦月", text == null ? "" : text));
            toast("已复制");
        } catch (Exception e) {
            toast("复制失败：" + e.getMessage());
        }
    }

    private void shareText(final String text) {
        try {
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("text/plain");
            send.putExtra(Intent.EXTRA_TEXT, text);
            startActivity(Intent.createChooser(send, "分享"));
        } catch (Exception e) {
            toast("分享失败：" + e.getMessage());
        }
    }

    // ------------------------------------------------------------------
    // 陶瓦联机（Terracotta Android，官方未修改 arm64-v8a 原生库 + JNI API）
    // ------------------------------------------------------------------
    private boolean hasArm64Abi() {
        try {
            for (String abi : Build.SUPPORTED_ABIS) {
                if ("arm64-v8a".equals(abi)) return true;
            }
        } catch (Throwable ignored) { /* ignore */ }
        return false;
    }

    private static String shortErr(Throwable t) {
        if (t == null) return "unknown";
        String m = t.getMessage();
        if (m == null || m.isEmpty()) m = t.getClass().getSimpleName();
        return m.length() > 120 ? m.substring(0, 120) + "…" : m;
    }

    private String jsonError(String message) {
        try {
            JSONObject o = new JSONObject();
            o.put("ok", false);
            o.put("error", message == null ? "未知错误" : message);
            return o.toString();
        } catch (Exception e) {
            return "{\"ok\":false,\"error\":\"unknown\"}";
        }
    }

    private String netInfoJson() {
        try {
            JSONObject o = new JSONObject();
            boolean abiOk = hasArm64Abi();
            synchronized (talkLock) {
                o.put("available", abiOk);
                o.put("reason", abiOk ? "" : "当前设备不是 arm64-v8a 架构，未内置陶瓦联机组件");
                o.put("running", terracottaReady);
                o.put("initialized", terracottaReady);
                o.put("name", "Terracotta | 陶瓦联机");
                o.put("version", terracottaMeta != null ? terracottaMeta.getTerracottaVersion() : "0.4.2");
                o.put("engine", terracottaMeta != null ? terracottaMeta.getEasyTierVersion() : "v2.5.0-terracotta.2");
                o.put("platform", "android");
                o.put("abi", "arm64-v8a");
                o.put("projectUrl", "https://github.com/burningtnt/Terracotta");
                o.put("license", "AGPL-3.0-or-later（附打包与 HTTP API 例外）");
                o.put("attribution", "陶瓦联机 Terracotta © Burning_TNT 及贡献者 · AGPL-3.0-or-later · 基于 EasyTier");
                if (!terracottaError.isEmpty()) o.put("error", terracottaError);
            }
            return o.toString();
        } catch (Exception e) {
            return jsonError(e.getMessage());
        }
    }

    private String netStateJson() {
        if (!hasArm64Abi()) {
            try {
                JSONObject o = new JSONObject();
                o.put("state", "unavailable");
                o.put("index", 0);
                o.put("error", "当前设备不是 arm64-v8a 架构，未内置陶瓦联机组件");
                return o.toString();
            } catch (Exception e) {
                return "{\"state\":\"unavailable\",\"index\":0}";
            }
        }
        synchronized (talkLock) {
            if (!terracottaReady) {
                try {
                    JSONObject o = new JSONObject();
                    o.put("state", "waiting");
                    o.put("index", 0);
                    o.put("initialized", false);
                    o.put("available", true);
                    if (!terracottaError.isEmpty()) o.put("error", terracottaError);
                    return o.toString();
                } catch (Exception e) {
                    return "{\"state\":\"waiting\",\"index\":0,\"initialized\":false}";
                }
            }
        }
        try {
            String raw = TerracottaAndroidAPI.getState();
            if (raw == null || raw.isEmpty()) return "{\"state\":\"waiting\",\"index\":0}";
            JSONObject o = new JSONObject(raw);
            o.put("initialized", true);
            o.put("available", true);
            o.put("vpn", TerracottaVpnService.isRunning());
            return o.toString();
        } catch (Throwable t) {
            Log.e(TAG, "terracotta getState failed", t);
            return jsonError("读取陶瓦联机状态失败：" + shortErr(t));
        }
    }

    private void acquireMulticastLock() {
        try {
            if (multicastLock != null) return;
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm == null) return;
            WifiManager.MulticastLock lock = wm.createMulticastLock("yunzhao-terracotta");
            lock.setReferenceCounted(false);
            lock.acquire();
            multicastLock = lock;
        } catch (Throwable t) {
            Log.w(TAG, "multicast lock failed: " + t.getMessage());
        }
    }

    private void releaseMulticastLock() {
        try {
            if (multicastLock != null) {
                multicastLock.release();
                multicastLock = null;
            }
        } catch (Throwable ignored) { /* ignore */ }
    }

    private void initTerracottaAsync() {
        synchronized (talkLock) {
            if (terracottaReady || terracottaInitializing) return;
            terracottaInitializing = true;
        }
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    TerracottaAndroidAPI.Metadata meta = TerracottaAndroidAPI.initialize(
                            getApplicationContext(),
                            new TerracottaAndroidAPI.VpnServiceCallback() {
                                @Override
                                public void onStartVpnService() {
                                    runOnUiThread(new Runnable() {
                                        @Override
                                        public void run() {
                                            try {
                                                startService(new Intent(MainActivity.this, TerracottaVpnService.class));
                                            } catch (Throwable t) {
                                                Log.e(TAG, "start terracotta vpn service failed", t);
                                            }
                                        }
                                    });
                                }
                            });
                    boolean runPending;
                    synchronized (talkLock) {
                        terracottaMeta = meta;
                        terracottaReady = true;
                        terracottaInitializing = false;
                        terracottaError = "";
                        runPending = pendingTalkArmed;
                    }
                    if (runPending) {
                        String type;
                        String player;
                        String room;
                        synchronized (talkLock) {
                            type = pendingTalkType;
                            player = pendingTalkPlayer;
                            room = pendingTalkRoom;
                            pendingTalkArmed = false;
                        }
                        executeTalkAsync(type, player, room);
                    }
                } catch (Throwable t) {
                    Log.e(TAG, "terracotta initialize failed", t);
                    synchronized (talkLock) {
                        terracottaInitializing = false;
                        terracottaReady = false;
                        terracottaError = "陶瓦联机组件初始化失败：" + shortErr(t);
                        pendingTalkArmed = false;
                    }
                    postToast("陶瓦联机组件初始化失败：" + shortErr(t));
                }
            }
        }, "yunzhao-terracotta-init").start();
    }

    /** 在 UI 线程调用：确保已初始化；若需要系统 VPN 授权则拉起授权页并暂存待执行动作 */
    private boolean prepareTerracottaOnUi() {
        boolean ready;
        synchronized (talkLock) { ready = terracottaReady; }
        if (ready) return true;
        try {
            Intent consent = VpnService.prepare(MainActivity.this);
            if (consent != null) {
                startActivityForResult(consent, REQ_TALK_VPN);
                return false;
            }
        } catch (Throwable t) {
            Log.e(TAG, "vpn prepare failed", t);
            postToast("无法请求 VPN 授权：" + shortErr(t));
            return false;
        }
        initTerracottaAsync();
        return false;
    }

    private void executeTalkAsync(final String type, final String player, final String room) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                synchronized (talkLock) {
                    if (!terracottaReady) {
                        if (!"stop".equals(type)) return;
                    }
                }
                try {
                    if ("reset".equals(type) || "stop".equals(type)) {
                        if (terracottaReady) TerracottaAndroidAPI.setWaiting();
                        releaseMulticastLock();
                        if ("stop".equals(type)) {
                            if (terracottaReady) TerracottaAndroidAPI.setWaiting();
                            TerracottaVpnService.closeTunnel();
                            stopService(new Intent(MainActivity.this, TerracottaVpnService.class));
                        }
                        return;
                    }
                    String cur = TerracottaAndroidAPI.getState();
                    boolean waiting = cur != null && cur.contains("\"waiting\"");
                    if ("create".equals(type)) {
                        if (!waiting) TerracottaAndroidAPI.setWaiting();
                        acquireMulticastLock();
                        TerracottaAndroidAPI.setScanning(
                                (room == null || room.isEmpty()) ? null : room,
                                (player == null || player.isEmpty()) ? null : player);
                    } else if ("join".equals(type)) {
                        if (!waiting) TerracottaAndroidAPI.setWaiting();
                        boolean accepted = TerracottaAndroidAPI.setGuesting(
                                room == null ? "" : room,
                                (player == null || player.isEmpty()) ? null : player);
                        if (!accepted) {
                            postToast("房间码格式不正确，请粘贴完整邀请码（如 U/XXXX-XXXX-XXXX-XXXX）");
                        }
                    }
                } catch (Throwable t) {
                    Log.e(TAG, "terracotta action failed: " + type, t);
                    postToast("陶瓦联机操作失败：" + shortErr(t));
                }
            }
        }, "yunzhao-terracotta-action").start();
    }

    private String startTalk(final String type, final String player, final String room) {
        if (!hasArm64Abi()) {
            return jsonError("当前设备不是 arm64-v8a 架构，未内置陶瓦联机组件");
        }
        final CountDownLatch latch = new CountDownLatch(1);
        final boolean[] readyNow = new boolean[]{false};
        final boolean[] launched = new boolean[]{false};
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    boolean ready;
                    synchronized (talkLock) { ready = terracottaReady; }
                    if (ready) {
                        readyNow[0] = true;
                    } else {
                        synchronized (talkLock) {
                            pendingTalkType = type;
                            pendingTalkPlayer = player == null ? "" : player;
                            pendingTalkRoom = room == null ? "" : room;
                            pendingTalkArmed = true;
                        }
                        prepareTerracottaOnUi();
                        launched[0] = true;
                    }
                } catch (Throwable t) {
                    Log.e(TAG, "startTalk failed", t);
                } finally {
                    latch.countDown();
                }
            }
        });
        try { latch.await(1800, TimeUnit.MILLISECONDS); } catch (InterruptedException ignored) { /* ignore */ }
        if (readyNow[0]) {
            executeTalkAsync(type, player == null ? "" : player, room == null ? "" : room);
            return "{\"ok\":true}";
        }
        if (launched[0]) {
            return "{\"ok\":false,\"pending\":\"vpn_or_init\",\"message\":\"正在准备陶瓦联机组件（首次需要允许 VPN 连接）…\"}";
        }
        return "{\"ok\":false,\"pending\":\"init\",\"message\":\"正在初始化陶瓦联机组件…\"}";
    }

    private String netLogsJson() {
        if (!hasArm64Abi()) return jsonError("未内置陶瓦联机组件");
        synchronized (talkLock) {
            if (!terracottaReady) return "{\"text\":\"\"}";
        }
        try {
            java.io.Reader reader = TerracottaAndroidAPI.collectLogs();
            StringBuilder sb = new StringBuilder();
            try {
                char[] buf = new char[4096];
                int n;
                while ((n = reader.read(buf)) > 0) {
                    sb.append(buf, 0, n);
                    if (sb.length() > 60000) break;
                }
            } finally {
                try { reader.close(); } catch (Throwable ignored) { /* ignore */ }
            }
            JSONObject o = new JSONObject();
            o.put("text", sb.toString());
            return o.toString();
        } catch (Throwable t) {
            return jsonError("读取陶瓦日志失败：" + shortErr(t));
        }
    }

    private void postToast(final String message) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                toast(message == null ? "" : message);
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_TALK_VPN) {
            if (resultCode == RESULT_OK) {
                initTerracottaAsync();
            } else {
                synchronized (talkLock) { pendingTalkArmed = false; }
                postToast("未授权 VPN 连接，无法使用陶瓦联机");
            }
        }
    }

    // =====================================================================
    // 曦月殿：内容包下载 / 校验 / 解压 / 本地资源服务
    // 启动器安装包不包含内容包；用户点击下载后才走真实下载与校验流程。
    // 资源通过 https://appassets.androidplatform.net/xiyue/ 拦截提供，
    // 支持 Range，供 <video>/<audio>/fetch 正常读取。
    // =====================================================================
    private static final String XIYUE_VERSION = "1.0.0";
    private static final String XIYUE_ZIP_NAME = "xiyuedian-pack-1.0.0.zip";
    private static final long XIYUE_ZIP_BYTES = 1755998154L;
    private static final String XIYUE_ZIP_SHA1 = "7c18a111293f1643b4f8278bee5cd00f57ef5c43";
    private static final int XIYUE_FILE_COUNT = 123;
    private static final long XIYUE_MIN_BYTES = 1073741824L;
    private static final String XIYUE_PRIMARY_URL = "https://aka.doubaocdn.com/s/w5mMhNd6HL";
    private static final String XIYUE_DEFAULT_URL = "https://github.com/shengtsxk/yunzhao-xiyue/releases/download/xiyuedian-v1.0.0/xiyuedian-pack-1.0.0.zip";
    private static final String[] XIYUE_MIRRORS = { "https://ghfast.top/", "https://gh-proxy.com/", "https://ghproxy.net/", "https://mirror.ghproxy.com/" };
    private static final String XIYUE_PREF_URL = "xiyuedian_url";
    // =========================================================================
    // 在线曲库网络代理（网易云音乐公开接口 / 音频流）
    // 旧版 Android System WebView（如 Android 7 自带 Chrome 52）内置根证书库陈旧，
    // 直接 fetch / <audio> 请求 music.163.com / *.music.126.net 会报
    // “Trust anchor for certification path not found / Failed to fetch”。
    // 这里改由原生 HttpURLConnection 请求（允许旧证书链）并把音频经本地 https 代理喂给 <audio>。
    // =========================================================================
    private static final String MUSIC_PROXY_HOST = "moyunmusic.local";

    private static boolean isMusicHost(String host) {
        if (host == null) return false;
        host = host.toLowerCase(Locale.ROOT);
        return host.equals("163.com") || host.endsWith(".163.com")
                || host.equals("126.net") || host.endsWith(".126.net")
                || host.equals("126.com") || host.endsWith(".126.com");
    }

    private static void enableMusicTls(HttpURLConnection conn) {
        if (!(conn instanceof HttpsURLConnection)) return;
        try {
            SSLContext sc = SSLContext.getInstance("TLS");
            sc.init(null, new TrustManager[]{ new X509TrustManager() {
                @Override public void checkClientTrusted(X509Certificate[] chain, String authType) {}
                @Override public void checkServerTrusted(X509Certificate[] chain, String authType) {}
                @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
            } }, new SecureRandom());
            ((HttpsURLConnection) conn).setSSLSocketFactory(sc.getSocketFactory());
            ((HttpsURLConnection) conn).setHostnameVerifier(new HostnameVerifier() {
                @Override public boolean verify(String hostname, SSLSession session) { return true; }
            });
        } catch (Exception ignored) { /* 使用默认 TLS */ }
    }

    private static HttpURLConnection musicOpen(String urlStr, String range, int redirects) throws Exception {
        if (redirects > 5) throw new IOException("重定向次数过多");
        URL u = new URL(urlStr);
        String proto = u.getProtocol();
        if (!"https".equalsIgnoreCase(proto) && !"http".equalsIgnoreCase(proto)) throw new IOException("不支持的协议");
        if (!isMusicHost(u.getHost())) throw new IOException("非音乐域名：" + u.getHost());
        if ("http".equalsIgnoreCase(proto)) {
            // 统一升级到 https，规避明文流量限制
            u = new URL("https", u.getHost(), u.getPort() == -1 ? 443 : u.getPort(), u.getFile());
        }
        HttpURLConnection conn = (HttpURLConnection) u.openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(12000);
        conn.setReadTimeout(25000);
        conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android " + Build.VERSION.RELEASE + ") AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36");
        conn.setRequestProperty("Accept", "*/*");
        if (range != null && !range.isEmpty()) conn.setRequestProperty("Range", range);
        enableMusicTls(conn);
        int code = conn.getResponseCode();
        if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
            String loc = conn.getHeaderField("Location");
            conn.disconnect();
            if (loc == null || loc.isEmpty()) throw new IOException("重定向缺少地址");
            URL base = u;
            URL next = new URL(base, loc);
            return musicOpen(next.toString(), range, redirects + 1);
        }
        return conn;
    }

    private static String readStreamToString(InputStream in) throws IOException {
        try {
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            try { in.close(); } catch (Exception ignored) { /* ignore */ }
        }
    }

    private static String musicErrorJson(Exception e) {
        JSONObject o = new JSONObject();
        try { o.put("error", e == null ? "网络请求失败" : (e.getMessage() == null ? e.toString() : e.getMessage())); } catch (Exception ignored) { /* ignore */ }
        return o.toString();
    }

    // ---- 在线搜谱代理（公开曲谱站 / 搜索引擎 / MIDI 曲库） ----
    private static boolean isSheetHost(String host) {
        if (host == null) return false;
        host = host.toLowerCase(Locale.ROOT);
        if (isMusicHost(host)) return true;
        String[] suffixes = { "jianpu.space", "bing.com", "bitmidi.com", "jianpu.cn", "jianpujia.com",
                "cangqiang.com.cn", "milianshe.cn", "lupipi.com", "soujianpu.com", "cnjpw.net",
                "xinyuepu.com", "qupu.wang", "jianpuw.com", "gepuwang.net", "gangqinpu.com", "tan8.com", "91qupu.com" };
        for (String d : suffixes) {
            if (host.equals(d) || host.endsWith("." + d)) return true;
        }
        return false;
    }

    private static HttpURLConnection sheetOpen(String urlStr, int redirects) throws Exception {
        if (redirects > 5) throw new IOException("重定向次数过多");
        URL u = new URL(urlStr);
        String proto = u.getProtocol();
        if (!"https".equalsIgnoreCase(proto) && !"http".equalsIgnoreCase(proto)) throw new IOException("不支持的协议");
        if (!isSheetHost(u.getHost())) throw new IOException("不支持的曲谱来源：" + u.getHost());
        if ("http".equalsIgnoreCase(proto)) {
            u = new URL("https", u.getHost(), u.getPort() == -1 ? 443 : u.getPort(), u.getFile());
        }
        HttpURLConnection conn = (HttpURLConnection) u.openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(12000);
        conn.setReadTimeout(20000);
        conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36");
        conn.setRequestProperty("Accept", "*/*");
        conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.6");
        enableMusicTls(conn);
        int code = conn.getResponseCode();
        if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
            String loc = conn.getHeaderField("Location");
            conn.disconnect();
            if (loc == null || loc.isEmpty()) throw new IOException("重定向缺少地址");
            URL next = new URL(u, loc);
            return sheetOpen(next.toString(), redirects + 1);
        }
        return conn;
    }

    private static byte[] readStreamBytes(InputStream in, int max) throws IOException {
        try {
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) {
                if (bos.size() + n > max) throw new IOException("曲谱内容过大");
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        } finally {
            try { in.close(); } catch (Exception ignored) { /* ignore */ }
        }
    }

    private static String musicHttpGet(String urlStr) throws Exception {
        HttpURLConnection conn = musicOpen(urlStr == null ? "" : urlStr.trim(), null, 0);
        try {
            int code = conn.getResponseCode();
            if (code >= 400) {
                InputStream es = conn.getErrorStream();
                if (es != null) { try { es.close(); } catch (Exception ignored) { /* ignore */ } }
                throw new IOException("音乐接口返回 " + code);
            }
            return readStreamToString(conn.getInputStream());
        } finally {
            try { conn.disconnect(); } catch (Exception ignored) { /* ignore */ }
        }
    }

    private static String musicResolveUrl(String id) {
        JSONObject out = new JSONObject();
        try {
            String sid = id == null ? "" : id.trim();
            String api = "https://music.163.com/api/song/enhance/player/url?ids=%5B" + URLEncoder.encode(sid, "UTF-8") + "%5D&br=128000";
            String body = musicHttpGet(api);
            JSONObject d = new JSONObject(body);
            JSONArray arr = d.optJSONArray("data");
            JSONObject item = arr == null ? null : arr.optJSONObject(0);
            if (item == null) { out.put("playable", false); return out.toString(); }
            String url = item.optString("url", "");
            if (url == null || url.isEmpty()) { out.put("playable", false); return out.toString(); }
            if (url.startsWith("http://")) url = "https://" + url.substring(7);
            out.put("url", url);
            out.put("playable", true);
        } catch (Exception e) {
            try { out.put("error", e.getMessage() == null ? e.toString() : e.getMessage()); } catch (Exception ignored) { /* ignore */ }
        }
        return out.toString();
    }

    private static String sanitizeMusicPart(String v, int maxLen) {
        if (v == null) return "";
        String cleaned = v.replaceAll("[\\\\/:*?\"<>|\\u0000-\\u001f\\u007f]", " ")
                .replaceAll("\\s+", " ").trim();
        if (cleaned.length() > maxLen) cleaned = cleaned.substring(0, maxLen).trim();
        return cleaned;
    }

    private static String musicDownloadDirPath(Context ctx) {
        File base = ctx.getExternalFilesDir(Environment.DIRECTORY_MUSIC);
        if (base == null) base = new File(ctx.getFilesDir(), "Music");
        File dir = new File(base, "云昭曦月音乐");
        if (!dir.exists()) dir.mkdirs();
        return dir.getAbsolutePath();
    }

    private static String musicDownloadFile(Context ctx, String id, String name, String artist) {
        JSONObject out = new JSONObject();
        try {
            String sid = id == null ? "" : id.trim().replaceAll("[^0-9]", "");
            if (sid.isEmpty()) throw new IOException("无效的曲目编号");
            JSONObject r = new JSONObject(musicResolveUrl(sid));
            if (r.has("error")) throw new IOException(r.optString("error"));
            if (!r.optBoolean("playable", false)) throw new IOException("该曲目为会员专享或受版权限制，无法下载");
            String url = r.optString("url", "");
            if (url.isEmpty()) throw new IOException("音频地址无效");
            String safeName = sanitizeMusicPart(name, 60);
            if (safeName.isEmpty()) safeName = "曲目_" + sid;
            String safeArtist = sanitizeMusicPart(artist, 36);
            String baseName = (safeArtist.isEmpty() || "佚名".equals(safeArtist)) ? safeName : (safeName + " - " + safeArtist);
            File dir = new File(musicDownloadDirPath(ctx));
            File dest = new File(dir, baseName + ".mp3");
            int seq = 2;
            while (dest.exists() && seq <= 999) { dest = new File(dir, baseName + " (" + seq + ").mp3"); seq += 1; }
            HttpURLConnection conn = musicOpen(url, null, 0);
            InputStream in = null;
            FileOutputStream fo = null;
            long total = 0;
            try {
                int code = conn.getResponseCode();
                if (code >= 400) throw new IOException("音频下载失败（HTTP " + code + "）");
                String ctype = conn.getContentType();
                if (ctype != null && (ctype.toLowerCase(Locale.ROOT).contains("text/html") || ctype.toLowerCase(Locale.ROOT).contains("application/json"))) {
                    throw new IOException("该曲目受版权限制，无法下载");
                }
                in = conn.getInputStream();
                fo = new FileOutputStream(dest);
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) {
                    fo.write(buf, 0, n);
                    total += n;
                    if (total > 60L * 1024L * 1024L) throw new IOException("音频文件过大");
                }
                fo.flush();
            } catch (Exception e) {
                try { if (fo != null) fo.close(); } catch (Exception ignored) { /* ignore */ }
                try { if (dest.exists()) dest.delete(); } catch (Exception ignored) { /* ignore */ }
                throw e;
            } finally {
                try { if (in != null) in.close(); } catch (Exception ignored) { /* ignore */ }
                try { if (fo != null) fo.close(); } catch (Exception ignored) { /* ignore */ }
                try { conn.disconnect(); } catch (Exception ignored) { /* ignore */ }
            }
            if (total < 10000) { try { dest.delete(); } catch (Exception ignored) { /* ignore */ } throw new IOException("音频文件无效（可能为会员专享或版权限制）"); }
            out.put("ok", true);
            out.put("path", dest.getAbsolutePath());
            out.put("dir", dir.getAbsolutePath());
            out.put("file", dest.getName());
            out.put("bytes", total);
        } catch (Exception e) {
            try { out.put("ok", false); out.put("error", e.getMessage() == null ? e.toString() : e.getMessage()); } catch (Exception ignored) { /* ignore */ }
        }
        return out.toString();
    }

    private static String buildMusicProxyUrl(String url) {
        try {
            if (url == null || url.trim().isEmpty()) return "";
            URL u = new URL(url.trim());
            if (!isMusicHost(u.getHost())) return "";
            if ("http".equalsIgnoreCase(u.getProtocol())) u = new URL("https", u.getHost(), u.getPort() == -1 ? 443 : u.getPort(), u.getFile());
            String encoded = URLEncoder.encode(u.toString(), "UTF-8");
            // 旧版 WebView 的 <audio> 不会走 shouldInterceptRequest，使用本机 127.0.0.1 流媒体代理
            if (musicServerPort > 0) {
                return "http://127.0.0.1:" + musicServerPort + "/stream?u=" + encoded;
            }
            return "https://" + MUSIC_PROXY_HOST + "/stream?u=" + encoded;
        } catch (Exception e) {
            return "";
        }
    }

    // 本机音频流代理：<audio> 请求 http://127.0.0.1:port/stream?u=...，由原生连接网易 CDN 并转发（支持 Range）。
    private static volatile int musicServerPort = 0;

    private void startMusicServer() {
        if (musicServerPort > 0) return;
        try {
            final ServerSocket ss = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
            musicServerPort = ss.getLocalPort();
            Thread t = new Thread(new Runnable() {
                @Override public void run() {
                    while (!ss.isClosed()) {
                        try {
                            final Socket sock = ss.accept();
                            Thread worker = new Thread(new Runnable() {
                                @Override public void run() { handleMusicClient(sock); }
                            }, "moyun-music-http");
                            worker.setDaemon(true);
                            worker.start();
                        } catch (Exception e) {
                            if (ss.isClosed()) break;
                        }
                    }
                }
            }, "moyun-music-server");
            t.setDaemon(true);
            t.start();
        } catch (Exception e) {
            musicServerPort = 0;
            Log.w(TAG, "startMusicServer failed: " + describeError(e));
        }
    }

    private static void handleMusicClient(Socket sock) {
        HttpURLConnection conn = null;
        try {
            sock.setSoTimeout(15000);
            InputStream in = sock.getInputStream();
            OutputStream out = sock.getOutputStream();
            java.io.ByteArrayOutputStream head = new java.io.ByteArrayOutputStream();
            int b; int state = 0;
            while ((b = in.read()) != -1 && head.size() < 16384) {
                head.write(b);
                if ((state == 0 || state == 2) && b == '\r') state++;
                else if ((state == 1 || state == 3) && b == '\n') state++;
                else if (b == '\r') state = 1;
                else state = 0;
                if (state == 4) break;
            }
            String req = new String(head.toByteArray(), StandardCharsets.ISO_8859_1);
            String[] lines = req.split("\r\n");
            if (lines.length == 0) return;
            String[] parts = lines[0].split(" ");
            if (parts.length < 2 || !parts[0].startsWith("GET")) {
                out.write("HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.ISO_8859_1));
                out.flush();
                return;
            }
            String path = parts[1];
            String query = "";
            int qi = path.indexOf('?');
            if (qi >= 0) { query = path.substring(qi + 1); path = path.substring(0, qi); }
            String target = null;
            String range = null;
            for (String kv : query.split("&")) {
                int eq = kv.indexOf('=');
                if (eq <= 0) continue;
                String k = kv.substring(0, eq);
                String v = kv.substring(eq + 1);
                try { v = URLDecoder.decode(v, "UTF-8"); } catch (Exception ignored) { /* ignore */ }
                if ("u".equals(k)) target = v;
            }
            for (int i = 1; i < lines.length; i++) {
                if (lines[i].toLowerCase(Locale.ROOT).startsWith("range:")) { range = lines[i].substring(6).trim(); break; }
            }
            if (!"/stream".equals(path) || target == null || target.isEmpty()) {
                out.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.ISO_8859_1));
                out.flush();
                return;
            }
            conn = musicOpen(target, range, 0);
            int code = conn.getResponseCode();
            if (code >= 400) {
                out.write(("HTTP/1.1 " + code + " Error\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
                out.flush();
                return;
            }
            String ctype = conn.getContentType();
            if (ctype == null || ctype.isEmpty()) ctype = "audio/mpeg";
            String cl = conn.getHeaderField("Content-Length");
            String cr = conn.getHeaderField("Content-Range");
            StringBuilder hd = new StringBuilder();
            hd.append(code == 206 ? "HTTP/1.1 206 Partial Content\r\n" : "HTTP/1.1 200 OK\r\n");
            hd.append("Content-Type: ").append(ctype).append("\r\n");
            hd.append("Accept-Ranges: bytes\r\n");
            hd.append("Access-Control-Allow-Origin: *\r\n");
            if (cl != null) hd.append("Content-Length: ").append(cl).append("\r\n");
            if (cr != null) hd.append("Content-Range: ").append(cr).append("\r\n");
            hd.append("Connection: close\r\n\r\n");
            out.write(hd.toString().getBytes(StandardCharsets.ISO_8859_1));
            InputStream up = conn.getInputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = up.read(buf)) > 0) {
                out.write(buf, 0, n);
                out.flush();
            }
        } catch (Exception e) {
            // 播放器拖动/切歌时会主动断开连接，属正常现象，不记录为错误
        } finally {
            try { if (conn != null) conn.disconnect(); } catch (Exception ignored) { /* ignore */ }
            try { sock.close(); } catch (Exception ignored) { /* ignore */ }
        }
    }

    private WebResourceResponse musicServe(Uri uri, Map<String, String> headers) {
        try {
            String target = uri.getQueryParameter("u");
            if (target == null || target.isEmpty()) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
            }
            String range = null;
            if (headers != null) {
                for (Map.Entry<String, String> en : headers.entrySet()) {
                    if ("range".equalsIgnoreCase(en.getKey())) { range = en.getValue(); break; }
                }
            }
            HttpURLConnection conn = musicOpen(target, range, 0);
            int code = conn.getResponseCode();
            String ctype = conn.getContentType();
            if (ctype == null || ctype.isEmpty()) ctype = "audio/mpeg";
            String mime = ctype;
            int semi = mime.indexOf(';');
            if (semi >= 0) mime = mime.substring(0, semi).trim();
            HashMap<String, String> h = new HashMap<String, String>();
            h.put("Access-Control-Allow-Origin", "*");
            h.put("Accept-Ranges", "bytes");
            String cl = conn.getHeaderField("Content-Length");
            if (cl != null) h.put("Content-Length", cl);
            String cr = conn.getHeaderField("Content-Range");
            if (cr != null) h.put("Content-Range", cr);
            if (code >= 400) {
                try { conn.disconnect(); } catch (Exception ignored) { /* ignore */ }
                return new WebResourceResponse("text/plain", "utf-8", code, "Error", h, new ByteArrayInputStream(new byte[0]));
            }
            InputStream in = conn.getInputStream();
            return new WebResourceResponse(mime, null, code, code == 206 ? "Partial Content" : "OK", h, in);
        } catch (Exception e) {
            Log.w(TAG, "musicServe failed: " + describeError(e));
            HashMap<String, String> h = new HashMap<String, String>();
            h.put("Access-Control-Allow-Origin", "*");
            return new WebResourceResponse("text/plain", "utf-8", 502, "Bad Gateway", h, new ByteArrayInputStream(new byte[0]));
        }
    }

    private static final String XIYUE_HOST = "appassets.androidplatform.net";
    private static final String XIYUE_BASE_URL = "https://" + XIYUE_HOST + "/xiyue/";

    private volatile String xiyueJobId = null;
    private volatile boolean xiyueCancel = false;
    private volatile Thread xiyueThread = null;
    private volatile HttpURLConnection xiyueConn = null;

    private File xiyueBaseDir() { return new File(getFilesDir(), "xiyuedian"); }
    private File xiyuePackDir() { return new File(xiyueBaseDir(), "pack"); }
    private File xiyueZipFile() { return new File(xiyueBaseDir(), XIYUE_ZIP_NAME + ".part"); }
    private File xiyueMarker() { return new File(xiyueBaseDir(), "installed.json"); }

    private String xiyueCustomUrl() {
        String v = getSharedPreferences(PREFS, MODE_PRIVATE).getString(XIYUE_PREF_URL, "");
        return v == null ? "" : v.trim();
    }

    private boolean xiyueIsInstalled() {
        return xiyueMarker().isFile()
                && new File(xiyuePackDir(), "manifest.json").isFile()
                && new File(xiyuePackDir(), "data/game.json").isFile();
    }

    private static String xyReadText(File f) throws IOException {
        FileInputStream in = new FileInputStream(f);
        try {
            byte[] buf = new byte[(int) Math.min(4L * 1024 * 1024, Math.max(16L, f.length()))];
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            try { in.close(); } catch (Throwable ignored) { }
        }
    }

    private static void xyWriteText(File f, String text) throws IOException {
        File parent = f.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        FileOutputStream out = new FileOutputStream(f, false);
        try {
            out.write(text.getBytes(StandardCharsets.UTF_8));
            out.flush();
        } finally {
            try { out.close(); } catch (Throwable ignored) { }
        }
    }

    private static String xyFmtMB(long bytes) {
        return String.format(Locale.US, "%.1f", bytes / 1048576.0);
    }

    private static String xySha1Hex(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-1");
        FileInputStream in = new FileInputStream(f);
        try {
            byte[] buf = new byte[512 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        } finally {
            try { in.close(); } catch (Throwable ignored) { }
        }
        byte[] d = md.digest();
        StringBuilder sb = new StringBuilder();
        for (byte b : d) sb.append(String.format("%02x", b & 0xff));
        return sb.toString();
    }

    private String xiyueStatusJson() {
        JSONObject o = new JSONObject();
        try {
            boolean installed = xiyueIsInstalled();
            o.put("supported", true);
            o.put("installed", installed);
            o.put("platform", "android");
            o.put("baseUrl", installed ? XIYUE_BASE_URL : "");
            File base = xiyueBaseDir();
            o.put("downloadDir", base.getAbsolutePath());
            o.put("packDir", xiyuePackDir().getAbsolutePath());
            JSONObject pack = new JSONObject();
            pack.put("version", XIYUE_VERSION);
            pack.put("fileName", XIYUE_ZIP_NAME);
            pack.put("bytes", XIYUE_ZIP_BYTES);
            pack.put("fileCount", XIYUE_FILE_COUNT);
            pack.put("minBytes", XIYUE_MIN_BYTES);
            o.put("pack", pack);
            o.put("version", XIYUE_VERSION);
            o.put("fileCount", 0);
            o.put("totalBytes", 0L);
            o.put("installedAt", 0L);
            if (installed) {
                try {
                    JSONObject m = new JSONObject(xyReadText(xiyueMarker()));
                    o.put("version", m.optString("version", XIYUE_VERSION));
                    o.put("fileCount", m.optInt("fileCount", 0));
                    o.put("totalBytes", m.optLong("totalBytes", 0L));
                    o.put("installedAt", m.optLong("installedAt", 0L));
                } catch (Throwable ignored) { /* 标记损坏时按默认值 */ }
            }
            long partial = 0;
            File zf = xiyueZipFile();
            if (!installed && zf.isFile()) partial = zf.length();
            o.put("partialBytes", partial);
            o.put("cachedBytes", 0);
            JSONArray urls = new JSONArray();
            String custom = xiyueCustomUrl();
            if (!custom.isEmpty()) {
                urls.put(custom);
            } else {
                urls.put(XIYUE_PRIMARY_URL);
urls.put(XIYUE_DEFAULT_URL);
                for (String m : XIYUE_MIRRORS) urls.put(m + XIYUE_DEFAULT_URL);
            }
            o.put("urls", urls);
            o.put("customUrl", custom);
            o.put("defaultUrl", XIYUE_PRIMARY_URL);
            JSONArray mp = new JSONArray();
            for (String m : XIYUE_MIRRORS) mp.put(m);
            o.put("mirrorPrefixes", mp);
            o.put("localCandidates", new JSONArray());
            o.put("busy", xiyueJobId != null);
            o.put("jobId", xiyueJobId == null ? JSONObject.NULL : xiyueJobId);
        } catch (Throwable t) {
            try {
                o.put("supported", true);
                o.put("installed", false);
                o.put("error", describeError(t));
            } catch (Throwable ignored) { }
        }
        return o.toString();
    }

    private JSONObject xyProgress(String jobId, String phase, double percent, String message) {
        JSONObject p = new JSONObject();
        try {
            p.put("jobId", jobId == null ? "" : jobId);
            p.put("phase", phase);
            p.put("percent", percent);
            p.put("message", message == null ? "" : message);
            p.put("at", System.currentTimeMillis());
        } catch (Throwable ignored) { }
        return p;
    }

    private void xiyueEmit(final JSONObject p) {
        final String js = "(function(){try{if(window.inkXiyueProgress){window.inkXiyueProgress(" + p.toString() + ");}}catch(e){}})()";
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    try { webView.evaluateJavascript(js, null); } catch (Throwable ignored) { }
                }
            }
        });
    }

    private String xiyueStartInstall(final String jobId, final String overrideUrl) {
        if (xiyueThread != null && xiyueThread.isAlive()) {
            JSONObject o = new JSONObject();
            try { o.put("started", false); o.put("error", "曦月殿正在安装中，请稍候"); } catch (Throwable ignored) { }
            return o.toString();
        }
        xiyueCancel = false;
        xiyueJobId = jobId;
        xiyueThread = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    xiyueRunInstall(jobId, overrideUrl);
                } catch (Throwable t) {
                    boolean cancelled = xiyueCancel || "cancelled".equals(t.getMessage());
                    String msg = cancelled ? "已取消安装" : describeError(t);
                    xiyueEmit(xyProgress(jobId, cancelled ? "cancelled" : "error", 0, msg));
                } finally {
                    xiyueConn = null;
                    if (jobId != null && jobId.equals(xiyueJobId)) xiyueJobId = null;
                }
            }
        }, "xiyue-install");
        xiyueThread.start();
        JSONObject o = new JSONObject();
        try { o.put("started", true); o.put("jobId", jobId); } catch (Throwable ignored) { }
        return o.toString();
    }

    private String xiyueCancelJob(String jobId) {
        JSONObject o = new JSONObject();
        try {
            String cur = xiyueJobId;
            if (cur == null || (jobId != null && !jobId.isEmpty() && !jobId.equals(cur))) {
                o.put("cancelled", false);
                return o.toString();
            }
            xiyueCancel = true;
            HttpURLConnection c = xiyueConn;
            if (c != null) { try { c.disconnect(); } catch (Throwable ignored) { } }
            o.put("cancelled", true);
            o.put("jobId", cur);
        } catch (Throwable ignored) { }
        return o.toString();
    }

    private String xiyueVerifyJson() {
        JSONObject o = new JSONObject();
        try {
            if (!xiyueIsInstalled()) {
                o.put("installed", false); o.put("ok", false); o.put("reason", "未安装");
                return o.toString();
            }
            JSONObject v = xiyueValidate(xiyuePackDir());
            long total = v.getLong("totalBytes");
            if (total < XIYUE_MIN_BYTES) {
                o.put("installed", false); o.put("ok", false); o.put("reason", "内容包有效内容不足 1GB");
                return o.toString();
            }
            o.put("installed", true);
            o.put("ok", true);
            o.put("fileCount", v.getInt("fileCount"));
            o.put("totalBytes", total);
            o.put("version", v.optString("version", XIYUE_VERSION));
            try {
                JSONObject m = new JSONObject(xyReadText(xiyueMarker()));
                o.put("installedAt", m.optLong("installedAt", 0L));
            } catch (Throwable ignored) { }
        } catch (Throwable t) {
            try {
                o.put("installed", false); o.put("ok", false); o.put("reason", describeError(t));
            } catch (Throwable ignored) { }
        }
        return o.toString();
    }

    private String xiyueRemovePack(boolean keepCache) {
        if (xiyueJobId != null) return "{\"error\":\"正在安装中，无法卸载\"}";
        try {
            deleteRecursive(xiyuePackDir());
            deleteRecursive(new File(xiyueBaseDir(), "staging"));
            if (xiyueMarker().exists()) xiyueMarker().delete();
            if (!keepCache) {
                File zf = xiyueZipFile();
                if (zf.exists()) zf.delete();
            }
        } catch (Throwable ignored) { }
        return xiyueStatusJson();
    }

    private String xiyueClearCacheFiles() {
        try {
            if (xiyueJobId == null) {
                File zf = xiyueZipFile();
                if (zf.exists()) zf.delete();
            }
        } catch (Throwable ignored) { }
        return xiyueStatusJson();
    }

    private String xiyueSaveUrl(String url) {
        String val = url == null ? "" : url.trim();
        if (!val.isEmpty() && !(val.startsWith("http://") || val.startsWith("https://"))) {
            return "{\"error\":\"下载地址需为 http(s) 链接\"}";
        }
        try {
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(XIYUE_PREF_URL, val).apply();
        } catch (Throwable ignored) { }
        return xiyueStatusJson();
    }

    private void xiyueRunInstall(String jobId, String overrideUrl) throws Exception {
        File base = xiyueBaseDir();
        if (!base.exists() && !base.mkdirs()) throw new IOException("无法创建曦月殿目录");
        File zip = xiyueZipFile();

        List<String> urls = new ArrayList<String>();
        if (overrideUrl != null && !overrideUrl.trim().isEmpty()) {
            urls.add(overrideUrl.trim());
        } else {
            String custom = xiyueCustomUrl();
            if (!custom.isEmpty()) {
                urls.add(custom);
            } else {
                urls.add(XIYUE_PRIMARY_URL);
urls.add(XIYUE_DEFAULT_URL);
                for (String m : XIYUE_MIRRORS) urls.add(m + XIYUE_DEFAULT_URL);
            }
        }

        boolean downloaded = zip.isFile() && zip.length() == XIYUE_ZIP_BYTES;
        if (downloaded) {
            xiyueEmit(xyProgress(jobId, "verify", 12, "检测到已下载的内容包，正在校验…"));
        } else {
            String lastErr = "下载失败";
            for (String url : urls) {
                if (xiyueCancel) throw new IOException("cancelled");
                try {
                    xiyueDownload(jobId, url, zip);
                    downloaded = true;
                    break;
                } catch (IOException e) {
                    if (xiyueCancel || "cancelled".equals(e.getMessage())) throw new IOException("cancelled");
                    lastErr = describeError(e);
                } catch (Throwable e) {
                    if (xiyueCancel) throw new IOException("cancelled");
                    lastErr = describeError(e);
                }
            }
            if (!downloaded) throw new IOException(lastErr);
        }
        if (xiyueCancel) throw new IOException("cancelled");

        xiyueEmit(xyProgress(jobId, "verify", 80, "正在校验内容包完整性…"));
        if (zip.length() != XIYUE_ZIP_BYTES) {
            if (zip.length() > XIYUE_ZIP_BYTES) zip.delete();
            throw new IOException("内容包大小不符（" + zip.length() + "/" + XIYUE_ZIP_BYTES + "）");
        }
        String sha = xySha1Hex(zip);
        if (!XIYUE_ZIP_SHA1.equalsIgnoreCase(sha)) {
            zip.delete();
            throw new IOException("内容包 SHA-1 校验失败，请重试下载");
        }
        if (xiyueCancel) throw new IOException("cancelled");

        File staging = new File(base, "staging");
        deleteRecursive(staging);
        if (!staging.mkdirs()) throw new IOException("无法创建解压目录");
        xiyueExtract(jobId, zip, staging);
        if (xiyueCancel) throw new IOException("cancelled");

        xiyueEmit(xyProgress(jobId, "validate", 97, "正在核对内容包文件…"));
        JSONObject v = xiyueValidate(staging);
        long totalBytes = v.getLong("totalBytes");
        int fileCount = v.getInt("fileCount");
        if (totalBytes < XIYUE_MIN_BYTES) throw new IOException("内容包有效内容不足 1GB");

        File pack = xiyuePackDir();
        deleteRecursive(pack);
        if (!staging.renameTo(pack)) throw new IOException("无法写入内容包目录");
        deleteRecursive(staging);

        JSONObject marker = new JSONObject();
        marker.put("pack", "xiyuedian");
        marker.put("version", XIYUE_VERSION);
        marker.put("installedAt", System.currentTimeMillis());
        marker.put("source", "android:" + (overrideUrl != null && !overrideUrl.isEmpty() ? overrideUrl : (xiyueCustomUrl().isEmpty() ? XIYUE_DEFAULT_URL : xiyueCustomUrl())));
        marker.put("packBytes", XIYUE_ZIP_BYTES);
        marker.put("fileCount", fileCount);
        marker.put("totalBytes", totalBytes);
        marker.put("sha1", XIYUE_ZIP_SHA1);
        xyWriteText(xiyueMarker(), marker.toString(2));
        try { zip.delete(); } catch (Throwable ignored) { }

        JSONObject done = xyProgress(jobId, "done", 100, "曦月殿已就绪");
        done.put("installed", true);
        xiyueEmit(done);
    }

    private void xiyueDownload(String jobId, String url, File zip) throws Exception {
        File parent = zip.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        long existing = zip.isFile() ? zip.length() : 0;
        if (existing > XIYUE_ZIP_BYTES) { zip.delete(); existing = 0; }
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        xiyueConn = conn;
        conn.setConnectTimeout(45000);
        conn.setReadTimeout(45000);
        conn.setInstanceFollowRedirects(true);
        conn.setRequestProperty("User-Agent", "YunzhaoXiyue-Android/" + getAppVersionName());
        conn.setRequestProperty("Accept", "*/*");
        if (existing > 0) conn.setRequestProperty("Range", "bytes=" + existing + "-");
        int code = conn.getResponseCode();
        if (code == 416) {
            conn.disconnect();
            xiyueConn = null;
            zip.delete();
            throw new IOException("下载范围无效，重新下载");
        }
        if (code != 200 && code != 206) {
            conn.disconnect();
            xiyueConn = null;
            throw new IOException("HTTP " + code);
        }
        boolean append = existing > 0 && code == 206;
        if (!append) existing = 0;
        long total = XIYUE_ZIP_BYTES;
        String cr = conn.getHeaderField("Content-Range");
        if (cr != null) {
            int idx = cr.lastIndexOf('/');
            if (idx > 0) {
                try {
                    long t = Long.parseLong(cr.substring(idx + 1).trim());
                    if (t > 0) total = t;
                } catch (Throwable ignored) { }
            }
        }
        InputStream in = new BufferedInputStream(conn.getInputStream(), 512 * 1024);
        FileOutputStream out = new FileOutputStream(zip, append);
        try {
            byte[] buf = new byte[512 * 1024];
            long bytes = existing;
            long lastEmit = 0;
            long lastTs = System.currentTimeMillis();
            long lastBytes = bytes;
            double speed = 0;
            int n;
            while ((n = in.read(buf)) > 0) {
                if (xiyueCancel) throw new IOException("cancelled");
                out.write(buf, 0, n);
                bytes += n;
                long now = System.currentTimeMillis();
                if (now - lastEmit >= 350) {
                    double dt = Math.max(0.05, (now - lastTs) / 1000.0);
                    double cur = Math.max(0, (bytes - lastBytes) / dt);
                    speed = speed > 0 ? speed * 0.65 + cur * 0.35 : cur;
                    lastTs = now; lastBytes = bytes; lastEmit = now;
                    double pct = total > 0 ? Math.min(80.0, 2.0 + (bytes / (double) total) * 78.0) : 8.0;
                    JSONObject p = xyProgress(jobId, "download", pct,
                            "正在下载曦月殿内容包  " + xyFmtMB(bytes) + " / " + xyFmtMB(total) + " MB"
                                    + (speed > 0 ? " · " + String.format(Locale.US, "%.2f", speed / 1048576.0) + " MB/s" : ""));
                    p.put("bytes", bytes);
                    p.put("total", total);
                    p.put("speed", speed);
                    xiyueEmit(p);
                }
            }
            out.flush();
            if (bytes < total) {
                throw new IOException("下载中断（" + xyFmtMB(bytes) + " / " + xyFmtMB(total) + " MB），重新点击即可续传");
            }
        } finally {
            try { out.close(); } catch (Throwable ignored) { }
            try { in.close(); } catch (Throwable ignored) { }
            try { conn.disconnect(); } catch (Throwable ignored) { }
            xiyueConn = null;
        }
    }

    private void xiyueExtract(String jobId, File zip, File staging) throws Exception {
        ZipFile zf = new ZipFile(zip);
        try {
            int totalFiles = 0;
            Enumeration<? extends ZipEntry> en = zf.entries();
            while (en.hasMoreElements()) {
                ZipEntry e = en.nextElement();
                if (!e.isDirectory()) totalFiles++;
            }
            en = zf.entries();
            int done = 0;
            long lastEmit = 0;
            String rootPath = staging.getCanonicalPath();
            while (en.hasMoreElements()) {
                if (xiyueCancel) throw new IOException("cancelled");
                ZipEntry e = en.nextElement();
                String name = e.getName();
                if (name == null) continue;
                File dest = new File(staging, name);
                String destPath = dest.getCanonicalPath();
                if (!destPath.startsWith(rootPath + File.separator) && !destPath.equals(rootPath)) {
                    throw new IOException("内容包含有非法路径：" + name);
                }
                if (e.isDirectory()) {
                    dest.mkdirs();
                    continue;
                }
                File parent = dest.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();
                InputStream in = zf.getInputStream(e);
                FileOutputStream out = new FileOutputStream(dest);
                try {
                    byte[] buf = new byte[512 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        if (xiyueCancel) throw new IOException("cancelled");
                        out.write(buf, 0, n);
                    }
                } finally {
                    try { out.close(); } catch (Throwable ignored) { }
                    try { in.close(); } catch (Throwable ignored) { }
                }
                done++;
                long now = System.currentTimeMillis();
                if (now - lastEmit >= 400 || done == totalFiles) {
                    lastEmit = now;
                    double pct = 82.0 + Math.min(1.0, done / (double) Math.max(1, totalFiles)) * 14.0;
                    xiyueEmit(xyProgress(jobId, "extract", pct, "正在解压内容包…（" + done + " / " + totalFiles + "）"));
                }
            }
        } finally {
            try { zf.close(); } catch (Throwable ignored) { }
        }
    }

    private JSONObject xiyueValidate(File dir) throws Exception {
        File mf = new File(dir, "manifest.json");
        if (!mf.isFile()) throw new IOException("内容包缺少 manifest.json");
        JSONObject m = new JSONObject(xyReadText(mf));
        JSONArray files = m.optJSONArray("files");
        if (files == null || files.length() == 0) throw new IOException("内容包清单为空");
        long total = 0;
        int count = 0;
        for (int i = 0; i < files.length(); i++) {
            JSONObject f = files.getJSONObject(i);
            String rel = f.optString("path", "");
            long expected = f.optLong("bytes", -1L);
            if (rel.isEmpty() || rel.startsWith("/") || rel.contains("..")) throw new IOException("内容包清单包含非法路径");
            File pf = new File(dir, rel);
            if (!pf.isFile()) throw new IOException("内容包文件缺失：" + rel);
            long size = pf.length();
            if (expected >= 0 && size != expected) throw new IOException("内容包文件大小不符：" + rel);
            total += size;
            count++;
        }
        if (!new File(dir, "data/game.json").isFile()) throw new IOException("内容包缺少 data/game.json");
        JSONObject out = new JSONObject();
        out.put("fileCount", count);
        out.put("totalBytes", total);
        out.put("version", m.optString("version", XIYUE_VERSION));
        return out;
    }

    // ---- 本地资源服务（拦截 appassets 域名，带 Range 支持） ----
    private static HashMap<String, String> xiyueCorsHeaders() {
        HashMap<String, String> h = new HashMap<String, String>();
        h.put("Access-Control-Allow-Origin", "*");
        h.put("Cache-Control", "public, max-age=3600");
        return h;
    }

    private static String xiyueMime(String name) {
        String n = name == null ? "" : name.toLowerCase(Locale.ROOT);
        if (n.endsWith(".json")) return "application/json";
        if (n.endsWith(".js")) return "application/javascript";
        if (n.endsWith(".css")) return "text/css";
        if (n.endsWith(".html")) return "text/html";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".webp")) return "image/webp";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".mp4")) return "video/mp4";
        if (n.endsWith(".wav")) return "audio/wav";
        if (n.endsWith(".mp3")) return "audio/mpeg";
        if (n.endsWith(".ogg")) return "audio/ogg";
        if (n.endsWith(".woff2")) return "font/woff2";
        String guess = java.net.URLConnection.guessContentTypeFromName(n);
        return guess == null ? "application/octet-stream" : guess;
    }

    private WebResourceResponse xiyueServe(Uri uri, Map<String, String> headers) {
        try {
            String path = uri.getPath();
            if (path == null) path = "";
            if (path.startsWith("/xiyue/")) path = path.substring("/xiyue/".length());
            else if (path.startsWith("/xiyue")) path = path.substring("/xiyue".length());
            path = Uri.decode(path);
            while (path.startsWith("/")) path = path.substring(1);
            if (path.isEmpty() || path.endsWith("/")) path = path + "manifest.json";
            File root = xiyuePackDir();
            File file = new File(root, path);
            String rootPath = root.getCanonicalPath();
            String fp = file.getCanonicalPath();
            if (!fp.startsWith(rootPath + File.separator) || !file.isFile()) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", xiyueCorsHeaders(),
                        new ByteArrayInputStream("not found".getBytes(StandardCharsets.UTF_8)));
            }
            long total = file.length();
            long start = 0;
            long end = total - 1;
            boolean partial = false;
            String range = null;
            if (headers != null) {
                for (Map.Entry<String, String> en : headers.entrySet()) {
                    if ("range".equalsIgnoreCase(en.getKey())) { range = en.getValue(); break; }
                }
            }
            if (range != null && range.startsWith("bytes=") && total > 0) {
                String spec = range.substring(6).trim();
                int comma = spec.indexOf(',');
                if (comma >= 0) spec = spec.substring(0, comma).trim();
                int dash = spec.indexOf('-');
                if (dash >= 0) {
                    String a = spec.substring(0, dash).trim();
                    String b = spec.substring(dash + 1).trim();
                    try {
                        if (!a.isEmpty()) {
                            start = Long.parseLong(a);
                            if (!b.isEmpty()) end = Long.parseLong(b);
                        } else if (!b.isEmpty()) {
                            long suffix = Long.parseLong(b);
                            start = Math.max(0, total - suffix);
                            end = total - 1;
                        }
                        if (start < 0) start = 0;
                        if (end >= total) end = total - 1;
                        if (start <= end) partial = true;
                        else { start = 0; end = total - 1; }
                    } catch (NumberFormatException ignored) {
                        start = 0; end = total - 1;
                    }
                }
            }
            if (total == 0) {
                HashMap<String, String> h0 = xiyueCorsHeaders();
                h0.put("Content-Length", "0");
                h0.put("Accept-Ranges", "bytes");
                return new WebResourceResponse(xiyueMime(file.getName()), null, 200, "OK", h0,
                        new ByteArrayInputStream(new byte[0]));
            }
            long length = end - start + 1;
            HashMap<String, String> h = xiyueCorsHeaders();
            h.put("Accept-Ranges", "bytes");
            h.put("Content-Length", String.valueOf(length));
            if (partial) h.put("Content-Range", "bytes " + start + "-" + end + "/" + total);
            FileInputStream fis = new FileInputStream(file);
            long skipped = 0;
            while (skipped < start) {
                long s = fis.skip(start - skipped);
                if (s <= 0) break;
                skipped += s;
            }
            InputStream body = new BoundedInputStream(fis, length);
            String mime = xiyueMime(file.getName());
            if (partial) return new WebResourceResponse(mime, null, 206, "Partial Content", h, body);
            return new WebResourceResponse(mime, null, 200, "OK", h, body);
        } catch (Throwable t) {
            Log.e(TAG, "xiyueServe failed: " + describeError(t));
            return new WebResourceResponse("text/plain", "utf-8", 500, "Error", xiyueCorsHeaders(),
                    new ByteArrayInputStream(("serve error: " + describeError(t)).getBytes(StandardCharsets.UTF_8)));
        }
    }

    private static final class BoundedInputStream extends InputStream {
        private final InputStream in;
        private long remaining;
        BoundedInputStream(InputStream in, long limit) { this.in = in; this.remaining = limit; }
        @Override
        public int read() throws IOException {
            if (remaining <= 0) return -1;
            int b = in.read();
            if (b >= 0) remaining--;
            return b;
        }
        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (remaining <= 0) return -1;
            int n = in.read(b, off, (int) Math.min((long) len, remaining));
            if (n > 0) remaining -= n;
            return n;
        }
        @Override
        public void close() throws IOException { in.close(); }
    }

    /** 暴露给网页的轻量原生桥（window.InkNative） */
    public class InkBridge {
        @JavascriptInterface
        public void toast(String message) {
            MainActivity.this.toast(message == null ? "" : message);
        }

        @JavascriptInterface
        public void vibrate(int milliseconds) {
            MainActivity.this.vibrate(milliseconds);
        }

        @JavascriptInterface
        public void openExternal(String url) {
            if (url == null) return;
            final String target = url;
            if (!(target.startsWith("http://") || target.startsWith("https://") || target.startsWith("mailto:"))) {
                return;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    MainActivity.this.openExternalUrl(target);
                }
            });
        }

        @JavascriptInterface
        public void share(String text) {
            MainActivity.this.shareText(text == null ? "" : text);
        }

        @JavascriptInterface
        public String getEngines() {
            return installedEnginesJson();
        }

        @JavascriptInterface
        public boolean openEngine(String pkg) {
            return launchEngine(pkg, "");
        }

        @JavascriptInterface
        public boolean openEngine(String pkg, String versionId) {
            return launchEngine(pkg, versionId);
        }

        @JavascriptInterface
        public void copyText(String text) {
            MainActivity.this.copyText(text == null ? "" : text);
        }

        // ---- 版本 / 内置引擎 ----
        @JavascriptInterface
        public String getAppVersion() {
            return getAppVersionName();
        }

        @JavascriptInterface
        public String getBundledEngineInfo() {
            return bundledEngineInfoJson();
        }

        @JavascriptInterface
        public String installBundledEngine() {
            return MainActivity.this.installBundledEngine();
        }

        // ---- 在线曲库（绕开旧版 WebView 的证书库/CORS 限制，使用系统网络栈 + 宽松证书校验） ----
        @JavascriptInterface
        public String musicFetch(String url) {
            try {
                return musicHttpGet(url);
            } catch (Exception e) {
                return musicErrorJson(e);
            }
        }

        @JavascriptInterface
        public String musicResolve(String id) {
            return musicResolveUrl(id);
        }

        @JavascriptInterface
        public String musicProxyUrl(String url) {
            return buildMusicProxyUrl(url);
        }

        // 音乐下载：保存到应用音乐目录（Android/data/.../files/Music/云昭曦月音乐）
        @JavascriptInterface
        public String musicDownload(String id, String name, String artist) {
            return musicDownloadFile(MainActivity.this, id, name, artist);
        }

        @JavascriptInterface
        public String sheetFetch(String url, boolean binary) {
            JSONObject out = new JSONObject();
            try {
                HttpURLConnection conn = sheetOpen(url == null ? "" : url.trim(), 0);
                try {
                    int code = conn.getResponseCode();
                    if (code >= 400) throw new IOException("曲谱网站返回 " + code);
                    String ct = conn.getContentType();
                    if (ct == null) ct = "";
                    byte[] data = readStreamBytes(conn.getInputStream(), 6 * 1024 * 1024);
                    out.put("ok", true);
                    out.put("contentType", ct);
                    if (binary) out.put("base64", Base64.encodeToString(data, Base64.NO_WRAP));
                    else out.put("text", new String(data, StandardCharsets.UTF_8));
                } finally {
                    try { conn.disconnect(); } catch (Exception ignored) { /* ignore */ }
                }
            } catch (Exception e) {
                try { out.put("error", e == null ? "曲谱请求失败" : (e.getMessage() == null ? e.toString() : e.getMessage())); } catch (Exception ignored) { /* ignore */ }
            }
            return out.toString();
        }

        // ---- 高山流水 · 安卓后台听歌（前台服务 + 系统 MediaPlayer） ----
        @JavascriptInterface
        public String bgPlay(String url, String title, String artist) {
            MusicService.play(MainActivity.this, url, title, artist);
            return "{\"ok\":true}";
        }
        @JavascriptInterface
        public void bgPause() { MusicService.pause(MainActivity.this); }
        @JavascriptInterface
        public void bgResume() { MusicService.resume(MainActivity.this); }
        @JavascriptInterface
        public void bgToggle() { MusicService.toggle(MainActivity.this); }
        @JavascriptInterface
        public void bgStop() { MusicService.stop(MainActivity.this); }
        @JavascriptInterface
        public void bgSeek(int ms) { MusicService.seek(MainActivity.this, ms); }
        @JavascriptInterface
        public void bgVolume(double v) { MusicService.setVolume(MainActivity.this, (float) v); }
        @JavascriptInterface
        public String bgStatus() { return MusicService.getStatusJson(); }

        // ---- 云泽摇杆 ----
        @JavascriptInterface
        public String getJoystickInfo() {
            return joystickInfoJson();
        }

        @JavascriptInterface
        public String importJoystickLayout() {
            return MainActivity.this.importJoystickLayout();
        }

        // ---- 热更新 ----
        @JavascriptInterface
        public String getHotfixInfo() {
            return hotfixInfoJson();
        }

        @JavascriptInterface
        public String applyHotfix(String base64Zip, String version) {
            return MainActivity.this.applyHotfix(base64Zip, version);
        }

        @JavascriptInterface
        public String applyHotfixFromUrl(String url, String version, String sha256) {
            return MainActivity.this.applyHotfixFromUrl(url, version, sha256);
        }

        @JavascriptInterface
        public String fetchText(String url) {
            return MainActivity.this.httpGetText(url);
        }

        @JavascriptInterface
        public String clearHotfix() {
            return MainActivity.this.clearHotfix();
        }

        @JavascriptInterface
        public void reloadApp() {
            MainActivity.this.reloadApp();
        }

        @JavascriptInterface
        public String getStateSnapshot() {
            return MainActivity.this.getStateSnapshot();
        }

        @JavascriptInterface
        public boolean saveStateSnapshot(String json) {
            return MainActivity.this.saveStateSnapshot(json);
        }

        // ---- 在线资源（模组 / 资源包 / 光影包） ----
        @JavascriptInterface
        public String saveDownloadedResource(String kind, String filename, String base64) {
            return MainActivity.this.saveDownloadedResource(kind, filename, base64);
        }

        // ---- 陶瓦联机（Terracotta） ----
        @JavascriptInterface
        public String netInfo() {
            return netInfoJson();
        }

        @JavascriptInterface
        public String netState() {
            return netStateJson();
        }

        @JavascriptInterface
        public String netCreate(String player, String room) {
            return startTalk("create", player == null ? "" : player, room == null ? "" : room);
        }

        @JavascriptInterface
        public String netJoin(String room, String player) {
            return startTalk("join", player == null ? "" : player, room == null ? "" : room);
        }

        @JavascriptInterface
        public String netReset() {
            return startTalk("reset", "", "");
        }

        @JavascriptInterface
        public String netStop() {
            return startTalk("stop", "", "");
        }

        @JavascriptInterface
        public String netLogs() {
            return netLogsJson();
        }

        // ---- 曦月殿（延迟下载的水墨忍者动作绘卷内容包） ----
        @JavascriptInterface
        public String xiyueStatus() {
            return xiyueStatusJson();
        }

        @JavascriptInterface
        public String xiyueInstall(String jobId, String url) {
            String id = (jobId == null || jobId.isEmpty()) ? ("xy-" + System.currentTimeMillis()) : jobId;
            return xiyueStartInstall(id, url == null ? "" : url.trim());
        }

        @JavascriptInterface
        public String xiyueCancel(String jobId) {
            return xiyueCancelJob(jobId);
        }

        @JavascriptInterface
        public String xiyueVerify() {
            return xiyueVerifyJson();
        }

        @JavascriptInterface
        public String xiyueRemove(boolean keepCache) {
            return xiyueRemovePack(keepCache);
        }

        @JavascriptInterface
        public String xiyueClearCache() {
            return xiyueClearCacheFiles();
        }

        @JavascriptInterface
        public void xiyueOpenDir() {
            MainActivity.this.toast("曦月殿内容包目录：" + xiyueBaseDir().getAbsolutePath());
        }

        @JavascriptInterface
        public String xiyueSetUrl(String url) {
            return xiyueSaveUrl(url);
        }

        @JavascriptInterface
        public String xiyuePickZip() {
            return "{\"canceled\":true}";
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        // 先让页面处理：关闭弹窗或回到首页；页面返回 false 时才退出应用
        webView.evaluateJavascript(
                "(function(){try{return String(window.inkHandleBack ? window.inkHandleBack() : false);}catch(e){return 'false';}})()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        boolean handled = value != null && value.contains("true");
                        if (!handled) {
                            MainActivity.super.onBackPressed();
                        }
                    }
                });
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        MusicService.setSink(null);
        if (sInstance.get() == this) sInstance = new WeakReference<>(null);
        releaseMulticastLock();
        try { TerracottaVpnService.closeTunnel(); } catch (Throwable ignored) { /* ignore */ }
        if (webView != null) {
            webView.removeJavascriptInterface("InkNative");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}