package com.duanju.app;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Regex-based extraction for the server-rendered pages. */
public final class Html {

    private static final Pattern P_ARTICLE =
            Pattern.compile("(?s)<article\\s+class=\"drama-card[^\"]*\"(.*?)</article>");
    private static final Pattern P_ID = Pattern.compile("href=\"/drama/(\\d+)/\"");
    private static final Pattern P_TITLE = Pattern.compile("(?s)<h3>(.*?)</h3>");
    private static final Pattern P_TRACK_TITLE = Pattern.compile("data-track-item-name=\"([^\"]*)\"");
    private static final Pattern P_COVER = Pattern.compile("data-src=\"([^\"]+)\"");
    private static final Pattern P_SCORE = Pattern.compile("(?s)card-score.*?</svg>\\s*([0-9]+(?:\\.[0-9]+)?)");
    private static final Pattern P_EPS = Pattern.compile("eps-flag\">(.*?)</span>");
    private static final Pattern P_CARD_META =
            Pattern.compile("(?s)<div class=\"card-info\">.*?<p>(.*?)</p>");
    private static final Pattern P_CARD_DESC = Pattern.compile("card-desc\">(.*?)</p>");
    private static final Pattern P_HOVER = Pattern.compile("(?s)hover-panel\"><span>(.*?)</span>");
    private static final Pattern P_SECTION =
            Pattern.compile("(?s)<section\\s+class=\"section([^\"]*)\">(.*?)</section>");
    private static final Pattern P_H2 = Pattern.compile("(?s)<h2[^>]*>(.*?)</h2>");
    private static final Pattern P_HREF = Pattern.compile("href=\"([^\"]+)\"");
    private static final Pattern P_TAG = Pattern.compile("<[^>]+>");
    private static final Pattern P_WS = Pattern.compile("\\s+");
    private static final Pattern P_NUM_ENTITY = Pattern.compile("&#(x?)([0-9a-fA-F]+);");

    private Html() {}

    public static String strip(String s) {
        if (s == null) return "";
        String noTags = P_TAG.matcher(s).replaceAll(" ");
        return decode(P_WS.matcher(noTags).replaceAll(" ")).trim();
    }

    public static String decode(String s) {
        if (s == null) return "";
        String out = s.replace("&nbsp;", " ")
                .replace("&amp;", "&")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&apos;", "'")
                .replace("&#39;", "'")
                .replace("&#34;", "\"")
                .replace("&#x27;", "'")
                .replace("&ldquo;", "\u201c")
                .replace("&rdquo;", "\u201d")
                .replace("&hellip;", "\u2026")
                .replace("&middot;", "\u00b7");
        Matcher m = P_NUM_ENTITY.matcher(out);
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            try {
                int cp = Integer.parseInt(m.group(2), m.group(1).isEmpty() ? 10 : 16);
                m.appendReplacement(sb, Matcher.quoteReplacement(new String(Character.toChars(cp))));
            } catch (Exception e) {
                m.appendReplacement(sb, Matcher.quoteReplacement(m.group(0)));
            }
        }
        m.appendTail(sb);
        return sb.toString();
    }

    public static String first(String text, String regex) {
        if (text == null) return "";
        Matcher m = Pattern.compile(regex, Pattern.DOTALL).matcher(text);
        return m.find() ? m.group(1) : "";
    }

    public static int firstInt(String text, String regex, int def) {
        String v = first(text, regex);
        try {
            return Integer.parseInt(v.trim());
        } catch (Exception e) {
            return def;
        }
    }

    /** Parses every drama card in the given HTML fragment. */
    public static List<Models.Drama> cards(String html) {
        List<Models.Drama> out = new ArrayList<>();
        if (html == null) return out;
        Map<String, Boolean> seen = new LinkedHashMap<>();
        Matcher m = P_ARTICLE.matcher(html);
        while (m.find()) {
            String block = m.group(1);
            if (block.contains("data-ssp-shell") || block.contains("data-ssp-slot-key")) continue;
            Matcher idm = P_ID.matcher(block);
            if (!idm.find()) continue;
            String id = idm.group(1);
            if (seen.containsKey(id)) continue;
            Models.Drama d = new Models.Drama();
            d.id = id;
            String title = first(block, "(?s)<h3>(.*?)</h3>");
            if (title.isEmpty()) title = first(block, "data-track-item-name=\"([^\"]*)\"");
            d.title = strip(title);
            Matcher cm = P_COVER.matcher(block);
            if (cm.find()) d.cover = decode(cm.group(1));
            Matcher sm = P_SCORE.matcher(block);
            if (sm.find()) d.score = sm.group(1);
            Matcher em = P_EPS.matcher(block);
            if (em.find()) d.eps = strip(em.group(1));
            String meta = strip(first(block, "(?s)<div class=\"card-info\">.*?<p>(.*?)</p>"));
            splitMeta(d, meta);
            String desc = strip(first(block, "card-desc\">(.*?)</p>"));
            if (desc.isEmpty()) desc = strip(first(block, "(?s)hover-panel\"><span>(.*?)</span>"));
            d.desc = desc;
            d.epTotal = parseEpCount(d.eps);
            out.add(d);
            seen.put(id, Boolean.TRUE);
        }
        return out;
    }

    private static void splitMeta(Models.Drama d, String meta) {
        if (meta == null || meta.isEmpty()) return;
        String[] parts = meta.split("\\s*[·|]\\s*");
        int i = 0;
        if (i < parts.length) d.cate = parts[i++].trim();
        if (i < parts.length) d.tag = parts[i++].trim();
        if (i < parts.length) d.hot = parts[i++].trim();
        // Some pages only show "AI短剧 · 现代"; keep whatever is left out of cate/tag.
        if (d.cate.length() > 24) d.cate = "";
    }

    public static int parseEpCount(String text) {
        if (text == null) return 0;
        Matcher m = Pattern.compile("(\\d+)\\s*集").matcher(text);
        int best = 0;
        while (m.find()) {
            try {
                best = Math.max(best, Integer.parseInt(m.group(1)));
            } catch (Exception ignored) {}
        }
        return best;
    }

    /** Parses the home page's section blocks. */
    public static List<Models.Section> sections(String html) {
        List<Models.Section> out = new ArrayList<>();
        Matcher m = P_SECTION.matcher(html);
        while (m.find()) {
            String body = m.group(2);
            List<Models.Drama> items = cards(body);
            if (items.isEmpty()) continue;
            Models.Section s = new Models.Section();
            s.title = strip(first(body, "(?s)<h2[^>]*>(.*?)</h2>"));
            if (s.title.isEmpty()) continue;
            Matcher hm = P_HREF.matcher(body);
            if (hm.find()) s.moreUrl = hm.group(1);
            s.items = items;
            out.add(s);
        }
        return out;
    }

    public static Models.Detail detail(String html) {
        Models.Detail d = new Models.Detail();
        d.id = first(html, "data-drama-id=\"(\\d+)\"");
        d.title = strip(first(html, "(?s)<h1[^>]*>(.*?)</h1>"));
        d.cover = decode(first(html, "(?s)class=\"poster-img\".*?data-src=\"([^\"]+)\""));
        d.status = strip(first(html, "detail-cover-status\">(.*?)</span>"));
        String stats = strip(first(html, "(?s)<p class=\"detail-stats\">(.*?)</p>"));
        d.score = first(stats, "([0-9]+(?:\\.[0-9]+)?)\\s*分");
        d.year = first(stats, "((?:19|20)\\d{2})");
        d.heat = first(stats, "([0-9.]+(?:万|亿)?)\\s*热度");
        d.intro = strip(first(html, "(?s)id=\"nineDetailIntro\">(.*?)</p>"));
        String tagsBlock = first(html, "(?s)<div class=\"detail-tags\">(.*?)</div>");
        Matcher tm = Pattern.compile("<a[^>]*>(.*?)</a>").matcher(tagsBlock);
        while (tm.find()) {
            String t = strip(tm.group(1));
            if (!t.isEmpty()) d.tags.add(t);
        }
        d.epTotal = firstInt(html, "id=\"nineEpisodeGrid\"[^>]*data-total=\"(\\d+)\"", 0);
        if (d.epTotal == 0) {
            Matcher em = Pattern.compile("/video/" + Pattern.quote(d.id) + "/(\\d+)/").matcher(html);
            while (em.find()) {
                try {
                    d.epTotal = Math.max(d.epTotal, Integer.parseInt(em.group(1)));
                } catch (Exception ignored) {}
            }
        }
        int ri = html.indexOf("nine-detail-recos");
        if (ri > 0) {
            int end = html.indexOf("</section>", ri);
            if (end > ri) d.recos = cards(html.substring(ri, end));
        }
        return d;
    }

    /** Returns the href of the next-page link, or "". */
    public static String nextPage(String html) {
        Matcher m = Pattern.compile("(?s)<a[^>]*data-pager-dir=\"next\"[^>]*>").matcher(html);
        if (m.find()) {
            Matcher h = P_HREF.matcher(m.group(0));
            if (h.find()) return h.group(1);
        }
        return "";
    }

    public static int searchCount(String html) {
        return firstInt(html, "data-search-result-count=\"(\\d+)\"", -1);
    }

    /** Reads the per-page AES credentials used for cover images. */
    public static String[] imageKeys(String html) {
        String key = first(html, "\"imgEncKey\"\\s*:\\s*\"([0-9a-fA-F]{16})\"");
        String iv = first(html, "\"imgEncIV\"\\s*:\\s*\"([0-9a-fA-F]{16})\"");
        if (key.isEmpty() || iv.isEmpty()) return null;
        return new String[]{key, iv};
    }
}
