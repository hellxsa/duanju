package com.duanju.app;

import java.util.ArrayList;
import java.util.List;

/** Plain data holders. */
public final class Models {

    private Models() {}

    public static class Drama {
        public String id = "";
        public String title = "";
        public String cover = "";
        public String score = "";
        public String eps = "";
        public String cate = "";
        public String tag = "";
        public String hot = "";
        public String desc = "";
        public String year = "";
        public int epTotal;

        public String metaLine() {
            StringBuilder sb = new StringBuilder();
            if (!cate.isEmpty()) sb.append(cate);
            if (!tag.isEmpty()) {
                if (sb.length() > 0) sb.append(" · ");
                sb.append(tag);
            }
            if (!hot.isEmpty()) {
                if (sb.length() > 0) sb.append(" · ");
                sb.append(hot);
            }
            if (sb.length() == 0 && !eps.isEmpty()) sb.append(eps);
            return sb.toString();
        }
    }

    public static class Section {
        public String title = "";
        public String moreUrl = "";
        public List<Drama> items = new ArrayList<>();
    }

    public static class Detail {
        public String id = "";
        public String title = "";
        public String cover = "";
        public String status = "";
        public String intro = "";
        public String year = "";
        public String score = "";
        public String heat = "";
        public List<String> tags = new ArrayList<>();
        public int epTotal;
        public List<Drama> recos = new ArrayList<>();
    }

    public static class PlayInfo {
        public String src = "";
        public String title = "";
        public String hevc = "";
    }
}
