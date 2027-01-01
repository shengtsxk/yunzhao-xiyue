package com.inkverse.moyun;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * 只读内容提供者：向 PojavLauncher 的「导入控制布局」页面暴露内置的「云泽摇杆」布局。
 * URI: content://com.inkverse.moyun.control/yunze-joystick.json
 * Pojav 的 ImportControlActivity 通过 openInputStream(uri) 读取内容，并通过 query() 读取
 * OpenableColumns.DISPLAY_NAME 作为默认布局文件名，所以这里返回「云泽摇杆.json」。
 */
public class ControlProvider extends ContentProvider {
    public static final String AUTHORITY = "com.inkverse.moyun.control";
    public static final String LAYOUT_NAME = "云泽摇杆.json";
    private static final String ASSET_PATH = "control/yunze-joystick.json";

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        if (uri == null || !isLayoutUri(uri)) return null;
        Context ctx = getContext();
        if (ctx == null) return null;
        long size = 0;
        try {
            File cached = materialize(ctx);
            size = cached.length();
        } catch (IOException ignored) { /* 大小未知时返回 0 即可 */ }
        String[] cols = new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor cursor = new MatrixCursor(cols, 1);
        cursor.addRow(new Object[]{LAYOUT_NAME, size});
        return cursor;
    }

    @Override
    public String getType(Uri uri) {
        return isLayoutUri(uri) ? "application/json" : null;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!isLayoutUri(uri)) throw new FileNotFoundException("未知的布局地址");
        if (mode != null && !mode.equals("r")) throw new FileNotFoundException("云泽摇杆布局为只读");
        Context ctx = getContext();
        if (ctx == null) throw new FileNotFoundException("上下文不可用");
        try {
            File cached = materialize(ctx);
            return ParcelFileDescriptor.open(cached, ParcelFileDescriptor.MODE_READ_ONLY);
        } catch (IOException e) {
            throw new FileNotFoundException("无法读取内置摇杆布局：" + e.getMessage());
        }
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException("只读提供者");
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("只读提供者");
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("只读提供者");
    }

    private boolean isLayoutUri(Uri uri) {
        if (!AUTHORITY.equals(uri.getAuthority())) return false;
        String path = uri.getPath();
        return path != null && (path.equals("/yunze-joystick.json") || path.endsWith("/yunze-joystick.json"));
    }

    /** 把 assets/control 中的布局复制到 cache 并记录「已导入过」；每次重新覆盖以保证最新版本。 */
    static File materialize(Context ctx) throws IOException {
        File dir = new File(ctx.getCacheDir(), "control");
        if (!dir.exists() && !dir.mkdirs()) throw new IOException("无法创建缓存目录");
        File out = new File(dir, "yunze-joystick.json");
        File tmp = new File(dir, "yunze-joystick.json.tmp");
        InputStream in = ctx.getAssets().open(ASSET_PATH);
        try {
            OutputStream os = new FileOutputStream(tmp);
            try {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                os.flush();
            } finally {
                try { os.close(); } catch (IOException ignored) { /* ignore */ }
            }
        } finally {
            try { in.close(); } catch (IOException ignored) { /* ignore */ }
        }
        if (out.exists() && !out.delete()) { /* 覆盖 rename 在部分文件系统会失败，退回直接复制内容 */ }
        if (!tmp.renameTo(out)) {
            // 极端情况下 rename 失败：保留 tmp 作为可读文件
            out = tmp;
        }
        SharedPreferences prefs = ctx.getSharedPreferences("yunzhao_prefs", Context.MODE_PRIVATE);
        prefs.edit().putBoolean("joystick_imported", true).apply();
        return out;
    }

}