package lol.aceclan.games;

import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import net.kyori.adventure.text.format.TextColor;
import net.kyori.adventure.text.format.TextDecoration;
import org.bukkit.Material;
import org.bukkit.inventory.ItemFlag;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.ItemMeta;

import java.util.ArrayList;
import java.util.List;

/** Screen.Slot -> a real item. */
final class Items {
    private Items() {}

    static ItemStack of(Screen.Slot s) {
        if (s == null) return null;
        Material m = Material.matchMaterial(s.material);
        if (m == null || !m.isItem() || m.isAir()) m = Material.PAPER;
        ItemStack item = new ItemStack(m, 1);
        ItemMeta meta = item.getItemMeta();
        if (meta != null) {
            meta.displayName(text(s.name, s.nameColor));
            if (!s.lore.isEmpty()) {
                List<Component> lore = new ArrayList<>();
                for (String[] l : s.lore) lore.add(text(l[1], l[0]));
                meta.lore(lore);
            }
            if (s.glow) meta.setEnchantmentGlintOverride(true);
            meta.addItemFlags(ItemFlag.HIDE_ATTRIBUTES);
            item.setItemMeta(meta);
        }
        int max = Math.max(1, m.getMaxStackSize());
        item.setAmount(Math.max(1, Math.min(s.count, max)));
        return item;
    }

    static Component text(String s, String colour) {
        return Component.text(s == null ? "" : s, colour(colour)).decoration(TextDecoration.ITALIC, false);
    }

    static TextColor colour(String name) {
        NamedTextColor c = NamedTextColor.NAMES.value(name == null ? "white" : name);
        return c == null ? NamedTextColor.WHITE : c;
    }
}
