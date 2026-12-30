using System;
using System.Collections.Generic;
using System.Linq;

namespace AceBlueprints.Core
{
    /// <summary>
    /// Undo / redo for everything the app changes: the in-game menu (kept as whole copies, it's small) and file jobs
    /// (rename, delete, description/colour edits), which carry their own "put it back" and "do it again" steps.
    /// Each step remembers the menu before and after it, so undoing a rename also puts the menu entry back.
    /// </summary>
    public sealed class History
    {
        public sealed class Step
        {
            public string Label;                       // shown in the "not saved yet" list, e.g. "Moved 3 into Production › Motors"
            public List<BpCategory> Before, After;     // menu copies around the change
            public Action UndoFiles, RedoFiles;        // file side of the change (null = menu only)
            public DateTime At = DateTime.Now;
        }

        readonly List<Step> steps = new List<Step>();
        int pos;              // steps[0..pos) are done; steps[pos..] can be redone
        int savedAt;          // pos when the menu was last saved (or loaded)
        public int Limit = 200;

        public bool CanUndo => pos > 0;
        public bool CanRedo => pos < steps.Count;
        public string UndoLabel => CanUndo ? steps[pos - 1].Label : null;
        public string RedoLabel => CanRedo ? steps[pos].Label : null;

        /// <summary>Forget everything (a new world or save was opened).</summary>
        public void Clear() { steps.Clear(); pos = 0; savedAt = 0; }

        /// <summary>Call after the menu is written into the save: the list of unsaved changes starts again here.</summary>
        public void MarkSaved() => savedAt = pos;

        /// <summary>Record a change that has already been made. Anything that could be redone is dropped.</summary>
        public void Push(string label, List<BpCategory> before, List<BpCategory> after, Action undoFiles = null, Action redoFiles = null)
        {
            if (pos < steps.Count) steps.RemoveRange(pos, steps.Count - pos);
            if (savedAt > pos) savedAt = -1;           // the saved state can't be reached again by undo/redo
            steps.Add(new Step { Label = label, Before = BpCategory.CopyMenu(before), After = BpCategory.CopyMenu(after), UndoFiles = undoFiles, RedoFiles = redoFiles });
            pos++;
            // keep memory in check: drop the oldest
            if (steps.Count > Limit)
            {
                int drop = steps.Count - Limit;
                steps.RemoveRange(0, drop); pos -= drop; savedAt = savedAt >= drop ? savedAt - drop : -1;
            }
        }

        /// <summary>Undo the last step: runs its file undo, returns the menu as it was before it (a fresh copy).</summary>
        public List<BpCategory> Undo()
        {
            if (!CanUndo) return null;
            var s = steps[--pos];
            s.UndoFiles?.Invoke();
            return BpCategory.CopyMenu(s.Before);
        }

        /// <summary>Do an undone step again.</summary>
        public List<BpCategory> Redo()
        {
            if (!CanRedo) return null;
            var s = steps[pos++];
            s.RedoFiles?.Invoke();
            return BpCategory.CopyMenu(s.After);
        }

        /// <summary>
        /// What changed since the menu was last saved, oldest first. Undone steps are not listed. If changes from
        /// before the last save were undone, one line says so.
        /// </summary>
        public List<string> Unsaved()
        {
            var o = new List<string>();
            if (savedAt < 0) o.Add("(changes from before the last save were undone)");
            else if (savedAt > pos) { o.Add($"Undid {savedAt - pos} change(s) that were already saved"); return o; }
            int from = Math.Max(0, savedAt);
            for (int i = from; i < pos; i++) o.Add($"{steps[i].At:HH:mm}  {steps[i].Label}");
            return o;
        }

        public int Count => steps.Count;
        public int Position => pos;
    }
}
