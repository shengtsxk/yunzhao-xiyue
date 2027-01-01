package com.inkverse.moyun;

import android.content.Intent;
import android.net.VpnService;
import android.os.ParcelFileDescriptor;
import android.util.Log;

import net.burningtnt.terracotta.TerracottaAndroidAPI;

/**
 * 云昭·曦月 · 陶瓦联机（Terracotta）VPN 承载服务。
 * 陶瓦原生层（libterracotta.so，官方未修改的 arm64-v8a 组件）在 EasyTier 组网时通过
 * VpnServiceCallback 请求建立 TUN 网卡；本服务在系统授权后向陶瓦提交 VpnService.Builder 建立连接。
 */
public class TerracottaVpnService extends VpnService {
    private static final String TAG = "YunzhaoTerracotta";
    private static ParcelFileDescriptor sTun = null;
    private static volatile boolean sRunning = false;

    public static boolean isRunning() {
        return sRunning;
    }

    public static synchronized void closeTunnel() {
        sRunning = false;
        if (sTun != null) {
            try { sTun.close(); } catch (Throwable ignored) { /* ignore */ }
            sTun = null;
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        TerracottaAndroidAPI.VpnServiceRequest request;
        try {
            request = TerracottaAndroidAPI.getPendingVpnServiceRequest();
        } catch (Throwable t) {
            Log.w(TAG, "no pending vpn request: " + t.getMessage());
            return START_NOT_STICKY;
        }
        ParcelFileDescriptor fd = null;
        try {
            Builder builder = new Builder()
                    .setSession("云昭·曦月 · 陶瓦联机")
                    .setMtu(1400);
            fd = request.startVpnService(builder);
        } catch (Throwable t) {
            Log.e(TAG, "establish vpn failed", t);
            try { request.reject(); } catch (Throwable ignored) { /* ignore */ }
            stopSelf();
            return START_NOT_STICKY;
        }
        if (fd == null) {
            try { request.reject(); } catch (Throwable ignored) { /* ignore */ }
            stopSelf();
            return START_NOT_STICKY;
        }
        synchronized (TerracottaVpnService.class) {
            closeTunnel();
            sTun = fd;
            sRunning = true;
        }
        Log.i(TAG, "terracotta vpn established");
        return START_STICKY;
    }

    @Override
    public void onRevoke() {
        // 用户在系统设置中断开 VPN：结束组网状态，下次操作会重新请求授权
        closeTunnel();
        try { TerracottaAndroidAPI.setWaiting(); } catch (Throwable ignored) { /* ignore */ }
        stopSelf();
        super.onRevoke();
    }

    @Override
    public void onDestroy() {
        closeTunnel();
        super.onDestroy();
    }
}