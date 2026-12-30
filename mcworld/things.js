// The "things" in a chunk worth showing besides its blocks: what's written on signs, what's inside chests (and every
// other container), and the book left on a lectern. They live in the chunk's block entities, which every Minecraft
// version has stored a little differently:
//
//   1.18+         root.block_entities                         before 1.18   root.Level.TileEntities
//   sign text     front_text/back_text.messages (1.20+)       before 1.20   Text1..Text4
//   text itself   JSON strings ('"hi"', '{"text":"hi"}') up to 1.21.4, then NBT text components (plain strings or
//                 compounds with text/extra) from 1.21.5, and plain or JSON strings before 1.13
//   item counts   count (1.20.5+) or Count                      item names  components["minecraft:custom_name"] or
//                                                                           tag.display.Name
//
// readThings(chunkRoot) -> [{ kind: "sign" | "box" | "book", x, y, z, id, ... }], small plain objects the worker can
// post to the page as they are.

/** Any Minecraft text value -> plain text ("" when there's nothing to show). */
export function plainText(v) {
  if (v == null) return "";
  if (typeof v === "string") {
    const t = v.trim();
    if (t.startsWith("{") || t.startsWith("[") || t.startsWith('"')) {
      try { return plainText(JSON.parse(t)); } catch { /* not JSON after all: it's the text itself */ }
    }
    return v;
  }
  if (Array.isArray(v)) return v.map(plainText).join("");
  if (typeof v === "object") {
    let out = "";
    if (v.text != null) out += plainText(v.text);
    else if (v[""] != null) out += plainText(v[""]);          // 26.x shorthand for a plain string in a mixed list
    else if (v.translate) out += String(v.translate).split(".").pop().replace(/_/g, " ");
    if (Array.isArray(v.extra)) out += v.extra.map(plainText).join("");
    return out;
  }
  return String(v);
}

/** "minecraft:oak_log" -> "Oak Log" */
export function prettyId(id) {
  return String(id || "").replace(/^[a-z0-9_.-]+:/, "").split("_").map(w => w ? w[0].toUpperCase() + w.slice(1) : w).join(" ");
}

const SIGN = /(^|:)(.*_)?(sign|hanging_sign)$/;
/** Sign lines on one side: 4 strings (any of them may be empty). */
function sideLines(side) {
  if (!side || !Array.isArray(side.messages)) return null;
  return side.messages.map(plainText);
}

/** One item stack -> { id, n, name } */
function stack(it) {
  if (!it || typeof it !== "object") return null;
  const id = String(it.id || it.Name || "");
  if (!id) return null;
  const comps = it.components || {};
  const tag = it.tag || {};
  const name = plainText(comps["minecraft:custom_name"] || (tag.display && tag.display.Name) || "");
  const out = { id, n: Number(it.count ?? it.Count ?? 1) || 1, name };
  // a shulker box or bundle inside a chest: count what's in it too
  const inner = comps["minecraft:container"] || (tag.BlockEntityTag && tag.BlockEntityTag.Items) || comps["minecraft:bundle_contents"];
  if (Array.isArray(inner) && inner.length) out.inside = inner.map(e => stack(e && e.item ? e.item : e)).filter(Boolean);
  return out;
}

/** A written book's pages as plain text. */
function bookPages(book) {
  if (!book) return null;
  const comps = book.components || {};
  const tag = book.tag || {};
  const content = comps["minecraft:written_book_content"] || comps["minecraft:writable_book_content"];
  let pages = content ? content.pages : tag.pages;
  if (!Array.isArray(pages)) return null;
  pages = pages.map(p => plainText(p && typeof p === "object" && "raw" in p ? p.raw : p));
  const title = plainText(content ? content.title && (content.title.raw ?? content.title) : tag.title);
  const author = plainText(content ? content.author : tag.author);
  return { title, author, pages };
}

export function readThings(root) {
  const level = root.Level || root;
  const list = root.block_entities || level.block_entities || level.TileEntities;
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const be of list) {
    if (!be || typeof be !== "object") continue;
    const id = String(be.id || "");
    const x = be.x | 0, y = be.y | 0, z = be.z | 0;
    if (SIGN.test(id) || id === "Sign") {
      const front = sideLines(be.front_text) || ["Text1", "Text2", "Text3", "Text4"].map(k => plainText(be[k]));
      const back = sideLines(be.back_text) || [];
      const clean = lines => lines.map(l => l.trim());
      const f = clean(front), b = clean(back);
      if (![...f, ...b].some(Boolean)) continue;        // blank signs are just decoration
      out.push({ kind: "sign", id, x, y, z, front: f, back: b.some(Boolean) ? b : null, glow: !!(be.front_text && be.front_text.has_glowing_text) });
    } else if (Array.isArray(be.Items)) {
      const items = be.Items.map(stack).filter(Boolean);
      out.push({ kind: "box", id, x, y, z, name: plainText(be.CustomName), items, loot: !!be.LootTable });
    } else if (be.Book) {
      const book = bookPages(be.Book);
      if (book) out.push({ kind: "book", id, x, y, z, ...book });
    }
  }
  return out;
}
