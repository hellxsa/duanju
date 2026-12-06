package com.duanju.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.VideoView;

import java.util.HashMap;
import java.util.Map;

/** 全屏播放器：原生 HLS 播放 + 选集 + 进度记忆 + 网页兜底。 */
public class PlayerActivity extends Activity {

    public static void play(Context c, Models.Drama d, int ep, int epTotal, long posMs) {
        Intent i = new Intent(c, PlayerActivity.class);
        i.putExtra("id", d.id);
        i.putExtra("title", d.title);
        i.putExtra("cover", d.cover);
        i.putExtra("score", d.score);
        i.putExtra("cate", d.cate);
        i.putExtra("tag", d.tag);
        i.putExtra("hot", d.hot);
        i.putExtra("desc", d.desc);
        i.putExtra("ep", ep);
        i.putExtra("epTotal", epTotal);
        i.putExtra("pos", posMs);
        c.startActivity(i);
    }

    private static class AspectVideoView extends VideoView {
        private float ratio = 9f / 16f;

        AspectVideoView(Context c) {
            super(c);
        }

        void setAspect(int w, int h) {
            if (w > 0 && h > 0) {
                ratio = (float) w / (float) h;
                requestLayout();
            }
        }

        @Override
        protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
            int w = MeasureSpec.getSize(widthMeasureSpec);
            int h = MeasureSpec.getSize(heightMeasureSpec);
            int vw = w;
            int vh = (int) (w / ratio);
            if (vh > h) {
                vh = h;
                vw = (int) (h * ratio);
            }
            setMeasuredDimension(Math.max(vw, 1), Math.max(vh, 1));
        }
    }

    private AspectVideoView video;
    private MediaPlayer player;
    private LinearLayout topBar;
    private LinearLayout bottomBar;
    private ImageView centerBtn;
    private ImageView playIcon;
    private ProgressBar spinner;
    private SeekBar seek;
    private TextView time;
    private TextView epLabel;
    private TextView titleView;
    private TextView orientBtn;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private int ep = 1;
    private int epTotal = 1;
    private int durationMs;
    private long seekOnPrepare;
    private boolean prepared;
    private boolean controlsVisible = true;
    private boolean wasPlaying;
    private boolean seeking;
    private boolean landscapeVideo;
    private boolean manualOrientation;
    private int retries;
    private int loadSeq;

    private String id;
    private String title;
    private String currentUrl;
    private Models.Drama drama = new Models.Drama();
    private boolean stopped;

    private final Runnable hideRunnable = () -> setControlsVisible(false);
    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (prepared && !seeking) {
                int p = video.getCurrentPosition();
                if (p < 0) p = 0;
                if (durationMs > 0) {
                    if (p > durationMs) p = durationMs;
                    seek.setProgress((int) ((long) p * 1000 / durationMs));
                } else {
                    seek.setProgress(0);
                }
                time.setText(fmt(p) + " / " + fmt(durationMs));
            }
            handler.postDelayed(this, 500);
        }
    };
    private final Runnable saver = new Runnable() {
        @Override
        public void run() {
            saveProgress();
            handler.postDelayed(this, 5000);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        SiteApi.init(this);
        id = getIntent().getStringExtra("id");
        title = getIntent().getStringExtra("title");
        if (id == null || id.isEmpty()) {
            finish();
            return;
        }
        ep = Math.max(1, getIntent().getIntExtra("ep", 1));
        epTotal = Math.max(ep, getIntent().getIntExtra("epTotal", ep));
        seekOnPrepare = getIntent().getLongExtra("pos", 0);
        drama.id = id;
        drama.title = title;
        drama.cover = getIntent().getStringExtra("cover");
        drama.score = getIntent().getStringExtra("score");
        drama.cate = getIntent().getStringExtra("cate");
        drama.tag = getIntent().getStringExtra("tag");
        drama.hot = getIntent().getStringExtra("hot");
        drama.desc = getIntent().getStringExtra("desc");
        drama.epTotal = epTotal;
        if (drama.cover == null) drama.cover = "";
        if (drama.title == null) drama.title = "";

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        buildUi();
        immersive();
        startPlay();
    }

    private void buildUi() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        video = new AspectVideoView(this);
        FrameLayout.LayoutParams vlp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        vlp.gravity = Gravity.CENTER;
        root.addView(video, vlp);

        spinner = new ProgressBar(this);
        FrameLayout.LayoutParams slp = new FrameLayout.LayoutParams(Ui.dp(this, 40), Ui.dp(this, 40));
        slp.gravity = Gravity.CENTER;
        root.addView(spinner, slp);

        centerBtn = new ImageView(this);
        centerBtn.setBackgroundResource(R.drawable.bg_circle_dark);
        centerBtn.setPadding(Ui.dp(this, 18), Ui.dp(this, 18), Ui.dp(this, 18), Ui.dp(this, 18));
        centerBtn.setImageResource(R.drawable.ic_play);
        FrameLayout.LayoutParams clp = new FrameLayout.LayoutParams(Ui.dp(this, 70), Ui.dp(this, 70));
        clp.gravity = Gravity.CENTER;
        root.addView(centerBtn, clp);
        centerBtn.setOnClickListener(v -> togglePlay());

        topBar = Ui.row(this);
        topBar.setBackgroundResource(R.drawable.bg_top_scrim);
        topBar.setPadding(Ui.dp(this, 6), Ui.dp(this, 10), Ui.dp(this, 12), Ui.dp(this, 26));
        ImageView back = Ui.icon(this, R.drawable.ic_back, 22, Color.WHITE);
        FrameLayout backWrap = new FrameLayout(this);
        FrameLayout.LayoutParams blp = new FrameLayout.LayoutParams(Ui.dp(this, 22), Ui.dp(this, 22));
        blp.gravity = Gravity.CENTER;
        backWrap.addView(back, blp);
        backWrap.setLayoutParams(new LinearLayout.LayoutParams(Ui.dp(this, 40), Ui.dp(this, 40)));
        backWrap.setOnClickListener(v -> finish());
        topBar.addView(backWrap);

        LinearLayout titles = Ui.column(this);
        titleView = Ui.text(this, title == null ? "" : title, 14, Color.WHITE, true);
        titleView.setMaxLines(1);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        epLabel = Ui.text(this, "第 " + ep + " 集", 10, Color.parseColor("#C7CEDB"), false);
        titles.addView(titleView);
        titles.addView(epLabel);
        LinearLayout.LayoutParams tlp = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        tlp.leftMargin = Ui.dp(this, 8);
        topBar.addView(titles, tlp);

        TextView pick = Ui.text(this, "选集", 12, Color.WHITE, true);
        pick.setBackground(Ui.round(this, Color.parseColor("#33FFFFFF"), 16));
        pick.setPadding(Ui.dp(this, 12), Ui.dp(this, 6), Ui.dp(this, 12), Ui.dp(this, 6));
        pick.setOnClickListener(v -> showEpisodes());
        topBar.addView(pick);

        orientBtn = Ui.text(this, "横屏", 12, Color.WHITE, true);
        orientBtn.setBackground(Ui.round(this, Color.parseColor("#33FFFFFF"), 16));
        orientBtn.setPadding(Ui.dp(this, 10), Ui.dp(this, 6), Ui.dp(this, 10), Ui.dp(this, 6));
        orientBtn.setOnClickListener(v -> toggleOrientation());
        orientBtn.setOnLongClickListener(v -> {
            manualOrientation = false;
            applyAutoOrientation();
            Ui.toast(this, "已恢复自动横竖屏");
            return true;
        });
        LinearLayout.LayoutParams olp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        olp.leftMargin = Ui.dp(this, 8);
        topBar.addView(orientBtn, olp);

        FrameLayout.LayoutParams tbar = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tbar.gravity = Gravity.TOP;
        root.addView(topBar, tbar);

        bottomBar = Ui.column(this);
        bottomBar.setBackgroundResource(R.drawable.bg_bottom_scrim);
        bottomBar.setPadding(Ui.dp(this, 14), Ui.dp(this, 26), Ui.dp(this, 14), Ui.dp(this, 12));

        seek = new SeekBar(this);
        seek.setMax(1000);
        seek.setProgressTintList(ColorStateList.valueOf(Ui.color(this, R.color.accent)));
        seek.setThumbTintList(ColorStateList.valueOf(Ui.color(this, R.color.accent)));
        bottomBar.addView(seek);

        LinearLayout bar = Ui.row(this);
        time = Ui.text(this, "00:00 / 00:00", 10, Color.parseColor("#C7CEDB"), false);
        bar.addView(time, new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

        playIcon = Ui.icon(this, R.drawable.ic_pause, 20, Color.WHITE);
        FrameLayout playWrap = new FrameLayout(this);
        FrameLayout.LayoutParams plp = new FrameLayout.LayoutParams(Ui.dp(this, 20), Ui.dp(this, 20));
        plp.gravity = Gravity.CENTER;
        playWrap.addView(playIcon, plp);
        playWrap.setLayoutParams(new LinearLayout.LayoutParams(Ui.dp(this, 38), Ui.dp(this, 38)));
        playWrap.setOnClickListener(v -> togglePlay());
        bar.addView(playWrap);

        TextView web = Ui.text(this, "网页播放", 11, Color.parseColor("#C7CEDB"), false);
        web.setPadding(Ui.dp(this, 8), Ui.dp(this, 6), Ui.dp(this, 8), Ui.dp(this, 6));
        web.setOnClickListener(v -> openWebPlayer());
        bar.addView(web);

        ImageView next = Ui.icon(this, R.drawable.ic_next, 20, Color.WHITE);
        FrameLayout nextWrap = new FrameLayout(this);
        FrameLayout.LayoutParams nlp = new FrameLayout.LayoutParams(Ui.dp(this, 20), Ui.dp(this, 20));
        nlp.gravity = Gravity.CENTER;
        nextWrap.addView(next, nlp);
        nextWrap.setLayoutParams(new LinearLayout.LayoutParams(Ui.dp(this, 38), Ui.dp(this, 38)));
        nextWrap.setOnClickListener(v -> nextEpisode());
        bar.addView(nextWrap);
        bottomBar.addView(bar);

        FrameLayout.LayoutParams bbar = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        bbar.gravity = Gravity.BOTTOM;
        root.addView(bottomBar, bbar);

        setContentView(root);

        video.setOnPreparedListener(this::onPrepared);
        video.setOnCompletionListener(mp -> onCompleted());
        video.setOnErrorListener((mp, what, extra) -> {
            onPlaybackError();
            return true;
        });
        video.setOnInfoListener((mp, what, extra) -> {
            if (what == MediaPlayer.MEDIA_INFO_BUFFERING_START) {
                spinner.setVisibility(View.VISIBLE);
            } else if (what == MediaPlayer.MEDIA_INFO_BUFFERING_END
                    || what == MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START) {
                spinner.setVisibility(View.GONE);
            }
            return false;
        });

        seek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                if (fromUser && durationMs > 0) {
                    int ms = (int) ((long) durationMs * progress / 1000);
                    time.setText(fmt(ms) + " / " + fmt(durationMs));
                }
            }

            @Override
            public void onStartTrackingTouch(SeekBar seekBar) {
                seeking = true;
                handler.removeCallbacks(hideRunnable);
            }

            @Override
            public void onStopTrackingTouch(SeekBar seekBar) {
                seeking = false;
                if (durationMs > 0) {
                    int ms = (int) ((long) durationMs * seekBar.getProgress() / 1000);
                    video.seekTo(ms);
                    time.setText(fmt(ms) + " / " + fmt(durationMs));
                }
                scheduleHide();
            }
        });

        root.setOnClickListener(v -> toggleControls());
        video.setOnClickListener(v -> toggleControls());
        centerBtn.setOnClickListener(v -> togglePlay());

        handler.post(tick);
        handler.post(saver);
        scheduleHide();
    }

    private void startPlay() {
        final int mySeq = ++loadSeq;
        prepared = false;
        player = null;
        spinner.setVisibility(View.VISIBLE);
        epLabel.setText("第 " + ep + " 集");
        time.setText("00:00 / 00:00");
        seek.setProgress(0);
        runAsync(() -> {
            Models.PlayInfo info = null;
            for (int attempt = 0; attempt < 3 && info == null; attempt++) {
                try {
                    info = SiteApi.playback(id, ep);
                } catch (Exception e) {
                    if (attempt < 2) {
                        try {
                            Thread.sleep(600);
                        } catch (InterruptedException ignored) {}
                    }
                }
            }
            final Models.PlayInfo result = info;
            runOnUiThread(() -> {
                if (mySeq != loadSeq || isFinishing()) return;
                if (result == null) {
                    spinner.setVisibility(View.GONE);
                    showErrorDialog();
                } else {
                    playUrl(result.src);
                }
            });
        });
    }

    private void playUrl(String url) {
        currentUrl = url;
        try {
            Map<String, String> headers = new HashMap<>();
            headers.put("Referer", SiteApi.baseUrl() + "/");
            headers.put("User-Agent", Http.UA);
            video.stopPlayback();
            video.setVideoURI(Uri.parse(url), headers);
            video.requestFocus();
        } catch (Exception e) {
            spinner.setVisibility(View.GONE);
            showErrorDialog();
        }
    }

    private void onPrepared(MediaPlayer mp) {
        prepared = true;
        player = mp;
        durationMs = Math.max(mp.getDuration(), 0);
        int vw = mp.getVideoWidth();
        int vh = mp.getVideoHeight();
        if (vw > 0 && vh > 0) {
            applyVideoSize(vw, vh);
        } else {
            // Some HLS players only report the video size a little later.
            final MediaPlayer p = mp;
            handler.postDelayed(() -> {
                if (!prepared || player != p) return;
                try {
                    int w = p.getVideoWidth();
                    int h = p.getVideoHeight();
                    if (w > 0 && h > 0) applyVideoSize(w, h);
                } catch (Exception ignored) {}
            }, 900);
        }
        if (durationMs <= 0 && currentUrl != null) {
            // Some devices report duration 0 for HLS. Fall back to summing
            // #EXTINF entries from the media playlist.
            final String u = currentUrl;
            final MediaPlayer p = mp;
            runAsync(() -> {
                int d = hlsDuration(u);
                if (d <= 0) return;
                runOnUiThread(() -> {
                    if (!prepared || player != p || durationMs > 0) return;
                    durationMs = d;
                    int target = 0;
                    if (seekOnPrepare > 0) {
                        target = (int) Math.min(seekOnPrepare, Math.max(0, d - 1000));
                        if (d - target < 5000) target = 0;
                        seekOnPrepare = 0;
                        if (target > 0) video.seekTo(target);
                    }
                    int pos = target;
                    if (pos <= 0) {
                        try {
                            pos = Math.max(0, Math.min(video.getCurrentPosition(), d));
                        } catch (Exception ignored) {}
                    }
                    seek.setProgress((int) ((long) pos * 1000 / d));
                    time.setText(fmt(pos) + " / " + fmt(d));
                });
            });
        }
        boolean willSeek = false;
        if (seekOnPrepare > 0 && durationMs > 0) {
            int target = (int) Math.min(seekOnPrepare, Math.max(0, durationMs - 1000));
            // If the saved position is basically the end, start over instead of
            // immediately firing the completion callback.
            if (durationMs - target < 5000) target = 0;
            if (target > 0) {
                video.seekTo(target);
                willSeek = true;
                time.setText(fmt(target) + " / " + fmt(durationMs));
                seek.setProgress((int) ((long) target * 1000 / durationMs));
            }
            seekOnPrepare = 0;
        }
        video.start();
        spinner.setVisibility(View.GONE);
        playIcon.setImageResource(R.drawable.ic_pause);
        centerBtn.setImageResource(R.drawable.ic_pause);
        retries = 0;
        scheduleHide();
        // Do not overwrite the resume point with position 0 while seekTo is
        // still pending; the periodic saver and onPause will persist progress.
        if (!willSeek) {
            time.setText(fmt(0) + " / " + fmt(durationMs));
            seek.setProgress(0);
            saveProgress();
        }
    }

    private void onCompleted() {
        saveProgress();
        if (ep < epTotal) {
            ep++;
            seekOnPrepare = 0;
            startPlay();
        } else {
            setControlsVisible(true);
            Ui.toast(this, "已经是最后一集了");
        }
    }

    private void onPlaybackError() {
        spinner.setVisibility(View.GONE);
        if (retries < 4) {
            retries++;
            try {
                seekOnPrepare = Math.max(0, video.getCurrentPosition());
            } catch (Exception ignored) {
                seekOnPrepare = 0;
            }
            if (retries == 1) Ui.toast(this, "播放中断，正在重连…");
            handler.postDelayed(this::startPlay, 900);
        } else {
            showErrorDialog();
        }
    }

    private void applyVideoSize(int w, int h) {
        if (video == null || w <= 0 || h <= 0) return;
        landscapeVideo = w > h;
        video.setAspect(w, h);
        if (!manualOrientation) applyAutoOrientation();
    }

    /** Landscape videos automatically switch to landscape; portrait videos stay portrait. */
    private void applyAutoOrientation() {
        if (orientBtn == null) return;
        if (landscapeVideo) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            orientBtn.setText("竖屏");
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
            orientBtn.setText("横屏");
        }
    }

    private void toggleOrientation() {
        manualOrientation = true;
        boolean landscape = getResources().getConfiguration().orientation
                == Configuration.ORIENTATION_LANDSCAPE;
        if (landscape) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
            if (orientBtn != null) orientBtn.setText("横屏");
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            if (orientBtn != null) orientBtn.setText("竖屏");
        }
    }

    private void showErrorDialog() {
        new AlertDialog.Builder(this, R.style.DialogTheme)
                .setTitle("播放失败")
                .setMessage("可能是网络波动，或当前设备不支持该视频格式。\n可以重试，或改用网页播放器。")
                .setPositiveButton("重试", (d, w) -> {
                    retries = 0;
                    startPlay();
                })
                .setNeutralButton("网页播放", (d, w) -> openWebPlayer())
                .setNegativeButton("关闭", null)
                .show();
    }

    private void togglePlay() {
        if (!prepared) return;
        if (video.isPlaying()) {
            video.pause();
            wasPlaying = false;
            playIcon.setImageResource(R.drawable.ic_play);
            centerBtn.setImageResource(R.drawable.ic_play);
            setControlsVisible(true);
            handler.removeCallbacks(hideRunnable);
            saveProgress();
        } else {
            video.start();
            wasPlaying = true;
            playIcon.setImageResource(R.drawable.ic_pause);
            centerBtn.setImageResource(R.drawable.ic_pause);
            scheduleHide();
        }
    }

    private void nextEpisode() {
        if (ep < epTotal) {
            ep++;
            seekOnPrepare = 0;
            startPlay();
        } else {
            Ui.toast(this, "已经是最后一集了");
        }
    }

    private void openWebPlayer() {
        saveProgress();
        WebActivity.open(this, SiteApi.abs("/video/" + id + "/" + (ep > 1 ? ep + "/" : "")),
                title + " · 网页播放");
    }

    private void showEpisodes() {
        LinearLayout box = Ui.column(this);
        box.setPadding(Ui.dp(this, 16), Ui.dp(this, 16), Ui.dp(this, 16), Ui.dp(this, 10));
        box.addView(Ui.text(this, "选集 · 共 " + epTotal + " 集", 16,
                Ui.color(this, R.color.text), true));
        box.addView(Ui.spacer(this, 12));

        ScrollView sv = new ScrollView(this);
        GridGroup grid = new GridGroup(this, 5, 8, 8);
        for (int i = 1; i <= epTotal; i++) {
            final int n = i;
            TextView b = Ui.text(this, String.valueOf(i), 13,
                    n == ep ? Color.parseColor("#1A1200") : Ui.color(this, R.color.text2), true);
            b.setGravity(Gravity.CENTER);
            b.setBackgroundResource(n == ep ? R.drawable.bg_button : R.drawable.bg_chip);
            b.setPadding(0, Ui.dp(this, 9), 0, Ui.dp(this, 9));
            b.setOnClickListener(v -> {
                ep = n;
                seekOnPrepare = 0;
                startPlay();
                if (b.getParent() != null) {
                    // dismiss is handled below by tag on dialog
                }
            });
            grid.addView(b);
        }
        sv.addView(grid);
        int maxH = (int) (Ui.screenHeight(this) * 0.55f);
        box.addView(sv, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, maxH));

        LinearLayout foot = Ui.row(this);
        TextView web = Ui.text(this, "改用网页播放器", 12, Ui.color(this, R.color.accent), true);
        web.setPadding(Ui.dp(this, 4), Ui.dp(this, 12), Ui.dp(this, 4), Ui.dp(this, 6));
        foot.addView(web);
        box.addView(foot);

        AlertDialog dlg = new AlertDialog.Builder(this, R.style.DialogTheme)
                .setView(box)
                .setNegativeButton("关闭", null)
                .create();
        web.setOnClickListener(v -> {
            dlg.dismiss();
            openWebPlayer();
        });
        for (int i = 0; i < grid.getChildCount(); i++) {
            View child = grid.getChildAt(i);
            child.setOnClickListener(v -> {
                ep = grid.indexOfChild(v) + 1;
                seekOnPrepare = 0;
                dlg.dismiss();
                startPlay();
            });
        }
        dlg.show();
        if (dlg.getWindow() != null) {
            dlg.getWindow().setLayout((int) (Ui.screenWidth(this) * 0.9f),
                    ViewGroup.LayoutParams.WRAP_CONTENT);
        }
    }

    private void setControlsVisible(boolean visible) {
        controlsVisible = visible;
        float target = visible ? 1f : 0f;
        topBar.animate().alpha(target).setDuration(180).start();
        bottomBar.animate().alpha(target).setDuration(180).start();
        centerBtn.animate().alpha(target).setDuration(180).start();
        if (!visible) {
            handler.postDelayed(() -> {
                if (!controlsVisible) {
                    topBar.setVisibility(View.GONE);
                    bottomBar.setVisibility(View.GONE);
                    centerBtn.setVisibility(View.GONE);
                }
            }, 200);
        } else {
            topBar.setVisibility(View.VISIBLE);
            bottomBar.setVisibility(View.VISIBLE);
            centerBtn.setVisibility(View.VISIBLE);
        }
    }

    private void toggleControls() {
        if (controlsVisible) {
            setControlsVisible(false);
        } else {
            setControlsVisible(true);
            if (prepared && video.isPlaying()) scheduleHide();
        }
    }

    private void scheduleHide() {
        handler.removeCallbacks(hideRunnable);
        if (prepared && video.isPlaying()) {
            handler.postDelayed(hideRunnable, 3500);
        }
    }

    private void saveProgress() {
        try {
            if (!prepared || durationMs <= 0) return;
            int pos = video.getCurrentPosition();
            drama.epTotal = epTotal;
            Prefs.addHistory(this, drama, ep, epTotal, pos, durationMs);
        } catch (Exception ignored) {}
    }

    /** Sums #EXTINF durations from an HLS media playlist as a duration fallback. */
    private static int hlsDuration(String url) {
        try {
            String text = Http.get(url);
            if (text.contains("#EXT-X-STREAM-INF")) {
                String[] lines = text.split("\\r?\\n");
                String variant = null;
                for (int i = 0; i < lines.length && variant == null; i++) {
                    if (lines[i].startsWith("#EXT-X-STREAM-INF")) {
                        for (int j = i + 1; j < lines.length; j++) {
                            String line = lines[j].trim();
                            if (line.isEmpty() || line.startsWith("#")) continue;
                            variant = line;
                            break;
                        }
                    }
                }
                if (variant != null) text = Http.get(absUrl(url, variant));
            }
            double sum = 0;
            for (String line : text.split("\\r?\\n")) {
                line = line.trim();
                if (!line.startsWith("#EXTINF:")) continue;
                String value = line.substring(8);
                int comma = value.indexOf(',');
                if (comma >= 0) value = value.substring(0, comma);
                try {
                    sum += Double.parseDouble(value.trim());
                } catch (Exception ignored) {}
            }
            return sum > 0 ? (int) Math.round(sum * 1000) : 0;
        } catch (Exception e) {
            return 0;
        }
    }

    private static String absUrl(String base, String ref) {
        try {
            return new java.net.URL(new java.net.URL(base), ref).toString();
        } catch (Exception e) {
            return ref;
        }
    }

    private static String fmt(int ms) {
        if (ms < 0) ms = 0;
        int total = ms / 1000;
        int m = total / 60;
        int s = total % 60;
        return String.format("%02d:%02d", m, s);
    }

    private void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) immersive();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (orientBtn != null) {
            orientBtn.setText(newConfig.orientation == Configuration.ORIENTATION_LANDSCAPE
                    ? "竖屏" : "横屏");
        }
        immersive();
        if (video != null) video.requestLayout();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (video != null) {
            wasPlaying = video.isPlaying();
            if (wasPlaying) video.pause();
        }
        saveProgress();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (video != null && prepared && wasPlaying) {
            video.start();
            wasPlaying = false;
        }
    }

    @Override
    protected void onDestroy() {
        stopped = true;
        handler.removeCallbacksAndMessages(null);
        player = null;
        if (video != null) {
            try {
                video.stopPlayback();
            } catch (Exception ignored) {}
        }
        super.onDestroy();
    }

    private static void runAsync(Runnable r) {
        new Thread(r, "duanju-play").start();
    }
}
