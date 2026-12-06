package com.duanju.app;

import android.content.Context;

import org.json.JSONObject;

import java.io.IOException;
import java.net.URLEncoder;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** Access to the site: pages, playback tickets and encrypted cover images. */
public final class SiteApi {

    private static String BASE = Prefs.DEFAULT_BASE;
    private static volatile String KEY = "";
    private static volatile String IV = "";

    private static final Pattern P_KEYS = Pattern.compile("\"imgEncKey\"\\s*:\\s*\"([0-9a-fA-F]{16})\"");
    private static final Pattern P_IV = Pattern.compile("\"imgEncIV\"\\s*:\\s*\"([0-9a-fA-F]{16})\"");

    private SiteApi() {}

    public static void init(Context c) {
        BASE = Prefs.baseUrl(c);
    }

    public static String baseUrl() {
        return BASE;
    }

    public static String abs(String path) {
        if (path == null) return BASE;
        if (path.startsWith("http://") || path.startsWith("https://")) return path;
        if (path.startsWith("/")) return BASE + path;
        return BASE + "/" + path;
    }

    public static String home() throws IOException {
        String html = Http.get(abs("/"));
        updateKeys(html);
        return html;
    }

    public static String category(String path, int page) throws IOException {
        String url = page <= 1 ? abs(path) : abs(path.endsWith("/") ? path + page + "/" : path + "/" + page + "/");
        String html = Http.get(url);
        updateKeys(html);
        return html;
    }

    public static String search(String query, int page) throws IOException {
        String url;
        String q = URLEncoder.encode(query, "UTF-8");
        if (page <= 1) {
            url = abs("/search/?q=" + q);
        } else {
            String next = searchNextUrl;
            url = next != null && !next.isEmpty() ? abs(next) : abs("/search/?q=" + q + "&page=" + page);
        }
        String html = Http.get(url);
        updateKeys(html);
        return html;
    }

    private static volatile String searchNextUrl = "";

    public static void setSearchNext(String url) {
        searchNextUrl = url == null ? "" : url;
    }

    public static String detail(String id) throws IOException {
        String html = Http.get(abs("/drama/" + id + "/"));
        updateKeys(html);
        return html;
    }

    public static Models.PlayInfo playback(String id, int ep) throws IOException {
        String body = Http.postJson(abs("/api/videos/" + id + "/episodes/" + ep + "/playback"), "{}");
        try {
            JSONObject root = new JSONObject(body);
            JSONObject data = root.optJSONObject("data");
            Models.PlayInfo p = new Models.PlayInfo();
            if (data != null) {
                p.src = data.optString("src", "");
                if (p.src.isEmpty()) {
                    JSONObject streams = data.optJSONObject("streams");
                    if (streams != null) p.src = streams.optString("main", "");
                }
                p.hevc = data.optString("srcHevc", "");
                p.title = data.optString("title", "");
                JSONObject cdn = data.optJSONObject("cdn");
                if (cdn != null && p.src.isEmpty()) {
                    p.src = cdn.optString("src", "");
                }
            }
            if (p.src.isEmpty()) throw new IOException("empty playback url");
            return p;
        } catch (org.json.JSONException e) {
            throw new IOException("bad playback response");
        }
    }

    private static void updateKeys(String html) {
        try {
            Matcher k = P_KEYS.matcher(html);
            Matcher i = P_IV.matcher(html);
            if (k.find() && i.find()) {
                KEY = k.group(1);
                IV = i.group(1);
            }
        } catch (Exception ignored) {}
    }

    private static Map<String, String> imageHeaders() {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Accept", "image/avif,image/webp,image/apng,image/*,*/*;q=0.8");
        h.put("Sec-Fetch-Dest", "image");
        h.put("Sec-Fetch-Mode", "no-cors");
        h.put("Sec-Fetch-Site", "cross-site");
        return h;
    }

    /** Asks the site for a freshly signed copy of an expired CDN address. */
    public static String refreshImage(String url) {
        try {
            JSONObject body = new JSONObject();
            body.put("url", url);
            String res = Http.postJson(abs("/api/edge/image"), body.toString());
            JSONObject root = new JSONObject(res);
            JSONObject data = root.optJSONObject("data");
            if (data != null) {
                String fresh = data.optString("url", "");
                JSONObject cfg = data.optJSONObject("image_cdn_config");
                if (cfg != null) {
                    String k = cfg.optString("imgEncKey", "");
                    String i = cfg.optString("imgEncIV", "");
                    if (k.length() == 16 && i.length() == 16) {
                        KEY = k;
                        IV = i;
                    }
                }
                if (!fresh.isEmpty()) return fresh;
            }
        } catch (Exception ignored) {}
        return url;
    }

    /** Downloads a cover and decrypts it when the CDN returns ciphertext. */
    public static byte[] fetchImage(String url) throws Exception {
        String u = url;
        if (KEY.length() != 16 || IV.length() != 16) {
            // No page has been parsed yet (e.g. history opened on a cold start).
            u = refreshImage(u);
        }
        Http.Resp r = Http.request(u, "GET", null, imageHeaders(), BASE + "/");
        if (r.code == 401 || r.code == 403) {
            // Signed CDN links expire; ask the site for a fresh one and retry once.
            u = refreshImage(u);
            r = Http.request(u, "GET", null, imageHeaders(), BASE + "/");
        }
        if (!r.ok() || r.body.length == 0) throw new IOException("image HTTP " + r.code);
        return decryptImage(r.body);
    }

    private static boolean looksLikeImage(byte[] b) {
        if (b.length < 12) return false;
        if ((b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8) return true;
        if ((b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return true;
        if (b[0] == 'G' && b[1] == 'I' && b[2] == 'F') return true;
        if (b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F'
                && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') return true;
        return false;
    }

    public static byte[] decryptImage(byte[] data) {
        if (data == null || data.length == 0) return data;
        if (looksLikeImage(data)) return data;
        String k = KEY;
        String v = IV;
        if (k.length() != 16 || v.length() != 16) return data;
        try {
            int original = data.length;
            int aligned = (original + 15) & ~15;
            byte[] input = data;
            if (aligned != original) {
                input = new byte[aligned];
                System.arraycopy(data, 0, input, 0, original);
            }
            Cipher cipher = Cipher.getInstance("AES/CBC/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,
                    new SecretKeySpec(k.getBytes(Http.UTF8), "AES"),
                    new IvParameterSpec(v.getBytes(Http.UTF8)));
            byte[] plain = cipher.doFinal(input);
            if (plain.length > original) {
                byte[] cut = new byte[original];
                System.arraycopy(plain, 0, cut, 0, original);
                return cut;
            }
            return plain;
        } catch (Exception e) {
            return data;
        }
    }
}
