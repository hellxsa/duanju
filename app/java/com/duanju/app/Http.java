package com.duanju.app;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.CookieHandler;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.GZIPInputStream;

/** Minimal HTTP client built on HttpURLConnection (no third-party dependencies). */
public final class Http {

    public static final String UA =
            "Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 "
                    + "(KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";

    public static final Charset UTF8 = Charset.forName("UTF-8");

    private static final CookieManager COOKIES = new CookieManager(null, CookiePolicy.ACCEPT_ALL);

    static {
        CookieHandler.setDefault(COOKIES);
    }

    private Http() {}

    public static final class Resp {
        public final int code;
        public final byte[] body;
        public final Map<String, String> headers;

        Resp(int code, byte[] body, Map<String, String> headers) {
            this.code = code;
            this.body = body == null ? new byte[0] : body;
            this.headers = headers;
        }

        public String text() {
            return new String(body, UTF8);
        }

        public boolean ok() {
            return code >= 200 && code < 300;
        }
    }

    public static Resp request(String url, String method, byte[] body, Map<String, String> extra,
                               String referer) throws IOException {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(25000);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestMethod(method);
            conn.setRequestProperty("User-Agent", UA);
            conn.setRequestProperty("Accept", "text/html,application/xhtml+xml,application/json,image/*,*/*;q=0.8");
            conn.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.6");
            conn.setRequestProperty("Accept-Encoding", "gzip");
            if (referer != null) conn.setRequestProperty("Referer", referer);
            if (extra != null) {
                for (Map.Entry<String, String> e : extra.entrySet()) {
                    conn.setRequestProperty(e.getKey(), e.getValue());
                }
            }
            if (body != null) {
                conn.setDoOutput(true);
                conn.setFixedLengthStreamingMode(body.length);
                OutputStream os = conn.getOutputStream();
                os.write(body);
                os.close();
            }
            int code = conn.getResponseCode();
            InputStream is = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (is == null) is = conn.getErrorStream();
            byte[] bytes = readAll(is, conn.getContentEncoding());
            Map<String, String> hs = new LinkedHashMap<>();
            for (Map.Entry<String, List<String>> e : conn.getHeaderFields().entrySet()) {
                if (e.getKey() != null && e.getValue() != null && !e.getValue().isEmpty()) {
                    hs.put(e.getKey(), e.getValue().get(0));
                }
            }
            return new Resp(code, bytes, hs);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static byte[] readAll(InputStream is, String encoding) throws IOException {
        if (is == null) return new byte[0];
        InputStream in = is;
        if (encoding != null && encoding.toLowerCase().contains("gzip")) {
            in = new GZIPInputStream(is);
        }
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        try {
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        } finally {
            try { in.close(); } catch (Exception ignored) {}
        }
        return bos.toByteArray();
    }

    public static String get(String url) throws IOException {
        Resp r = request(url, "GET", null, null, SiteApi.baseUrl() + "/");
        if (!r.ok()) throw new IOException("HTTP " + r.code + " for " + url);
        return r.text();
    }

    public static String postJson(String url, String json) throws IOException {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("Content-Type", "application/json; charset=utf-8");
        h.put("X-Requested-With", "XMLHttpRequest");
        h.put("Origin", SiteApi.baseUrl());
        Resp r = request(url, "POST", json.getBytes(UTF8), h, SiteApi.baseUrl() + "/");
        if (!r.ok()) throw new IOException("HTTP " + r.code + " for " + url);
        return r.text();
    }
}
