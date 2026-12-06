package com.duanju.app;

import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

/** 我的：观看记录、收藏与设置。 */
public class MineScreen extends Screen {

    private ScrollView scroll;
    private LinearLayout content;

    public MineScreen(MainActivity host) {
        super(host);
        LinearLayout root = Ui.column(host);
        root.addView(toolbar("我的", true, false), Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(host, 58)));
        scroll = new ScrollView(host);
        scroll.setVerticalScrollBarEnabled(false);
        content = Ui.column(host);
        content.setPadding(Ui.dp(host, 16), Ui.dp(host, 4), Ui.dp(host, 16), Ui.dp(host, 30));
        scroll.addView(content);
        root.addView(scroll, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        addView(root, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    @Override
    public void onShow() {
        rebuild();
    }

    @Override
    protected void onRefresh() {
        rebuild();
    }

    private void rebuild() {
        content.removeAllViews();

        TextView head = Ui.text(host, "本地资料", 12, Ui.color(host, R.color.sub), false);
        content.addView(head);
        content.addView(Ui.spacer(host, 8));

        LinearLayout stat = Ui.row(host);
        stat.setBackgroundResource(R.drawable.bg_card);
        stat.setPadding(Ui.dp(host, 16), Ui.dp(host, 16), Ui.dp(host, 16), Ui.dp(host, 16));
        int hCount = Prefs.history(host).length();
        int fCount = Prefs.favorites(host).length();
        stat.addView(statCell(String.valueOf(hCount), "观看记录"), new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        stat.addView(statCell(String.valueOf(fCount), "收藏"), new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        stat.addView(statCell(versionName(), "版本"), new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        content.addView(stat);

        // 继续观看
        JSONArray hist = Prefs.history(host);
        if (hist.length() > 0) {
            content.addView(Ui.spacer(host, 24));
            content.addView(sectionTitle("继续观看", "清空", () -> {
                confirm("清空观看记录？", () -> {
                    Prefs.clearHistory(host);
                    rebuild();
                });
            }));
            int max = Math.min(hist.length(), 6);
            for (int i = 0; i < max; i++) {
                JSONObject o = hist.optJSONObject(i);
                if (o == null) continue;
                content.addView(historyRow(o));
            }
        }

        // 收藏
        JSONArray fav = Prefs.favorites(host);
        if (fav.length() > 0) {
            content.addView(Ui.spacer(host, 24));
            content.addView(sectionTitle("我的收藏", "清空", () -> {
                confirm("清空收藏？", () -> {
                    Prefs.clearFavorites(host);
                    rebuild();
                });
            }));
            GridGroup grid = new GridGroup(host, 3);
            int gap = Ui.dp(host, 10);
            int cardW = (Ui.screenWidth(host) - Ui.dp(host, 32) - gap * 2) / 3;
            int max = Math.min(fav.length(), 9);
            for (int i = 0; i < max; i++) {
                JSONObject o = fav.optJSONObject(i);
                if (o == null) continue;
                grid.addView(new DramaCard(host, Prefs.dramaFrom(o), cardW));
            }
            content.addView(grid);
        }

        content.addView(Ui.spacer(host, 26));
        content.addView(Ui.text(host, "设置", 15, Ui.color(host, R.color.text), true));
        content.addView(Ui.spacer(host, 8));

        content.addView(settingRow("线路 / 域名", Prefs.baseUrl(host), this::editBase));
        content.addView(settingRow("清除封面缓存", "释放本地图片缓存", () -> {
            ImageLoader.get(host).clearDisk();
            Ui.toast(host, "已清理");
        }));
        content.addView(settingRow("访问网页版", SiteApi.baseUrl(), () ->
                WebActivity.open(host, SiteApi.baseUrl(), "网页版")));
        content.addView(settingRow("关于与免责声明", "内容来源与使用说明", this::showAbout));

        content.addView(Ui.spacer(host, 26));
        TextView foot = Ui.text(host, "数据来源：" + SiteApi.baseUrl()
                + "\n本应用为非官方客户端，仅用于个人学习研究。", 10,
                Ui.color(host, R.color.sub), false);
        foot.setGravity(Gravity.CENTER);
        foot.setLineSpacing(Ui.dp(host, 3), 1f);
        content.addView(foot, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
    }

    private String versionName() {
        try {
            return "v" + host.getPackageManager()
                    .getPackageInfo(host.getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "v1.2";
        }
    }

    private View statCell(String value, String label) {
        LinearLayout c = Ui.column(host);
        c.setGravity(Gravity.CENTER);
        TextView v = Ui.text(host, value, 19, Ui.color(host, R.color.accent), true);
        TextView l = Ui.text(host, label, 10, Ui.color(host, R.color.sub), false);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Ui.dp(host, 3);
        c.addView(v);
        c.addView(l, lp);
        return c;
    }

    private View sectionTitle(String title, String action, Runnable onAction) {
        LinearLayout row = Ui.row(host);
        row.addView(Ui.text(host, title, 15, Ui.color(host, R.color.text), true),
                new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        if (action != null && !action.isEmpty()) {
            TextView a = Ui.text(host, action, 11, Ui.color(host, R.color.sub), false);
            a.setPadding(Ui.dp(host, 8), Ui.dp(host, 4), 0, Ui.dp(host, 4));
            a.setOnClickListener(v -> {
                if (onAction != null) onAction.run();
            });
            row.addView(a);
        }
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Ui.dp(host, 10);
        row.setLayoutParams(lp);
        return row;
    }

    private View historyRow(JSONObject o) {
        final Models.Drama d = Prefs.dramaFrom(o);
        final int ep = Math.max(1, o.optInt("ep", 1));
        final int epTotal = Math.max(ep, o.optInt("epTotal", ep));
        final long pos = o.optLong("pos", 0);

        LinearLayout row = Ui.row(host);
        row.setBackgroundResource(R.drawable.bg_card);
        row.setPadding(Ui.dp(host, 10), Ui.dp(host, 10), Ui.dp(host, 10), Ui.dp(host, 10));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Ui.dp(host, 8);
        row.setLayoutParams(lp);

        ImageView cover = new ImageView(host);
        cover.setScaleType(ImageView.ScaleType.CENTER_CROP);
        cover.setBackgroundResource(R.drawable.bg_poster);
        cover.setClipToOutline(true);
        row.addView(cover, new LinearLayout.LayoutParams(Ui.dp(host, 58), Ui.dp(host, 82)));
        ImageLoader.get(host).load(d.cover, cover, Ui.dp(host, 58), Ui.dp(host, 82));

        LinearLayout info = Ui.column(host);
        LinearLayout.LayoutParams ilp = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        ilp.leftMargin = Ui.dp(host, 10);
        row.addView(info, ilp);
        TextView title = Ui.text(host, d.title, 14, Ui.color(host, R.color.text), true);
        title.setMaxLines(1);
        title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        info.addView(title);
        TextView sub = Ui.text(host, "看到第 " + ep + " 集" + (epTotal > 0 ? " / 共 " + epTotal + " 集" : ""),
                11, Ui.color(host, R.color.sub), false);
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        slp.topMargin = Ui.dp(host, 4);
        info.addView(sub, slp);

        TextView del = Ui.text(host, "移除", 11, Ui.color(host, R.color.sub), false);
        del.setPadding(Ui.dp(host, 8), Ui.dp(host, 6), Ui.dp(host, 4), Ui.dp(host, 6));
        del.setOnClickListener(v -> {
            Prefs.removeHistory(host, d.id);
            rebuild();
        });
        row.addView(del);

        row.setOnClickListener(v -> PlayerActivity.play(host, d, ep, epTotal, pos));
        return row;
    }

    private View settingRow(String title, String sub, Runnable action) {
        LinearLayout row = Ui.row(host);
        row.setBackgroundResource(R.drawable.bg_card);
        row.setPadding(Ui.dp(host, 14), Ui.dp(host, 13), Ui.dp(host, 14), Ui.dp(host, 13));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Ui.dp(host, 8);
        row.setLayoutParams(lp);

        LinearLayout col = Ui.column(host);
        col.addView(Ui.text(host, title, 13, Ui.color(host, R.color.text), true));
        TextView s = Ui.text(host, sub, 10, Ui.color(host, R.color.sub), false);
        s.setMaxLines(1);
        s.setEllipsize(android.text.TextUtils.TruncateAt.MIDDLE);
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        slp.topMargin = Ui.dp(host, 3);
        col.addView(s, slp);
        row.addView(col, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        row.addView(Ui.icon(host, R.drawable.ic_chevron_right, 16, Ui.color(host, R.color.sub)));
        row.setOnClickListener(v -> action.run());
        return row;
    }

    private void editBase() {
        LinearLayout box = Ui.column(host);
        box.setPadding(Ui.dp(host, 22), Ui.dp(host, 20), Ui.dp(host, 22), Ui.dp(host, 8));
        box.addView(Ui.text(host, "线路域名", 16, Ui.color(host, R.color.text), true));
        TextView tip = Ui.text(host, "站点更换域名后，在这里填写新域名即可。", 11,
                Ui.color(host, R.color.sub), false);
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tlp.topMargin = Ui.dp(host, 6);
        box.addView(tip, tlp);

        EditText input = new EditText(host);
        input.setSingleLine(true);
        input.setText(Prefs.baseUrl(host));
        input.setTextSize(13);
        input.setTextColor(Ui.color(host, R.color.text));
        input.setBackgroundResource(R.drawable.bg_chip);
        input.setPadding(Ui.dp(host, 12), Ui.dp(host, 9), Ui.dp(host, 12), Ui.dp(host, 9));
        LinearLayout.LayoutParams ilp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        ilp.topMargin = Ui.dp(host, 14);
        box.addView(input, ilp);

        AlertDialog dlg = new AlertDialog.Builder(host, R.style.DialogTheme)
                .setView(box)
                .setPositiveButton("保存", null)
                .setNegativeButton("取消", null)
                .create();
        dlg.setOnShowListener(d -> dlg.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String v2 = input.getText().toString().trim();
            if (v2.isEmpty()) return;
            Prefs.setBaseUrl(host, v2);
            SiteApi.init(host);
            dlg.dismiss();
            Ui.toast(host, "已切换到 " + SiteApi.baseUrl());
            host.reloadAll();
        }));
        dlg.show();
        if (dlg.getWindow() != null) {
            dlg.getWindow().setLayout((int) (Ui.screenWidth(host) * 0.9f),
                    ViewGroup.LayoutParams.WRAP_CONTENT);
        }
    }

    private void showAbout() {
        LinearLayout box = Ui.column(host);
        box.setPadding(Ui.dp(host, 22), Ui.dp(host, 20), Ui.dp(host, 22), Ui.dp(host, 6));
        box.addView(Ui.text(host, host.getString(R.string.about), 16, Ui.color(host, R.color.text), true));
        TextView body = Ui.text(host, host.getString(R.string.about_body), 12,
                Ui.color(host, R.color.text2), false);
        body.setLineSpacing(Ui.dp(host, 4), 1f);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Ui.dp(host, 12);
        box.addView(body, lp);
        AlertDialog dlg = new AlertDialog.Builder(host, R.style.DialogTheme)
                .setView(box)
                .setPositiveButton("知道了", null)
                .create();
        dlg.show();
        if (dlg.getWindow() != null) {
            dlg.getWindow().setLayout((int) (Ui.screenWidth(host) * 0.9f),
                    ViewGroup.LayoutParams.WRAP_CONTENT);
        }
    }

    private void confirm(String msg, Runnable ok) {
        new AlertDialog.Builder(host, R.style.DialogTheme)
                .setMessage(msg)
                .setPositiveButton("确定", (d, w) -> ok.run())
                .setNegativeButton("取消", null)
                .show();
    }
}
