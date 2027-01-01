package com.inkverse.moyun;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.os.Bundle;

/**
 * 接收系统 PackageInstaller 会话的安装结果：
 * - STATUS_PENDING_USER_ACTION：拉起系统安装确认界面（Android 要求用户点一次「安装」）
 * - STATUS_SUCCESS：写入结果，通知 Web 界面刷新为「已安装」
 * - 其他状态：取消 / 失败 / 冲突，写入错误信息回传页面
 */
public class InstallResultReceiver extends BroadcastReceiver {
    public static final String ACTION_INSTALL_RESULT = "com.inkverse.moyun.INSTALL_RESULT";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Bundle extras = intent.getExtras();
            Intent confirm = extras == null ? null : (Intent) extras.get(Intent.EXTRA_INTENT);
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    context.startActivity(confirm);
                } catch (Exception e) {
                    storeResult(context, false, "无法打开系统安装确认界面：" + describe(e));
                }
            } else {
                storeResult(context, false, "系统未返回安装确认界面，请重试");
            }
            return;
        }
        if (status == PackageInstaller.STATUS_SUCCESS) {
            storeResult(context, true, "内置引擎安装完成！正在自动打开引擎；若未跳转，点「启动 PojavLauncher」即可。");
            return;
        }
        String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        String reason = statusReason(status);
        StringBuilder sb = new StringBuilder("内置引擎未安装");
        if (reason != null) sb.append("（").append(reason).append("）");
        if (msg != null && msg.trim().length() > 0) sb.append("：").append(msg.trim());
        sb.append("。可再次点击「安装内置引擎」重试。");
        storeResult(context, false, sb.toString());
    }

    private static String statusReason(int status) {
        switch (status) {
            case PackageInstaller.STATUS_FAILURE_ABORTED: return "已取消";
            case PackageInstaller.STATUS_FAILURE_BLOCKED: return "被系统阻止";
            case PackageInstaller.STATUS_FAILURE_CONFLICT: return "与已安装版本签名冲突";
            case PackageInstaller.STATUS_FAILURE_INCOMPATIBLE: return "与当前系统不兼容";
            case PackageInstaller.STATUS_FAILURE_INVALID: return "安装包无效";
            case PackageInstaller.STATUS_FAILURE_STORAGE: return "存储空间不足";
            case PackageInstaller.STATUS_FAILURE: return "安装失败";
            default: return "状态 " + status;
        }
    }

    private static String describe(Throwable t) {
        String m = t == null ? null : t.getMessage();
        return m == null || m.length() == 0 ? t.getClass().getSimpleName() : m;
    }

    private static void storeResult(Context context, boolean ok, String message) {
        SharedPreferences sp = context.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE);
        sp.edit()
                .putBoolean(MainActivity.PREF_INSTALL_RESULT_PENDING, true)
                .putBoolean(MainActivity.PREF_INSTALL_RESULT_OK, ok)
                .putString(MainActivity.PREF_INSTALL_RESULT_MSG, message == null ? "" : message)
                .apply();
        if (MainActivity.peekInstance() != null) {
            final MainActivity activity = MainActivity.peekInstance();
            activity.runOnUiThread(new Runnable() {
                @Override
                public void run() { activity.deliverPendingInstallResult(); }
            });
        }
    }
}