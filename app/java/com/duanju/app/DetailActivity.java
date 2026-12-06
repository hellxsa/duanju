package com.duanju.app;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.List;

/** 剧集详情页。 */
public class DetailActivity extends Activity {

    private FrameLayout body;
    private String id;
    private String fallbackTitle;
    private Models.Detail detail;
    private boolean favorite;
    private ImageView favIcon;
    private TextView favBtn;
    private GridGroup epsGrid;
    private TextView playBtn;
    private TextView continueTip;
    private int savedEp;
    private long savedPos;
    private long savedDur;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        SiteApi.init(this);
        id = getIntent().getStringExtra("id");
        fallbackTitle = getIntent().getStringExtra("title");
        if (id == null || id.isEmpty()) {
            finish();
            return;
        }
        favorite = Prefs.isFavorite(this, id);
        loadHistory();

        LinearLayout root = Ui.column(this);
        root.setBackgroundColor(Ui.color(this, R.color.bg));
        root.setFitsSystemWindows(true);

        LinearLayout bar = Ui.row(this);
        bar.setPadding(Ui.dp(this, 10), 0, Ui.dp(this, 10), 0);
        bar.setBackgroundColor(Ui.color(this, R.color.bg));
        View back = iconButton(R.drawable.ic_back, v -> finish());
        bar.addView(back);
        TextView title = Ui.text(this, fallbackTitle == null ? "详情" : fallbackTitle, 14,
                Ui.color(this, R.color.text), true);
        title.setMaxLines(1);
        title.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        tlp.leftMargin = Ui.dp(this, 6);
        bar.addView(title, tlp);
        favIcon = Ui.icon(this, favorite ? R.drawable.ic_star_filled : R.drawable.ic_star, 21,
                favorite ? Ui.color(this, R.color.accent) : Ui.color(this, R.color.text2));
        FrameLayout favWrap = wrapIcon(favIcon);
        favWrap.setOnClickListener(v -> toggleFav());
        bar.addView(favWrap);
        bar.addView(iconButton(R.drawable.ic_more, v ->
                WebActivity.open(this, SiteApi.abs("/drama/" + id + "/"), "详情")));
        root.addView(bar, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 54)));

        body = new FrameLayout(this);
        root.addView(body, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);

        body.addView(loadingView(), new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        load();
    }

    private View iconButton(int res, View.OnClickListener click) {
        ImageView icon = Ui.icon(this, res, 20, Ui.color(this, R.color.text2));
        FrameLayout wrap = wrapIcon(icon);
        wrap.setOnClickListener(click);
        return wrap;
    }

    private FrameLayout wrapIcon(ImageView icon) {
        FrameLayout wrap = new FrameLayout(this);
        int size = Ui.dp(this, 40);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(Ui.dp(this, 22), Ui.dp(this, 22));
        lp.gravity = Gravity.CENTER;
        wrap.addView(icon, lp);
        wrap.setLayoutParams(new LinearLayout.LayoutParams(size, size));
        wrap.setClickable(true);
        wrap.setFocusable(true);
        return wrap;
    }

    private View loadingView() {
        LinearLayout box = Ui.column(this);
        box.setGravity(Gravity.CENTER);
        android.widget.ProgressBar pb = new android.widget.ProgressBar(this);
        box.addView(pb, new LinearLayout.LayoutParams(Ui.dp(this, 32), Ui.dp(this, 32)));
        TextView t = Ui.text(this, getString(R.string.loading), 12, Ui.color(this, R.color.sub), false);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Ui.dp(this, 10);
        box.addView(t, lp);
        return box;
    }

    private void load() {
        new Thread(() -> {
            try {
                String html = SiteApi.detail(id);
                Models.Detail d = Html.detail(html);
                runOnUiThread(() -> {
                    detail = d;
                    if (d.title.isEmpty() && fallbackTitle != null) d.title = fallbackTitle;
                    build();
                });
            } catch (Exception e) {
                runOnUiThread(this::showError);
            }
        }, "detail").start();
    }

    private void showError() {
        body.removeAllViews();
        LinearLayout box = Ui.column(this);
        box.setGravity(Gravity.CENTER);
        box.setPadding(Ui.dp(this, 30), 0, Ui.dp(this, 30), 0);
        box.addView(Ui.text(this, getString(R.string.net_error), 13, Ui.color(this, R.color.sub), false));
        TextView retry = Ui.button(this, getString(R.string.retry), true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = Ui.dp(this, 14);
        lp.gravity = Gravity.CENTER_HORIZONTAL;
        box.addView(retry, lp);
        retry.setOnClickListener(v -> {
            body.removeAllViews();
            body.addView(loadingView(), new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            load();
        });
        body.addView(box, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void build() {
        body.removeAllViews();
        ScrollView sv = new ScrollView(this);
        sv.setVerticalScrollBarEnabled(false);
        LinearLayout content = Ui.column(this);
        content.setPadding(Ui.dp(this, 16), Ui.dp(this, 6), Ui.dp(this, 16), Ui.dp(this, 30));

        // 头部
        LinearLayout hero = Ui.row(this);
        hero.setGravity(Gravity.TOP);

        ImageView cover = new ImageView(this);
        cover.setScaleType(ImageView.ScaleType.CENTER_CROP);
        cover.setBackgroundResource(R.drawable.bg_poster);
        cover.setClipToOutline(true);
        hero.addView(cover, new LinearLayout.LayoutParams(Ui.dp(this, 112), Ui.dp(this, 160)));
        ImageLoader.get(this).load(detail.cover, cover, Ui.dp(this, 112), Ui.dp(this, 160));

        LinearLayout info = Ui.column(this);
        LinearLayout.LayoutParams ilp = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        ilp.leftMargin = Ui.dp(this, 14);
        hero.addView(info, ilp);

        TextView title = Ui.text(this, detail.title, 19, Ui.color(this, R.color.text), true);
        title.setTypeface(Typeface.create("sans-serif-black", Typeface.BOLD));
        title.setLineSpacing(Ui.dp(this, 2), 1f);
        info.addView(title);

        FlowLayout chips = new FlowLayout(this, 6, 6);
        LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        clp.topMargin = Ui.dp(this, 8);
        info.addView(chips, clp);
        if (!detail.score.isEmpty()) chips.addView(chip(detail.score + " 分", true));
        if (!detail.status.isEmpty()) chips.addView(chip(detail.status, false));
        if (!detail.year.isEmpty()) chips.addView(chip(detail.year, false));
        if (!detail.heat.isEmpty()) chips.addView(chip(detail.heat + " 热度", false));

        if (!detail.tags.isEmpty()) {
            FlowLayout tags = new FlowLayout(this, 6, 6);
            LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            tlp.topMargin = Ui.dp(this, 8);
            info.addView(tags, tlp);
            for (String t : detail.tags) tags.addView(chip("#" + t, false));
        }

        content.addView(hero);
        content.addView(Ui.spacer(this, 16));

        // 操作
        LinearLayout actions = Ui.row(this);
        playBtn = Ui.button(this, "▶  播放第 1 集", true);
        playBtn.setTextSize(14);
        actions.addView(playBtn, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        favBtn = Ui.button(this, favorite ? "已收藏" : "收藏", false);
        LinearLayout.LayoutParams flp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        flp.leftMargin = Ui.dp(this, 10);
        actions.addView(favBtn, flp);
        playBtn.setOnClickListener(v -> playEpisode(savedEp > 0 ? savedEp : 1,
                savedEp > 0 ? savedPos : 0));
        favBtn.setOnClickListener(v -> toggleFav());
        content.addView(actions);

        continueTip = Ui.text(this, "", 10, Ui.color(this, R.color.sub), false);
        LinearLayout.LayoutParams ctlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        ctlp.topMargin = Ui.dp(this, 8);
        content.addView(continueTip, ctlp);

        // 简介
        if (!detail.intro.isEmpty()) {
            content.addView(Ui.spacer(this, 22));
            content.addView(sectionTitle("剧情简介"));
            final TextView intro = Ui.text(this, detail.intro, 12, Ui.color(this, R.color.text2), false);
            intro.setLineSpacing(Ui.dp(this, 4), 1f);
            intro.setMaxLines(4);
            intro.setEllipsize(TextUtils.TruncateAt.END);
            content.addView(intro);
            final TextView toggle = Ui.text(this, "展开全部", 11, Ui.color(this, R.color.accent), false);
            LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            tlp.topMargin = Ui.dp(this, 6);
            content.addView(toggle, tlp);
            toggle.setOnClickListener(v -> {
                if (intro.getMaxLines() == 4) {
                    intro.setMaxLines(100);
                    toggle.setText("收起");
                } else {
                    intro.setMaxLines(4);
                    toggle.setText("展开全部");
                }
            });
        }

        // 选集
        int total = Math.max(detail.epTotal, 1);
        content.addView(Ui.spacer(this, 22));
        content.addView(sectionTitle("选集 · 共 " + total + " 集"));
        epsGrid = new GridGroup(this, 5, 8, 8);
        int max = Math.min(total, 200);
        for (int i = 1; i <= max; i++) {
            final int n = i;
            TextView b = Ui.text(this, String.valueOf(i), 13, Ui.color(this, R.color.text2), true);
            b.setGravity(Gravity.CENTER);
            b.setBackgroundResource(R.drawable.bg_chip);
            b.setPadding(0, Ui.dp(this, 9), 0, Ui.dp(this, 9));
            b.setClickable(true);
            b.setOnClickListener(v -> playEpisode(n, n == savedEp ? savedPos : 0));
            epsGrid.addView(b);
        }
        content.addView(epsGrid);

        // 推荐
        List<Models.Drama> recos = detail.recos;
        if (recos != null && !recos.isEmpty()) {
            content.addView(Ui.spacer(this, 26));
            content.addView(sectionTitle("相关推荐"));
            GridGroup grid = new GridGroup(this, 3);
            int gap = Ui.dp(this, 10);
            int cardW = (Ui.screenWidth(this) - Ui.dp(this, 32) - gap * 2) / 3;
            int m = Math.min(recos.size(), 9);
            for (int i = 0; i < m; i++) grid.addView(new DramaCard(this, recos.get(i), cardW));
            content.addView(grid);
        }

        sv.addView(content);
        applyHistoryState();
        body.addView(sv, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private View sectionTitle(String s) {
        TextView t = Ui.text(this, s, 15, Ui.color(this, R.color.text), true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Ui.dp(this, 10);
        t.setLayoutParams(lp);
        return t;
    }

    private View chip(String s, boolean accent) {
        TextView t = Ui.text(this, s, 10,
                accent ? Color.parseColor("#1A1200") : Ui.color(this, R.color.text2), accent);
        t.setBackground(accent ? Ui.round(this, Ui.color(this, R.color.accent), 6)
                : Ui.round(this, Ui.color(this, R.color.surface2), 6));
        t.setPadding(Ui.dp(this, 7), Ui.dp(this, 3), Ui.dp(this, 7), Ui.dp(this, 3));
        return t;
    }

    private void playEpisode(int ep, long pos) {
        Models.Drama d = new Models.Drama();
        d.id = id;
        d.title = detail != null ? detail.title : fallbackTitle;
        d.cover = detail != null ? detail.cover : "";
        d.epTotal = detail != null ? detail.epTotal : 0;
        PlayerActivity.play(this, d, ep, Math.max(d.epTotal, ep), pos);
    }

    private void loadHistory() {
        savedEp = 0;
        savedPos = 0;
        savedDur = 0;
        JSONObject h = Prefs.findHistory(this, id);
        if (h != null) {
            savedEp = Math.max(1, h.optInt("ep", 1));
            savedPos = Math.max(0, h.optLong("pos", 0));
            savedDur = Math.max(0, h.optLong("dur", 0));
        }
    }

    /** Refreshes the "continue watching" button and the highlighted episode chip. */
    private void applyHistoryState() {
        if (playBtn != null) {
            playBtn.setText(savedEp > 0 ? "▶  继续播放 第 " + savedEp + " 集" : "▶  播放第 1 集");
        }
        if (continueTip != null) {
            if (savedEp > 0) {
                String t = "上次看到第 " + savedEp + " 集";
                if (savedDur > 0) t += " · " + fmt(savedPos) + " / " + fmt(savedDur);
                continueTip.setText(t);
                continueTip.setVisibility(View.VISIBLE);
            } else {
                continueTip.setVisibility(View.GONE);
            }
        }
        if (epsGrid != null) {
            for (int i = 0; i < epsGrid.getChildCount(); i++) {
                View child = epsGrid.getChildAt(i);
                if (!(child instanceof TextView)) continue;
                int n = i + 1;
                TextView b = (TextView) child;
                boolean on = n == savedEp;
                b.setBackgroundResource(on ? R.drawable.bg_button : R.drawable.bg_chip);
                b.setTextColor(on ? Color.parseColor("#1A1200") : Ui.color(this, R.color.text2));
            }
        }
    }

    private static String fmt(long ms) {
        if (ms < 0) ms = 0;
        long total = ms / 1000;
        long m = total / 60;
        long s = total % 60;
        return String.format("%02d:%02d", m, s);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (detail != null) {
            loadHistory();
            applyHistoryState();
        }
    }

    private void toggleFav() {
        Models.Drama d = new Models.Drama();
        d.id = id;
        if (detail != null) {
            d.title = detail.title;
            d.cover = detail.cover;
            d.score = detail.score;
            d.epTotal = detail.epTotal;
            d.eps = detail.epTotal > 0 ? "共 " + detail.epTotal + " 集" : "";
            d.year = detail.year;
            if (!detail.tags.isEmpty()) d.tag = detail.tags.get(0);
            d.hot = detail.heat;
            d.desc = detail.intro;
        } else {
            d.title = fallbackTitle;
        }
        favorite = Prefs.toggleFavorite(this, d);
        if (favIcon != null) {
            favIcon.setImageResource(favorite ? R.drawable.ic_star_filled : R.drawable.ic_star);
            favIcon.setColorFilter(favorite ? Ui.color(this, R.color.accent)
                    : Ui.color(this, R.color.text2));
        }
        if (favBtn != null) favBtn.setText(favorite ? "已收藏" : "收藏");
        Ui.toast(this, favorite ? "已加入收藏" : "已取消收藏");
    }
}
