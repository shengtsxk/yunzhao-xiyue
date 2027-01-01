package com.inkverse.moyun;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import org.json.JSONObject;

/**
 * 高山流水 · 安卓后台听歌服务。
 * 前台服务 + 系统 MediaPlayer 播放，锁屏/切到后台/返回桌面不中断；通知栏与锁屏提供上一首/播放暂停/下一首/关闭。
 * 网页端通过 InkNative.bgPlay/bgPause/bgResume/bgSeek/bgStop/bgStatus 控制，并通过 window.__moyunBgEvent 接收状态事件。
 */
public class MusicService extends Service {
    public interface EventSink { void onMusicEvent(String json); }

    private static final String CHANNEL_ID = "moyun_music_bg";
    private static final int NOTIF_ID = 20261;
    private static final String ACTION_PLAY = "com.inkverse.moyun.music.PLAY";
    private static final String ACTION_PAUSE = "com.inkverse.moyun.music.PAUSE";
    private static final String ACTION_RESUME = "com.inkverse.moyun.music.RESUME";
    private static final String ACTION_TOGGLE = "com.inkverse.moyun.music.TOGGLE";
    private static final String ACTION_STOP = "com.inkverse.moyun.music.STOP";
    private static final String ACTION_PREV = "com.inkverse.moyun.music.PREV";
    private static final String ACTION_NEXT = "com.inkverse.moyun.music.NEXT";
    private static final String ACTION_SEEK = "com.inkverse.moyun.music.SEEK";

    private static volatile MusicService sInstance;
    private static volatile EventSink sSink;

    private static volatile boolean sActive = false;
    private static volatile boolean sPlaying = false;
    private static volatile boolean sPrepared = false;
    private static volatile int sDurationMs = 0;
    private static volatile int sPositionMs = 0;
    private static volatile String sTitle = "";
    private static volatile String sArtist = "";
    private static volatile String sUrl = "";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private MediaPlayer player;
    private AudioManager audioManager;
    private boolean wasPlayingBeforeFocusLoss = false;
    private boolean tickerRunning = false;

    private final Runnable ticker = new Runnable() {
        @Override public void run() {
            tickerRunning = false;
            if (!sPlaying || player == null || !sPrepared) return;
            try { sPositionMs = player.getCurrentPosition(); } catch (Throwable ignored) { /* ignore */ }
            if (sDurationMs <= 0) { try { sDurationMs = player.getDuration(); } catch (Throwable ignored) { /* ignore */ } }
            emit("time");
            startTicker();
        }
    };

    private final AudioManager.OnAudioFocusChangeListener focusListener = new AudioManager.OnAudioFocusChangeListener() {
        @Override public void onAudioFocusChange(int focusChange) {
            if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
                wasPlayingBeforeFocusLoss = false;
                if (sPlaying) handlePause();
            } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
                if (sPlaying) { wasPlayingBeforeFocusLoss = true; handlePause(); }
            } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
                if (wasPlayingBeforeFocusLoss) { wasPlayingBeforeFocusLoss = false; handleResume(); }
            }
        }
    };

    public static void setSink(EventSink sink) { sSink = sink; }

    public static boolean isAvailable() { return sInstance != null && sActive; }

    public static void play(Context ctx, String url, String title, String artist) {
        if (ctx == null || url == null || url.trim().isEmpty()) return;
        Intent i = new Intent(ctx, MusicService.class);
        i.setAction(ACTION_PLAY);
        i.putExtra("url", url);
        i.putExtra("title", title == null ? "" : title);
        i.putExtra("artist", artist == null ? "" : artist);
        try {
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i); else ctx.startService(i);
        } catch (Throwable t) { /* 后台受限时忽略，等待回到前台再播 */ }
    }
    public static void control(Context ctx, String action) {
        if (ctx == null) return;
        Intent i = new Intent(ctx, MusicService.class);
        i.setAction(action);
        if (sInstance == null) return; // 服务未运行时不响应控制，交由网页端重新发起播放
        try { ctx.startService(i); } catch (Throwable ignored) { /* ignore */ }
    }
    public static void pause(Context ctx) { control(ctx, ACTION_PAUSE); }
    public static void resume(Context ctx) { control(ctx, ACTION_RESUME); }
    public static void toggle(Context ctx) { control(ctx, ACTION_TOGGLE); }
    public static void stop(Context ctx) { control(ctx, ACTION_STOP); }
    public static void prev(Context ctx) { control(ctx, ACTION_PREV); }
    public static void next(Context ctx) { control(ctx, ACTION_NEXT); }
    public static void seek(Context ctx, int ms) {
        if (ctx == null) return;
        Intent i = new Intent(ctx, MusicService.class);
        i.setAction(ACTION_SEEK);
        i.putExtra("ms", Math.max(0, ms));
        try { if (sInstance != null) ctx.startService(i); } catch (Throwable ignored) { /* ignore */ }
    }
    public static void setVolume(Context ctx, float v) {
        MusicService inst = sInstance;
        if (inst == null || inst.player == null) return;
        try {
            float vol = Math.max(0f, Math.min(1f, v));
            inst.player.setVolume(vol, vol);
        } catch (Throwable ignored) { /* ignore */ }
    }

    public static String getStatusJson() {
        try {
            JSONObject o = new JSONObject();
            o.put("active", sActive);
            o.put("playing", sPlaying);
            o.put("prepared", sPrepared);
            o.put("position", sPositionMs);
            o.put("duration", sDurationMs);
            o.put("title", sTitle == null ? "" : sTitle);
            o.put("artist", sArtist == null ? "" : sArtist);
            o.put("url", sUrl == null ? "" : sUrl);
            return o.toString();
        } catch (Throwable t) { return "{}"; }
    }

    private static void emit(String type) {
        EventSink sink = sSink;
        if (sink == null) return;
        try {
            JSONObject o = new JSONObject();
            o.put("type", type);
            o.put("active", sActive);
            o.put("playing", sPlaying);
            o.put("prepared", sPrepared);
            o.put("position", sPositionMs);
            o.put("duration", sDurationMs);
            o.put("title", sTitle == null ? "" : sTitle);
            o.put("artist", sArtist == null ? "" : sArtist);
            sink.onMusicEvent(o.toString());
        } catch (Throwable ignored) { /* ignore */ }
    }

    private void startTicker() {
        if (tickerRunning) return;
        tickerRunning = true;
        handler.postDelayed(ticker, 500);
    }
    private void stopTicker() {
        tickerRunning = false;
        handler.removeCallbacks(ticker);
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        sInstance = this;
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        createChannel();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (action == null) return START_NOT_STICKY;
        if (ACTION_PLAY.equals(action)) {
            String url = intent.getStringExtra("url");
            String title = intent.getStringExtra("title");
            String artist = intent.getStringExtra("artist");
            handlePlay(url, title == null ? "" : title, artist == null ? "" : artist);
        } else if (ACTION_PAUSE.equals(action)) {
            handlePause();
        } else if (ACTION_RESUME.equals(action)) {
            handleResume();
        } else if (ACTION_TOGGLE.equals(action)) {
            if (sPlaying) handlePause(); else handleResume();
        } else if (ACTION_STOP.equals(action)) {
            handleStop();
        } else if (ACTION_SEEK.equals(action)) {
            int ms = intent.getIntExtra("ms", 0);
            if (player != null && sPrepared) {
                try { player.seekTo(Math.max(0, ms)); sPositionMs = ms; emit("time"); } catch (Throwable ignored) { /* ignore */ }
            }
        } else if (ACTION_PREV.equals(action)) {
            emit("prev");
        } else if (ACTION_NEXT.equals(action)) {
            playOrNotifyNext();
        } else if (ACTION_SEEK.equals(action)) {
            // unreachable
        }
        return START_NOT_STICKY;
    }

    private void playOrNotifyNext() {
        if (sSink != null) { emit("next"); return; }
        // 没有网页端连接（活动被销毁）时，通知栏“下一首”先尝试唤回界面
        launchActivityFromService();
    }

    private void launchActivityFromService() {
        try {
            Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
            if (launch == null) return;
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(launch);
        } catch (Throwable ignored) { /* ignore */ }
    }

    private void handlePlay(String url, String title, String artist) {
        if (url == null || url.trim().isEmpty()) return;
        releasePlayer();
        sActive = true;
        sPlaying = false;
        sPrepared = false;
        sDurationMs = 0;
        sPositionMs = 0;
        sUrl = url;
        sTitle = title == null ? "" : title;
        sArtist = artist == null ? "" : artist;
        Notification n = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(NOTIF_ID, n);
        } catch (Throwable t) {
            try { startForeground(NOTIF_ID, n); } catch (Throwable ignored) { /* ignore */ }
        }
        try {
            player = new MediaPlayer();
            player.setAudioStreamType(AudioManager.STREAM_MUSIC);
            try { player.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK); } catch (Throwable ignored) { /* ignore */ }
            player.setDataSource(url);
            player.setOnPreparedListener(new MediaPlayer.OnPreparedListener() {
                @Override public void onPrepared(MediaPlayer mp) {
                    sPrepared = true;
                    try { sDurationMs = Math.max(0, mp.getDuration()); } catch (Throwable ignored) { /* ignore */ }
                    sPositionMs = 0;
                    requestFocus();
                    try { mp.start(); } catch (Throwable ignored) { /* ignore */ }
                    sPlaying = true;
                    updateNotification();
                    emit("state");
                    startTicker();
                }
            });
            player.setOnCompletionListener(new MediaPlayer.OnCompletionListener() {
                @Override public void onCompletion(MediaPlayer mp) {
                    sPlaying = false;
                    if (sDurationMs > 0) sPositionMs = sDurationMs;
                    stopTicker();
                    updateNotification();
                    emit("ended");
                }
            });
            player.setOnErrorListener(new MediaPlayer.OnErrorListener() {
                @Override public boolean onError(MediaPlayer mp, int what, int extra) {
                    handlePlayerError();
                    return true;
                }
            });
            player.prepareAsync();
        } catch (Throwable t) {
            handlePlayerError();
        }
    }

    private void handlePlayerError() {
        sPlaying = false;
        sPrepared = false;
        sActive = false;
        stopTicker();
        releasePlayer();
        emit("error");
        try { stopForeground(true); } catch (Throwable ignored) { /* ignore */ }
        stopSelf();
    }

    private void handlePause() {
        if (player != null && sPrepared) {
            try { if (player.isPlaying()) player.pause(); sPositionMs = player.getCurrentPosition(); } catch (Throwable ignored) { /* ignore */ }
        }
        if (!sPlaying && !sPrepared) return;
        sPlaying = false;
        stopTicker();
        updateNotification();
        emit("state");
    }

    private void handleResume() {
        if (player != null && sPrepared) {
            requestFocus();
            try { player.start(); } catch (Throwable ignored) { /* ignore */ }
            sPlaying = true;
            updateNotification();
            emit("state");
            startTicker();
        } else if (sUrl != null && !sUrl.isEmpty()) {
            handlePlay(sUrl, sTitle, sArtist);
        }
    }

    private void handleStop() {
        stopTicker();
        sPlaying = false;
        sPrepared = false;
        sActive = false;
        sPositionMs = 0;
        releasePlayer();
        emit("stop");
        try { stopForeground(true); } catch (Throwable ignored) { /* ignore */ }
        stopSelf();
    }

    private void releasePlayer() {
        if (player != null) {
            try { player.reset(); } catch (Throwable ignored) { /* ignore */ }
            try { player.release(); } catch (Throwable ignored) { /* ignore */ }
            player = null;
        }
    }

    @SuppressWarnings("deprecation")
    private void requestFocus() {
        if (audioManager == null) return;
        try { audioManager.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN); } catch (Throwable ignored) { /* ignore */ }
    }

    @Override public void onDestroy() {
        stopTicker();
        releasePlayer();
        sActive = false;
        sPlaying = false;
        sPrepared = false;
        if (sInstance == this) sInstance = null;
        super.onDestroy();
    }

    @Override public void onTaskRemoved(Intent rootIntent) {
        // 从最近任务划掉启动器时继续后台播放
        super.onTaskRemoved(rootIntent);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "高山流水 · 后台听歌", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("在线曲库后台播放控制");
            ch.setShowBadge(false);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        } catch (Throwable ignored) { /* ignore */ }
    }

    private PendingIntent servicePI(String action, int req) {
        Intent i = new Intent(this, MusicService.class);
        i.setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getService(this, req, i, flags);
    }

    private PendingIntent contentPI() {
        Intent i = new Intent(this, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(this, 1, i, flags);
    }

    private Notification buildNotification() {
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) b = new Notification.Builder(this, CHANNEL_ID);
        else b = new Notification.Builder(this);
        b.setSmallIcon(R.drawable.ic_stat_music);
        b.setContentTitle(sTitle == null || sTitle.isEmpty() ? "高山流水" : sTitle);
        b.setContentText(sArtist == null || sArtist.isEmpty() ? "云昭·曦月 · 后台播放" : sArtist);
        b.setContentIntent(contentPI());
        b.setOngoing(sPlaying);
        b.setShowWhen(false);
        b.setOnlyAlertOnce(true);
        b.setVisibility(Notification.VISIBILITY_PUBLIC);
        b.addAction(new Notification.Action.Builder(android.R.drawable.ic_media_previous, "上一首", servicePI(ACTION_PREV, 11)).build());
        Notification.Action toggle = new Notification.Action.Builder(
                sPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                sPlaying ? "暂停" : "播放", servicePI(ACTION_TOGGLE, 12)).build();
        b.addAction(toggle);
        b.addAction(new Notification.Action.Builder(android.R.drawable.ic_media_next, "下一首", servicePI(ACTION_NEXT, 13)).build());
        b.addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel, "关闭", servicePI(ACTION_STOP, 14)).build());
        Notification.MediaStyle style = new Notification.MediaStyle();
        style.setShowActionsInCompactView(0, 1, 2);
        b.setStyle(style);
        return b.build();
    }

    private void updateNotification() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, buildNotification());
        } catch (Throwable ignored) { /* ignore */ }
    }
}
