package com.duanju.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Shell activity: four tabs and the age gate. */
public class MainActivity extends Activity {

    public static final int TAB_HOME = 0;
    public static final int TAB_CATEGORY = 1;
    public static final int TAB_SEARCH = 2;
    public static final int TAB_MINE = 3;

    private FrameLayout container;
    private LinearLayout navBar;
    private final ImageView[] navIcons = new ImageView[4];
    private final TextView[] navLabels = new TextView[4];
    private Screen[] screens;
    private int current = -1;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        SiteApi.init(this);
        getWindow().setStatusBarColor(Ui.color(this, R.color.bg));
        getWindow().setNavigationBarColor(Ui.color(this, R.color.bg));

        LinearLayout root = Ui.column(this);
        root.setBackgroundColor(Ui.color(this, R.color.bg));
        root.setFitsSystemWindows(true);

        container = new FrameLayout(this);
        root.addView(container, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        View divider = new View(this);
        divider.setBackgroundColor(Ui.color(this, R.color.line));
        root.addView(divider, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 1)));

        navBar = Ui.row(this);
        navBar.setBackgroundColor(Ui.color(this, R.color.bg2));
        navBar.setPadding(0, Ui.dp(this, 4), 0, Ui.dp(this, 4));
        root.addView(navBar, Ui.lp(ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(this, 56)));

        int[] icons = {R.drawable.ic_home, R.drawable.ic_grid, R.drawable.ic_search, R.drawable.ic_user};
        String[] labels = {getString(R.string.tab_home), getString(R.string.tab_category),
                getString(R.string.tab_search), getString(R.string.tab_mine)};
        for (int i = 0; i < 4; i++) {
            final int index = i;
            LinearLayout item = Ui.column(this);
            item.setGravity(Gravity.CENTER);
            item.setClickable(true);
            item.setFocusable(true);
            ImageView icon = Ui.icon(this, icons[i], 22, 0);
            TextView label = Ui.text(this, labels[i], 10, Ui.color(this, R.color.sub), false);
            label.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams llp = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            llp.topMargin = Ui.dp(this, 2);
            item.addView(icon);
            item.addView(label, llp);
            item.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    showTab(index);
                }
            });
            navBar.addView(item, new LinearLayout.LayoutParams(0,
                    ViewGroup.LayoutParams.MATCH_PARENT, 1f));
            navIcons[i] = icon;
            navLabels[i] = label;
        }

        setContentView(root);

        screens = new Screen[]{
                new HomeScreen(this),
                new CategoryScreen(this),
                new SearchScreen(this),
                new MineScreen(this)
        };
        for (Screen s : screens) {
            container.addView(s, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }

        if (Prefs.ageConfirmed(this)) {
            showTab(TAB_HOME);
        } else {
            showTab(TAB_HOME);
            showAgeGate();
        }
    }

    private void showAgeGate() {
        LinearLayout box = Ui.column(this);
        box.setPadding(Ui.dp(this, 24), Ui.dp(this, 22), Ui.dp(this, 24), Ui.dp(this, 10));

        TextView title = Ui.text(this, "18+", 30, Ui.color(this, R.color.accent), true);
        title.setTypeface(Typeface.create("sans-serif-black", Typeface.BOLD));
        box.addView(title);

        TextView head = Ui.text(this, getString(R.string.disclaimer_title), 17,
                Ui.color(this, R.color.text), true);
        LinearLayout.LayoutParams hp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hp.topMargin = Ui.dp(this, 6);
        box.addView(head, hp);

        TextView body = Ui.text(this, getString(R.string.disclaimer_body), 13,
                Ui.color(this, R.color.text2), false);
        body.setLineSpacing(Ui.dp(this, 4), 1f);
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bp.topMargin = Ui.dp(this, 12);
        box.addView(body, bp);

        AlertDialog dlg = new AlertDialog.Builder(this, R.style.DialogTheme)
                .setView(box)
                .setCancelable(false)
                .setPositiveButton(getString(R.string.disclaimer_ok), null)
                .setNegativeButton(getString(R.string.disclaimer_exit), null)
                .create();
        dlg.setOnShowListener(d -> {
            dlg.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
                Prefs.setAgeConfirmed(this, true);
                dlg.dismiss();
            });
            dlg.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener(v -> {
                dlg.dismiss();
                finish();
            });
        });
        dlg.show();
        if (dlg.getWindow() != null) {
            dlg.getWindow().setLayout((int) (Ui.screenWidth(this) * 0.88f),
                    ViewGroup.LayoutParams.WRAP_CONTENT);
        }
    }

    public void showTab(int index) {
        if (index < 0 || index >= screens.length) return;
        if (current == index) {
            screens[index].onShow();
            return;
        }
        current = index;
        for (int i = 0; i < screens.length; i++) {
            screens[i].setVisibility(i == index ? View.VISIBLE : View.GONE);
            navIcons[i].setColorFilter(i == index
                    ? Ui.color(this, R.color.accent) : Ui.color(this, R.color.sub));
            navLabels[i].setTextColor(i == index
                    ? Ui.color(this, R.color.accent) : Ui.color(this, R.color.sub));
            navLabels[i].setTypeface(null, i == index ? Typeface.BOLD : Typeface.NORMAL);
        }
        screens[index].onShow();
    }

    public void goSearch() {
        showTab(TAB_SEARCH);
    }

    public void goCategory() {
        showTab(TAB_CATEGORY);
    }

    /** Switches to the category tab and selects one of its channels. */
    public void openCategory(int index) {
        CategoryScreen cs = (CategoryScreen) screens[TAB_CATEGORY];
        cs.selectChannel(index);
        showTab(TAB_CATEGORY);
    }

    public void reloadAll() {
        for (Screen s : screens) s.forceRefresh();
    }

    @Override
    public void onBackPressed() {
        if (current != TAB_HOME) {
            showTab(TAB_HOME);
        } else {
            super.onBackPressed();
        }
    }
}
