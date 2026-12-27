using System;
using System.Drawing;
using System.Windows.Forms;

namespace AceBlueprints.App
{
    /// <summary>Small helpers for asking things.</summary>
    static class Ask
    {
        public static string Text(IWin32Window owner, string title, string prompt, string value = "")
        {
            using var f = new Form
            {
                Text = title, FormBorderStyle = FormBorderStyle.FixedDialog, StartPosition = FormStartPosition.CenterParent,
                MinimizeBox = false, MaximizeBox = false, ShowInTaskbar = false, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink,
                Padding = new Padding(12), BackColor = Theme.Bg, Font = Theme.Body
            };
            var table = new TableLayoutPanel { ColumnCount = 1, AutoSize = true, Dock = DockStyle.Fill };
            var lbl = Theme.Lbl(prompt);
            lbl.MaximumSize = new Size(420, 0);
            var box = new TextBox { Text = value, Width = 380, Margin = new Padding(3, 6, 3, 10) };
            var row = new FlowLayoutPanel { FlowDirection = FlowDirection.RightToLeft, AutoSize = true, Dock = DockStyle.Fill };
            var ok = Theme.Btn("OK", null, true); ok.DialogResult = DialogResult.OK;
            var cancel = Theme.Btn("Cancel", null); cancel.DialogResult = DialogResult.Cancel;
            row.Controls.Add(ok); row.Controls.Add(cancel);
            table.Controls.Add(lbl); table.Controls.Add(box); table.Controls.Add(row);
            f.Controls.Add(table);
            f.AcceptButton = ok; f.CancelButton = cancel;
            Theme.Apply(f);
            box.SelectAll();
            return f.ShowDialog(owner) == DialogResult.OK ? box.Text.Trim() : null;
        }

        public static bool YesNo(IWin32Window owner, string text, string title = "ACE Blueprint Organiser") =>
            MessageBox.Show(owner, text, title, MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes;

        public static void Info(IWin32Window owner, string text, string title = "ACE Blueprint Organiser") =>
            MessageBox.Show(owner, text, title, MessageBoxButtons.OK, MessageBoxIcon.Information);

        public static void Error(IWin32Window owner, string text, string title = "ACE Blueprint Organiser") =>
            MessageBox.Show(owner, text, title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }

    /// <summary>A plain dark dialog with a fill area and a button row.</summary>
    class DarkDialog : Form
    {
        protected readonly Panel Body = new Panel { Dock = DockStyle.Fill, Padding = new Padding(10) };
        protected readonly FlowLayoutPanel Buttons = new FlowLayoutPanel { Dock = DockStyle.Bottom, AutoSize = true, FlowDirection = FlowDirection.RightToLeft, Padding = new Padding(6) };
        protected readonly Label Header = new Label { Dock = DockStyle.Top, AutoSize = false, Height = 44, Padding = new Padding(10, 10, 10, 0), Font = Theme.Bold };
        public DarkDialog(string title, string header, Size size)
        {
            Text = title; Size = size; StartPosition = FormStartPosition.CenterParent; ShowInTaskbar = false;
            MinimizeBox = false; BackColor = Theme.Bg; ForeColor = Theme.Text; Font = Theme.Body;
            Header.Text = header; Header.ForeColor = Theme.Text;
            AutoScaleDimensions = new SizeF(96F, 96F);
            AutoScaleMode = AutoScaleMode.Dpi;
            Controls.Add(Body); Controls.Add(Buttons); Controls.Add(Header);
            Icon = MainForm.AppIcon;
        }
        protected override void OnLoad(EventArgs e) { Theme.Apply(this); base.OnLoad(e); }
    }
}
