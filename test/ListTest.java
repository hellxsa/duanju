import com.duanju.app.Html;
import com.duanju.app.Models;

import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.List;

public class ListTest {
    static String read(String p) throws Exception {
        return new String(Files.readAllBytes(Paths.get(p)), "UTF-8");
    }

    public static void main(String[] args) throws Exception {
        for (String name : new String[]{"updates", "updates2", "rankings", "topics"}) {
            String h = read("D:/work/02/test/" + name + ".html");
            List<Models.Drama> cards = Html.cards(h);
            int pages = Html.firstInt(h, "data-pages=\"(\\d+)\"", -1);
            System.out.println(name + ": cards=" + cards.size() + " pages=" + pages
                    + (cards.isEmpty() ? "" : " first=" + cards.get(0).id + "/" + cards.get(0).title));
        }
    }
}
