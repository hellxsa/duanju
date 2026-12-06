package com.duanju.app;

import android.content.Context;
import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.List;

/** 首页：推荐位 + 各分区海报墙。 */
public class HomeScreen extends Screen {

    private FrameLayout body;
    private boolean loading;
    private boolean loaded;
    private int seq;

    public HomeScreen(MainActivity host) {
        super(host);
        LinearLayout root = Ui.column(host);
        root.addView(toolbar("短剧盒子", true, true), Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(host, 58)));
        body = new FrameLayout(host);
        root.addView(body, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        addView(root, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    @Override
    public void onShow() {
        if (!loaded && !loading) load();
    }

    @Override
    protected void onRefresh() {
        loaded = false;
        loading = false;
        seq++;
        load();
    }

    private void load() {
        if (loading) return;
        loading = true;
        final int mySeq = ++seq;
        body.removeAllViews();
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        body.addView(loadingView(), lp);

        runAsync(() -> {
            try {
                String html = SiteApi.home();
                List<Models.Section> sections = Html.sections(html);
                post(() -> {
                    if (mySeq != seq) return;
                    loading = false;
                    if (sections.isEmpty()) {
                        showError();
                    } else {
                        loaded = true;
                        build(sections);
                    }
                });
            } catch (Exception e) {
                post(() -> {
                    if (mySeq != seq) return;
                    loading = false;
                    showError();
                });
            }
        });
    }

    private void showError() {
        body.removeAllViews();
        body.addView(errorView(null, this::load), new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void build(List<Models.Section> sections) {
        body.removeAllViews();
        ScrollView sv = new ScrollView(host);
        sv.setVerticalScrollBarEnabled(false);
        LinearLayout content = Ui.column(host);
        content.setPadding(Ui.dp(host, 16), Ui.dp(host, 4), Ui.dp(host, 16), Ui.dp(host, 28));

        Models.Section first = sections.get(0);
        if (!first.items.isEmpty()) {
            content.addView(featured(first.items.get(0)));
            content.addView(Ui.spacer(host, 20));
        }

        for (Models.Section s : sections) {
            content.addView(sectionHeader(s.title, s.moreUrl));
            GridGroup grid = new GridGroup(host, 3);
            int max = Math.min(s.items.size(), 9);
            int gap = Ui.dp(host, 10);
            int cardW = (Ui.screenWidth(host) - Ui.dp(host, 32) - gap * 2) / 3;
            for (int i = 0; i < max; i++) {
                grid.addView(new DramaCard(host, s.items.get(i), cardW));
            }
            content.addView(grid);
            content.addView(Ui.spacer(host, 22));
        }

        sv.addView(content);
        body.addView(sv, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private View sectionHeader(String title, String moreUrl) {
        LinearLayout row = Ui.row(host);
        TextView t = Ui.text(host, title, 16, Ui.color(host, R.color.text), true);
        row.addView(t, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        if (moreUrl != null && !moreUrl.isEmpty()) {
            LinearLayout more = Ui.row(host);
            TextView m = Ui.text(host, "更多", 11, Ui.color(host, R.color.sub), false);
            ImageView chevron = Ui.icon(host, R.drawable.ic_chevron_right, 12, Ui.color(host, R.color.sub));
            more.addView(m);
            more.addView(chevron);
            more.setOnClickListener(v -> openMore(moreUrl, title));
            row.addView(more);
        }
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.bottomMargin = Ui.dp(host, 12);
        row.setLayoutParams(lp);
        return row;
    }

    private void openMore(String url, String title) {
        String p = url;
        int q = p.indexOf('?');
        if (q > 0) p = p.substring(0, q);
        while (p.endsWith("/")) p = p.substring(0, p.length() - 1);
        if (p.equals("/ai-duanju")) {
            host.openCategory(0);
        } else if (p.equals("/ai-manju")) {
            host.openCategory(1);
        } else if (p.equals("/ai-mogai")) {
            host.openCategory(2);
        } else if (p.equals("/ai-meinv")) {
            host.openCategory(3);
        } else if (p.equals("/updates")) {
            ListActivity.open(host, url, title);
        } else {
            // Rankings and topic indexes have their own layouts; the WebView handles them.
            WebActivity.open(host, SiteApi.abs(url), title);
        }
    }

    private View featured(final Models.Drama d) {
        LinearLayout card = Ui.row(host);
        card.setBackgroundResource(R.drawable.bg_card);
        card.setPadding(Ui.dp(host, 12), Ui.dp(host, 12), Ui.dp(host, 12), Ui.dp(host, 12));

        ImageView cover = new ImageView(host);
        cover.setScaleType(ImageView.ScaleType.CENTER_CROP);
        cover.setBackgroundResource(R.drawable.bg_poster);
        cover.setClipToOutline(true);
        LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(Ui.dp(host, 96), Ui.dp(host, 136));
        card.addView(cover, clp);
        ImageLoader.get(host).load(d.cover, cover, Ui.dp(host, 96), Ui.dp(host, 136));

        LinearLayout info = Ui.column(host);
        LinearLayout.LayoutParams ilp = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        ilp.leftMargin = Ui.dp(host, 12);
        card.addView(info, ilp);

        LinearLayout top = Ui.row(host);
        TextView badge = Ui.text(host, "编辑推荐", 9, Color.parseColor("#1A1200"), true);
        badge.setBackground(Ui.round(host, Ui.color(host, R.color.accent), 5));
        badge.setPadding(Ui.dp(host, 6), Ui.dp(host, 2), Ui.dp(host, 6), Ui.dp(host, 2));
        top.addView(badge);
        if (!d.score.isEmpty()) {
            TextView score = Ui.text(host, d.score + " 分", 10, Ui.color(host, R.color.accent), true);
            LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            slp.leftMargin = Ui.dp(host, 8);
            top.addView(score, slp);
        }
        info.addView(top);

        TextView title = Ui.text(host, d.title, 17, Ui.color(host, R.color.text), true);
        title.setMaxLines(2);
        title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tlp.topMargin = Ui.dp(host, 6);
        info.addView(title, tlp);

        if (!d.desc.isEmpty()) {
            TextView desc = Ui.text(host, d.desc, 11, Ui.color(host, R.color.sub), false);
            desc.setMaxLines(3);
            desc.setEllipsize(android.text.TextUtils.TruncateAt.END);
            desc.setLineSpacing(Ui.dp(host, 2), 1f);
            LinearLayout.LayoutParams dlp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            dlp.topMargin = Ui.dp(host, 5);
            info.addView(desc, dlp);
        }

        TextView play = Ui.button(host, "▶  立即播放", true);
        play.setTextSize(12);
        play.setPadding(Ui.dp(host, 14), Ui.dp(host, 8), Ui.dp(host, 14), Ui.dp(host, 8));
        LinearLayout.LayoutParams plp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        plp.topMargin = Ui.dp(host, 10);
        info.addView(play, plp);
        play.setOnClickListener(v -> PlayerActivity.play(host, d, 1, d.epTotal > 0 ? d.epTotal : 1, 0));

        card.setOnClickListener(v -> DramaCard.openDetail(host, d));
        return card;
    }
}
