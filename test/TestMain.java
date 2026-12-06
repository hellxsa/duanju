import com.duanju.app.Html;
import com.duanju.app.Models;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.List;

public class TestMain {
    static String read(String p) throws Exception {
        return new String(Files.readAllBytes(Paths.get(p)), "UTF-8");
    }

    public static void main(String[] args) throws Exception {
        String home = read("D:/work/02/home.html");
        List<Models.Section> sections = Html.sections(home);
        System.out.println("sections=" + sections.size());
        for (Models.Section s : sections) {
            System.out.println("  [" + s.title + "] cards=" + s.items.size() + " more=" + s.moreUrl);
            if (!s.items.isEmpty()) {
                Models.Drama d = s.items.get(0);
                System.out.println("    first=" + d.id + " | " + d.title + " | " + d.score
                        + " | " + d.eps + " | " + d.cate + "/" + d.tag + "/" + d.hot
                        + " | cover=" + (d.cover.length() > 50 ? d.cover.substring(0, 50) + "..." : d.cover));
            }
        }

        String list = read("D:/work/02/list.html");
        List<Models.Drama> cards = Html.cards(list);
        System.out.println("list cards=" + cards.size() + " pages=" + Html.firstInt(list, "data-pages=\"(\\d+)\"", -1));
        System.out.println("  next=" + Html.nextPage(list));

        String search = read("D:/work/02/search.html");
        List<Models.Drama> sc = Html.cards(search);
        System.out.println("search cards=" + sc.size() + " count=" + Html.searchCount(search)
                + " next=" + Html.nextPage(search));
        if (!sc.isEmpty()) System.out.println("  first=" + sc.get(0).title + " / " + sc.get(0).eps);

        String detail = read("D:/work/02/drama.txt");
        Models.Detail d = Html.detail(detail);
        System.out.println("detail=" + d.id + " | " + d.title + " | score=" + d.score
                + " | status=" + d.status + " | eps=" + d.epTotal + " | year=" + d.year
                + " | heat=" + d.heat + " | tags=" + d.tags
                + " | recos=" + d.recos.size());
        System.out.println("  intro=" + (d.intro.length() > 40 ? d.intro.substring(0, 40) + "..." : d.intro));
        System.out.println("  cover=" + (d.cover.length() > 60 ? d.cover.substring(0, 60) + "..." : d.cover));
        System.out.println("  keys=" + java.util.Arrays.toString(Html.imageKeys(home)));
    }
}
