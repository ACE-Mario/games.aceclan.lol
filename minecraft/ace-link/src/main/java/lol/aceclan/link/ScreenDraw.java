package lol.aceclan.link;

import java.awt.Color;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.util.List;

/**
 * Draws a live screen's picture (w x h maps of 128 px): a title and some lines. The text grows with the screen, so a
 * 22 x 12 cinema board is as readable from across the room as a 2 x 1 cabinet screen is up close; on big screens the
 * words sit in the middle. Pure Java (AWT only, no Bukkit).
 */
final class ScreenDraw {
    private ScreenDraw() { }

    static BufferedImage draw(int w, int h, String title, List<String> lines) {
        int W = w * 128, H = h * 128;
        BufferedImage img = new BufferedImage(W, H, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        // smooth text on big screens (maps blend it fine); crisp pixels on small ones, where antialiasing just blurs
        boolean big = Math.min(w, h) >= 3;
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, big ? RenderingHints.VALUE_TEXT_ANTIALIAS_ON : RenderingHints.VALUE_TEXT_ANTIALIAS_OFF);
        g.setColor(new Color(0x16121e));
        g.fillRect(0, 0, W, H);
        int bar = Math.max(6, H / 64);
        g.setColor(new Color(0xc89b3c));
        g.fillRect(0, 0, W, bar);

        int pad = Math.max(8, Math.min(W, H) / 24);
        int n = lines.size();
        // title a fifth of the height on small screens (up to 40 px), an eighth on big ones (no cap); lines 60% of
        // that; shrink both until everything fits the height
        int title0 = Math.max(14, Math.max(Math.min(40, H / 5), H / 8));
        int ts = title0, ls = 0, gap = 0, total = 0;
        for (; ts >= 12; ts = ts * 9 / 10) {
            ls = Math.max(11, ts * 3 / 5);
            gap = Math.max(4, ls / 3);
            total = ts + n * (ls + gap);
            if (bar + pad + total + pad <= H) break;
        }
        Font tf = new Font(Font.SANS_SERIF, Font.BOLD, ts), lf = new Font(Font.SANS_SERIF, Font.BOLD, ls);
        int width = W - 2 * pad;
        // on big screens the block of text sits in the middle, otherwise top-left
        int y = big ? Math.max(bar + pad, (H - total) / 2) : bar + pad / 2;
        y += ts;
        g.setFont(tf);
        g.setColor(new Color(0xffd43b));
        String t = fit(g, title, width);
        g.drawString(t, big ? (W - g.getFontMetrics().stringWidth(t)) / 2 : pad, y);
        g.setFont(lf);
        g.setColor(new Color(0xf4f1ea));
        for (String line : lines) {
            y += ls + gap;
            if (y > H - 4) break;
            String s = fit(g, line, width);
            g.drawString(s, big ? (W - g.getFontMetrics().stringWidth(s)) / 2 : pad, y);
        }
        g.dispose();
        return img;
    }

    static String fit(Graphics2D g, String s, int width) {
        FontMetrics m = g.getFontMetrics();
        if (m.stringWidth(s) <= width) return s;
        while (s.length() > 1 && m.stringWidth(s + "…") > width) s = s.substring(0, s.length() - 1);
        return s + "…";
    }
}
