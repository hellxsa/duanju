package com.duanju.app;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import android.util.LruCache;
import android.widget.ImageView;

import java.io.File;
import java.io.FileOutputStream;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Asynchronous cover loader with memory + disk cache and on-the-fly decryption. */
public final class ImageLoader {

    private static ImageLoader instance;

    public static synchronized ImageLoader get(Context c) {
        if (instance == null) instance = new ImageLoader(c.getApplicationContext());
        return instance;
    }

    private final Context app;
    private final LruCache<String, Bitmap> mem;
    private final ExecutorService pool = Executors.newFixedThreadPool(4);
    private final Handler main = new Handler(Looper.getMainLooper());
    private final File dir;
    private final Object diskLock = new Object();

    private ImageLoader(Context c) {
        this.app = c;
        int max = (int) (Runtime.getRuntime().maxMemory() / 1024 / 8);
        mem = new LruCache<String, Bitmap>(Math.max(8 * 1024, max)) {
            @Override
            protected int sizeOf(String key, Bitmap value) {
                return value.getByteCount() / 1024;
            }
        };
        dir = new File(c.getCacheDir(), "covers");
        if (!dir.exists()) dir.mkdirs();
    }

    public void load(String url, ImageView view, int targetW, int targetH) {
        if (url == null || url.isEmpty()) {
            view.setImageDrawable(null);
            return;
        }
        final String key = cacheKey(url);
        view.setTag(key);
        Bitmap cached = mem.get(key);
        if (cached != null) {
            view.setImageBitmap(cached);
            return;
        }
        view.setImageDrawable(null);
        pool.execute(() -> {
            Bitmap bmp = loadFromDisk(key, targetW, targetH);
            if (bmp == null) {
                try {
                    byte[] bytes = SiteApi.fetchImage(url);
                    bmp = decode(bytes, targetW, targetH);
                    if (bmp != null) saveToDisk(key, bytes);
                } catch (Exception ignored) {}
            }
            final Bitmap result = bmp;
            if (result != null) mem.put(key, result);
            main.post(() -> {
                if (key.equals(view.getTag())) {
                    if (result != null) view.setImageBitmap(result);
                }
            });
        });
    }

    public void clearDisk() {
        pool.execute(() -> {
            synchronized (diskLock) {
                File[] files = dir.listFiles();
                if (files != null) for (File f : files) f.delete();
            }
        });
        mem.evictAll();
    }

    private String cacheKey(String url) {
        String clean = url;
        int q = clean.indexOf('?');
        if (q > 0) clean = clean.substring(0, q);
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] d = md.digest(clean.getBytes(Http.UTF8));
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(clean.hashCode());
        }
    }

    private File fileFor(String key) {
        return new File(dir, key + ".img");
    }

    private Bitmap loadFromDisk(String key, int tw, int th) {
        File f = fileFor(key);
        if (!f.exists()) return null;
        try {
            byte[] bytes = readFile(f);
            return decode(bytes, tw, th);
        } catch (Exception e) {
            return null;
        }
    }

    private void saveToDisk(String key, byte[] bytes) {
        try {
            synchronized (diskLock) {
                File f = fileFor(key);
                FileOutputStream os = new FileOutputStream(f);
                os.write(bytes);
                os.close();
                prune();
            }
        } catch (Exception ignored) {}
    }

    private void prune() {
        File[] files = dir.listFiles();
        if (files == null || files.length < 600) return;
        ArrayList<File> list = new ArrayList<>();
        Collections.addAll(list, files);
        Collections.sort(list, new Comparator<File>() {
            @Override
            public int compare(File a, File b) {
                return Long.compare(a.lastModified(), b.lastModified());
            }
        });
        for (int i = 0; i < list.size() / 3; i++) list.get(i).delete();
    }

    private static byte[] readFile(File f) throws Exception {
        java.io.FileInputStream in = new java.io.FileInputStream(f);
        byte[] data = new byte[(int) f.length()];
        int off = 0;
        while (off < data.length) {
            int n = in.read(data, off, data.length - off);
            if (n <= 0) break;
            off += n;
        }
        in.close();
        return data;
    }

    private static Bitmap decode(byte[] bytes, int tw, int th) {
        if (bytes == null || bytes.length == 0) return null;
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o);
        int sample = 1;
        if (o.outWidth > 0 && tw > 0) {
            while (o.outWidth / (sample * 2) >= tw && o.outHeight / (sample * 2) >= th) sample *= 2;
        }
        BitmapFactory.Options o2 = new BitmapFactory.Options();
        o2.inSampleSize = sample;
        o2.inPreferredConfig = Bitmap.Config.RGB_565;
        try {
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o2);
        } catch (OutOfMemoryError e) {
            return null;
        }
    }
}
