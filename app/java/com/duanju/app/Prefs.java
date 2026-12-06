package com.duanju.app;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

/** Local preferences: watch history, favourites, line (domain) and age gate. */
public final class Prefs {

    private static final String NAME = "duanju";
    private static final String KEY_BASE = "base_url";
    private static final String KEY_AGE = "age_ok";
    private static final String KEY_HISTORY = "history";
    private static final String KEY_FAV = "favorites";
    public static final String DEFAULT_BASE = "https://aihuangdou.com";

    private Prefs() {}

    public static SharedPreferences sp(Context c) {
        return c.getApplicationContext().getSharedPreferences(NAME, Context.MODE_PRIVATE);
    }

    public static String baseUrl(Context c) {
        String v = sp(c).getString(KEY_BASE, DEFAULT_BASE);
        if (v == null || v.trim().isEmpty()) v = DEFAULT_BASE;
        v = v.trim();
        while (v.endsWith("/")) v = v.substring(0, v.length() - 1);
        if (!v.startsWith("http")) v = "https://" + v;
        return v;
    }

    public static void setBaseUrl(Context c, String v) {
        sp(c).edit().putString(KEY_BASE, v).apply();
    }

    public static boolean ageConfirmed(Context c) {
        return sp(c).getBoolean(KEY_AGE, false);
    }

    public static void setAgeConfirmed(Context c, boolean v) {
        sp(c).edit().putBoolean(KEY_AGE, v).apply();
    }

    public static synchronized void addHistory(Context c, Models.Drama d, int ep, int epTotal,
                                               long posMs, long durMs) {
        try {
            JSONArray arr = new JSONArray(sp(c).getString(KEY_HISTORY, "[]"));
            JSONArray out = new JSONArray();
            JSONObject item = new JSONObject();
            item.put("id", d.id);
            item.put("title", d.title);
            item.put("cover", d.cover);
            item.put("ep", ep);
            item.put("epTotal", epTotal);
            item.put("pos", posMs);
            item.put("dur", durMs);
            item.put("ts", System.currentTimeMillis());
            out.put(item);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o != null && !d.id.equals(o.optString("id"))) out.put(o);
            }
            sp(c).edit().putString(KEY_HISTORY, out.toString()).apply();
        } catch (Exception ignored) {}
    }

    public static JSONArray history(Context c) {
        try {
            return new JSONArray(sp(c).getString(KEY_HISTORY, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    /** Returns this drama's most recent history record, or null. */
    public static JSONObject findHistory(Context c, String id) {
        if (id == null) return null;
        JSONArray arr = history(c);
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o != null && id.equals(o.optString("id"))) return o;
        }
        return null;
    }

    public static void removeHistory(Context c, String id) {
        try {
            JSONArray arr = history(c);
            JSONArray out = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o != null && !id.equals(o.optString("id"))) out.put(o);
            }
            sp(c).edit().putString(KEY_HISTORY, out.toString()).apply();
        } catch (Exception ignored) {}
    }

    public static void clearHistory(Context c) {
        sp(c).edit().putString(KEY_HISTORY, "[]").apply();
    }

    public static JSONArray favorites(Context c) {
        try {
            return new JSONArray(sp(c).getString(KEY_FAV, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    public static void clearFavorites(Context c) {
        sp(c).edit().putString(KEY_FAV, "[]").apply();
    }

    public static boolean isFavorite(Context c, String id) {        JSONArray arr = favorites(c);
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o != null && id.equals(o.optString("id"))) return true;
        }
        return false;
    }

    public static boolean toggleFavorite(Context c, Models.Drama d) {
        try {
            JSONArray arr = favorites(c);
            JSONArray out = new JSONArray();
            boolean found = false;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                if (d.id.equals(o.optString("id"))) {
                    found = true;
                } else {
                    out.put(o);
                }
            }
            if (!found) {
                JSONObject o = new JSONObject();
                o.put("id", d.id);
                o.put("title", d.title);
                o.put("cover", d.cover);
                o.put("score", d.score);
                o.put("eps", d.eps);
                o.put("cate", d.cate);
                o.put("tag", d.tag);
                o.put("hot", d.hot);
                o.put("desc", d.desc);
                o.put("epTotal", d.epTotal);
                o.put("ts", System.currentTimeMillis());
                out.put(o);
            }
            sp(c).edit().putString(KEY_FAV, out.toString()).apply();
            return !found;
        } catch (Exception e) {
            return false;
        }
    }

    public static Models.Drama dramaFrom(JSONObject o) {
        Models.Drama d = new Models.Drama();
        d.id = o.optString("id");
        d.title = o.optString("title");
        d.cover = o.optString("cover");
        d.score = o.optString("score");
        d.eps = o.optString("eps");
        d.cate = o.optString("cate");
        d.tag = o.optString("tag");
        d.hot = o.optString("hot");
        d.desc = o.optString("desc");
        d.epTotal = o.optInt("epTotal", Html.parseEpCount(d.eps));
        return d;
    }
}
