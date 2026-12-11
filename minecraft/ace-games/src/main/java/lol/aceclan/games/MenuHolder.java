package lol.aceclan.games;

import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.InventoryHolder;

import java.util.UUID;

/** Marks a chest as one of ours, and whose it is. */
final class MenuHolder implements InventoryHolder {
    final UUID owner;
    Inventory inventory;

    MenuHolder(UUID owner) { this.owner = owner; }

    @Override
    public Inventory getInventory() { return inventory; }
}
