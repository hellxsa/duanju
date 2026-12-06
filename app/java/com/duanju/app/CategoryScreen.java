package com.duanju.app;

import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.List;

/** 分类页：四个频道 + 分页海报墙。 */
public class CategoryScreen extends Screen {

    private static final String[][] CATS = {
            {"AI 短剧", "/ai-duanju/"},
            {"AI 漫剧", "/ai-manju/"},
            {"AI 魔改", "/ai-mogai/"},
            {"AI 美女", "/ai-meinv/"}
    };

    private final LinearLayout[] chips = new LinearLayout[CATS.length];
    private FrameLayout body;
    private int selected;
    private int page = 1;
    private int totalPages = 1;
    private boolean loaded;
    private boolean loading;
    private int seq;

    public CategoryScreen(MainActivity host) {
        super(host);
        LinearLayout root = Ui.column(host);
        root.addView(toolbar("分类", true, true), Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(host, 58)));

        HorizontalScrollView hs = new HorizontalScrollView(host);
        hs.setHorizontalScrollBarEnabled(false);
        LinearLayout chipRow = Ui.row(host);
        chipRow.setPadding(Ui.dp(host, 16), 0, Ui.dp(host, 16), Ui.dp(host, 10));
        for (int i = 0; i < CATS.length; i++) {
            final int index = i;
            LinearLayout chip = Ui.row(host);
            TextView label = Ui.text(host, CATS[i][0], 12, Ui.color(host, R.color.text2), true);
            chip.addView(label);
            chip.setPadding(Ui.dp(host, 14), Ui.dp(host, 7), Ui.dp(host, 14), Ui.dp(host, 7));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            if (i > 0) lp.leftMargin = Ui.dp(host, 8);
            chip.setLayoutParams(lp);
            chip.setOnClickListener(v -> select(index));
            chipRow.addView(chip);
            chips[i] = chip;
        }
        hs.addView(chipRow);
        root.addView(hs, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        body = new FrameLayout(host);
        root.addView(body, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        addView(root, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        paintChips();
    }

    private void paintChips() {
        for (int i = 0; i < chips.length; i++) {
            boolean on = i == selected;
            chips[i].setBackgroundResource(on ? R.drawable.bg_button : R.drawable.bg_chip);
            TextView t = (TextView) chips[i].getChildAt(0);
            t.setTextColor(on ? Color.parseColor("#1A1200") : Ui.color(host, R.color.text2));
        }
    }

    private void select(int index) {
        if (index == selected && loaded) return;
        selected = index;
        page = 1;
        loaded = false;
        loading = false;
        seq++; // ignore any response still in flight for the previous channel
        paintChips();
        load();
    }

    /** Called by the shell when a home section asks for one of the four channels. */
    public void selectChannel(int index) {
        if (index < 0 || index >= CATS.length) return;
        select(index);
    }

    @Override
    public void onShow() {
        if (!loaded && !loading) load();
    }

    @Override
    protected void onRefresh() {
        page = 1;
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
        body.addView(loadingView(), new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        final String path = CATS[selected][1];
        final int wantedPage = page;
        runAsync(() -> {
            try {
                String html = SiteApi.category(path, wantedPage);
                List<Models.Drama> cards = Html.cards(html);
                int pages = Html.firstInt(html, "data-pages=\"(\\d+)\"", 1);
                post(() -> {
                    if (mySeq != seq) return;
                    loading = false;
                    loaded = true;
                    totalPages = Math.max(pages, 1);
                    build(cards);
                });
            } catch (Exception e) {
                post(() -> {
                    if (mySeq != seq) return;
                    loading = false;
                    body.removeAllViews();
                    body.addView(errorView(null, this::load), new FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                });
            }
        });
    }

    private void build(List<Models.Drama> cards) {
        body.removeAllViews();
        ScrollView sv = new ScrollView(host);
        sv.setVerticalScrollBarEnabled(false);
        LinearLayout content = Ui.column(host);
        content.setPadding(Ui.dp(host, 16), Ui.dp(host, 4), Ui.dp(host, 16), Ui.dp(host, 24));

        TextView count = Ui.text(host, CATS[selected][0] + " · 第 " + page + " / " + totalPages + " 页",
                11, Ui.color(host, R.color.sub), false);
        content.addView(count);
        content.addView(Ui.spacer(host, 12));

        if (cards.isEmpty()) {
            content.addView(emptyView());
        } else {
            GridGroup grid = new GridGroup(host, 3);
            int gap = Ui.dp(host, 10);
            int cardW = (Ui.screenWidth(host) - Ui.dp(host, 32) - gap * 2) / 3;
            for (Models.Drama d : cards) grid.addView(new DramaCard(host, d, cardW));
            content.addView(grid);
            content.addView(Ui.spacer(host, 22));
            content.addView(pager());
        }

        sv.addView(content);
        body.addView(sv, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private View emptyView() {
        LinearLayout box = Ui.column(host);
        box.setGravity(Gravity.CENTER);
        box.setPadding(0, Ui.dp(host, 60), 0, Ui.dp(host, 60));
        TextView t = Ui.text(host, host.getString(R.string.empty), 13, Ui.color(host, R.color.sub), false);
        box.addView(t);
        return box;
    }

    private View pager() {
        LinearLayout row = Ui.row(host);
        row.setGravity(Gravity.CENTER);

        TextView prev = Ui.button(host, "上一页", false);
        TextView next = Ui.button(host, "下一页", false);
        TextView status = Ui.text(host, page + " / " + totalPages, 12, Ui.color(host, R.color.text2), true);

        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        slp.leftMargin = Ui.dp(host, 16);
        slp.rightMargin = Ui.dp(host, 16);

        prev.setAlpha(page > 1 ? 1f : 0.35f);
        next.setAlpha(page < totalPages ? 1f : 0.35f);
        prev.setOnClickListener(v -> {
            if (loading) return;
            if (page > 1) {
                page--;
                loaded = false;
                load();
            }
        });
        next.setOnClickListener(v -> {
            if (loading) return;
            if (page < totalPages) {
                page++;
                loaded = false;
                load();
            }
        });
        row.addView(prev);
        row.addView(status, slp);
        row.addView(next);
        return row;
    }
}
