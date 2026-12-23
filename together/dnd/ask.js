// ACE Tabletop: "Are you sure?" and "Type a value" boxes drawn on the page.
// The browser's own confirm(), alert() and prompt() don't open inside a Discord Activity (the frame isn't
// allowed pop-ups), so there every Delete / Take the party there / Long rest silently did nothing. These work
// everywhere. Used by dnd.js, charsheet.js, encounter.js, npcgen.js, treasure.js, gen/core.js and sheet/.
//   await aceAsk.yes("Delete Goblin?", { ok: "Delete", danger: true })   -> true / false
//   aceAsk.tell("That file isn't a campaign file.")                       -> shows it, resolves when closed
//   await aceAsk.text("Paste your link", "")                              -> the text, or null
(() => {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let css = false;
  function style() {
    if (css) return;
    css = true;
    const s = document.createElement("style");
    s.textContent = `
.ace-ask{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:16px;background:rgba(8,7,6,.62)}
.ace-ask form{width:min(440px,100%);background:var(--surface-2,#1d1a16);color:var(--text,#efe6d6);border:1px solid var(--line-strong,#3a332a);
  border-radius:var(--r-lg,14px);box-shadow:0 18px 50px rgba(0,0,0,.5);padding:18px 18px 14px;display:flex;flex-direction:column;gap:12px}
.ace-ask p{margin:0;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}
.ace-ask input{width:100%;font:inherit;padding:8px 10px;border-radius:var(--r-sm,8px);border:1px solid var(--line-strong,#3a332a);
  background:var(--surface-1,#141210);color:inherit}
.ace-ask .ace-ask-btns{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap}
.ace-ask button{font:inherit;cursor:pointer;padding:7px 14px;border-radius:var(--r-pill,999px);border:1px solid var(--line-strong,#3a332a);
  background:var(--surface-3,#2a251f);color:inherit}
.ace-ask button.go{background:var(--purple,#8e6a33);border-color:transparent;color:#fff}
.ace-ask button.go.danger{background:var(--red,#a8323a)}`;
    document.head.append(s);
  }
  function open({ msg, ok = "OK", cancel = "Cancel", danger = false, input = null }) {
    style();
    return new Promise(done => {
      const box = document.createElement("div");
      box.className = "ace-ask";
      box.innerHTML = `<form role="dialog" aria-modal="true" autocomplete="off"><p>${esc(msg)}</p>
        ${input ? `<input name="v" maxlength="${input.max || 400}" value="${esc(input.value || "")}">` : ""}
        <div class="ace-ask-btns">${cancel ? `<button type="button" data-no>${esc(cancel)}</button>` : ""}<button type="submit" class="go${danger ? " danger" : ""}">${esc(ok)}</button></div></form>`;
      const form = box.querySelector("form");
      const back = document.activeElement;
      const finish = v => { box.remove(); try { back && back.focus && back.focus(); } catch { /* gone */ } done(v); };
      form.addEventListener("submit", e => { e.preventDefault(); finish(input ? form.elements.v.value : true); });
      box.addEventListener("click", e => { if (e.target === box || e.target.closest("[data-no]")) finish(input ? null : false); });
      form.addEventListener("keydown", e => {
        e.stopPropagation();                                 // the map's shortcuts never fire under the box
        if (e.key === "Escape") { e.preventDefault(); finish(input ? null : false); }
      });
      document.body.append(box);
      const first = form.querySelector("input") || form.querySelector("button.go");
      first.focus();
      if (first.select) first.select();
    });
  }
  window.aceAsk = {
    yes: (msg, o = {}) => open({ msg, ok: o.ok || "OK", danger: !!o.danger }),
    tell: msg => open({ msg, ok: "OK", cancel: "" }),
    text: (msg, value = "", o = {}) => open({ msg, ok: o.ok || "OK", input: { value, max: o.max } }),
  };
})();
