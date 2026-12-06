import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import javax.imageio.ImageIO;
import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.cert.X509Certificate;
import java.util.zip.GZIPInputStream;

public class ImgTest {
    static final String UA = "Mozilla/5.0 (Linux; Android 13; Pixel 6) AppleWebKit/537.36 "
            + "(KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
    static final Proxy PROXY = new Proxy(Proxy.Type.HTTP, new InetSocketAddress("127.0.0.1", 10809));

    static void trustAll() throws Exception {
        TrustManager[] tm = new TrustManager[]{new X509TrustManager() {
            public void checkClientTrusted(X509Certificate[] c, String a) {}
            public void checkServerTrusted(X509Certificate[] c, String a) {}
            public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        }};
        SSLContext ctx = SSLContext.getInstance("TLS");
        ctx.init(null, tm, new java.security.SecureRandom());
        HttpsURLConnection.setDefaultSSLSocketFactory(ctx.getSocketFactory());
        HttpsURLConnection.setDefaultHostnameVerifier((h, s) -> true);
    }

    static byte[] req(String url, String method, byte[] body, String referer) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection(PROXY);
        c.setConnectTimeout(15000);
        c.setReadTimeout(25000);
        c.setRequestMethod(method);
        c.setRequestProperty("User-Agent", UA);
        c.setRequestProperty("Accept", "*/*");
        c.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9");
        c.setRequestProperty("Accept-Encoding", "gzip");
        if (referer != null) c.setRequestProperty("Referer", referer);
        if (body != null) {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("X-Requested-With", "XMLHttpRequest");
            OutputStream os = c.getOutputStream();
            os.write(body);
            os.close();
        }
        int code = c.getResponseCode();
        InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
        if (is == null) is = c.getErrorStream();
        byte[] data = read(is, c.getContentEncoding());
        System.out.println(method + " " + url.substring(0, Math.min(80, url.length())) + " -> " + code + " " + data.length);
        c.disconnect();
        return data;
    }

    static byte[] read(InputStream is, String enc) throws Exception {
        if (is == null) return new byte[0];
        if (enc != null && enc.toLowerCase().contains("gzip")) is = new GZIPInputStream(is);
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] b = new byte[8192];
        int n;
        while ((n = is.read(b)) > 0) bos.write(b, 0, n);
        is.close();
        return bos.toByteArray();
    }

    public static void main(String[] a) throws Exception {
        trustAll();
        String img = "https://pic.qnlycc.cn/upload_01/upload/20261119/2026111923200714013.jpeg"
                + "?auth_key=1795323600-0-0-9bb4be10be45aaf97840df586df246d6";
        byte[] raw = req(img, "GET", null, "https://aihuangdou.com/");
        System.out.println("first bytes: " + String.format("%02X %02X %02X %02X", raw[0], raw[1], raw[2], raw[3]));
        byte[] plain = raw;
        if ((raw[0] & 0xFF) != 0xFF) {
            Cipher c = Cipher.getInstance("AES/CBC/NoPadding");
            c.init(Cipher.DECRYPT_MODE,
                    new SecretKeySpec("f5d965df75336270".getBytes(StandardCharsets.UTF_8), "AES"),
                    new IvParameterSpec("97b60394abc2fbe1".getBytes(StandardCharsets.UTF_8)));
            plain = c.doFinal(raw);
            System.out.println("decrypted: " + String.format("%02X %02X %02X %02X", plain[0], plain[1], plain[2], plain[3]));
        }
        BufferedImage bi = ImageIO.read(new ByteArrayInputStream(plain));
        System.out.println("image=" + (bi == null ? "null" : bi.getWidth() + "x" + bi.getHeight()));

        byte[] play = req("https://aihuangdou.com/api/videos/34190/episodes/1/playback", "POST",
                "{}".getBytes(StandardCharsets.UTF_8), "https://aihuangdou.com/video/34190/");
        String json = new String(play, StandardCharsets.UTF_8);
        int i = json.indexOf("\"src\":\"");
        String src = "";
        if (i >= 0) {
            int j = json.indexOf('"', i + 7);
            src = json.substring(i + 7, j);
        }
        System.out.println("playback src=" + src.substring(0, Math.min(90, src.length())));
        byte[] m3u8 = req(src, "GET", null, "https://aihuangdou.com/");
        System.out.println("m3u8 head=" + new String(m3u8, StandardCharsets.UTF_8).substring(0, 60).replace("\n", "|"));
    }
}
