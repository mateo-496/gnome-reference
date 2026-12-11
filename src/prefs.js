import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

// Keys that type nothing, so binding them without a modifier steals no input:
// the function keys and the XF86 media/extra keys.
const XF86_KEY_BASE = 0x1008ff00;
const isDedicatedKey = keyval =>
    (keyval >= Gdk.KEY_F1 && keyval <= Gdk.KEY_F35) || keyval >= XF86_KEY_BASE;

const APPEARANCE_KEYS = [
    'accent-color', 'popup-width', 'popup-max-height',
    'key-font-size', 'text-font-size', 'compact-rows',
];

export default class ReferencePreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(640, 720);

        window.add(this._buildGeneralPage(settings, window));
        window.add(this._buildAppearancePage(settings));
    }

    // ---- helpers --------------------------------------------------------

    _switch(group, settings, key, title, subtitle = '') {
        const row = new Adw.SwitchRow({title, subtitle});
        group.add(row);
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    _spin(group, settings, key, title, subtitle, lower, upper, step = 1) {
        const row = new Adw.SpinRow({
            title,
            subtitle,
            adjustment: new Gtk.Adjustment({
                lower, upper, step_increment: step, page_increment: step * 5,
            }),
        });
        group.add(row);
        settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    _combo(group, settings, key, title, subtitle, options) {
        const model = new Gtk.StringList();
        for (const [, label] of options)
            model.append(label);
        const keys = options.map(([value]) => value);
        const row = new Adw.ComboRow({title, subtitle, model});
        const sync = () => {
            row.selected = Math.max(0, keys.indexOf(settings.get_string(key)));
        };
        sync();
        row.connect('notify::selected', () => settings.set_string(key, keys[row.selected]));
        settings.connect(`changed::${key}`, sync);
        group.add(row);
        return row;
    }

    // ---- pages ----------------------------------------------------------

    _buildGeneralPage(settings, window) {
        const page = new Adw.PreferencesPage({
            title: 'General',
            icon_name: 'preferences-system-symbolic',
        });

        const panel = new Adw.PreferencesGroup({
            title: 'Panel elements',
            description: 'Choose what to show in the top bar.',
        });
        page.add(panel);
        this._switch(panel, settings, 'show-icon', 'Icon');
        this._switch(panel, settings, 'show-label', 'Label');

        const labelRow = new Adw.EntryRow({
            title: 'Label text',
            text: settings.get_string('panel-label'),
            show_apply_button: true,
        });
        labelRow.connect('apply', () => settings.set_string('panel-label', labelRow.get_text()));
        panel.add(labelRow);

        const popup = new Adw.PreferencesGroup({
            title: 'Popup',
            description: 'How the popup behaves.',
        });
        page.add(popup);
        this._switch(popup, settings, 'copy-on-click', 'Copy on click',
            'Clicking a shortcut copies its key or command to the clipboard.');
        this._switch(popup, settings, 'show-counts', 'Item counts',
            'Show how many categories or shortcuts each row holds.');
        this._switch(popup, settings, 'remember-view', 'Remember last view',
            'Reopen on the collection and category you left it on.');

        const behaviour = new Adw.PreferencesGroup({title: 'Behaviour'});
        page.add(behaviour);
        this._combo(behaviour, settings, 'panel-position', 'Panel position',
            'Which section of the top bar the indicator sits in.', [
                ['left', 'Left'], ['center', 'Center'], ['right', 'Right'],
            ]);
        this._spin(behaviour, settings, 'panel-index', 'Position in that section',
            'Raise this to move the indicator further along; 0 puts it first.', 0, 20);
        behaviour.add(this._buildShortcutRow(settings, window));

        this._addAboutGroup(page);
        return page;
    }

    _buildAppearancePage(settings) {
        const page = new Adw.PreferencesPage({
            title: 'Appearance',
            icon_name: 'preferences-desktop-appearance-symbolic',
        });

        const colors = new Adw.PreferencesGroup({
            title: 'Colors',
            description: 'The count pill and the header icon.',
        });
        page.add(colors);
        const accentRow = new Adw.ActionRow({title: 'Accent color'});
        const colorBtn = new Gtk.ColorDialogButton({
            dialog: new Gtk.ColorDialog({with_alpha: false}),
            valign: Gtk.Align.CENTER,
        });
        const syncColor = () => {
            const rgba = new Gdk.RGBA();
            if (rgba.parse(settings.get_string('accent-color')))
                colorBtn.rgba = rgba;
        };
        syncColor();
        colorBtn.connect('notify::rgba', () => {
            const value = colorBtn.rgba.to_string();
            if (value !== settings.get_string('accent-color'))
                settings.set_string('accent-color', value);
        });
        settings.connect('changed::accent-color', syncColor);
        accentRow.add_suffix(colorBtn);
        accentRow.activatable_widget = colorBtn;
        colors.add(accentRow);

        const size = new Adw.PreferencesGroup({
            title: 'Size',
            description: 'Dimensions of the popup.',
        });
        page.add(size);
        this._spin(size, settings, 'popup-width', 'Width', 'Pixels.', 260, 640, 10);
        this._spin(size, settings, 'popup-max-height', 'Maximum height',
            'Pixels. The list scrolls beyond this.', 160, 900, 20);
        this._switch(size, settings, 'compact-rows', 'Compact rows',
            'Tighter row padding to fit more on screen.');

        const text = new Adw.PreferencesGroup({title: 'Text'});
        page.add(text);
        this._spin(text, settings, 'key-font-size', 'Key font size', 'Points.', 6, 16);
        this._spin(text, settings, 'text-font-size', 'Description font size', 'Points.', 6, 16);

        const reset = new Adw.PreferencesGroup();
        page.add(reset);
        const resetRow = new Adw.ActionRow({
            title: 'Reset appearance',
            subtitle: 'Restore the default colors, sizes and fonts.',
        });
        const resetBtn = new Gtk.Button({
            label: 'Reset',
            valign: Gtk.Align.CENTER,
            css_classes: ['destructive-action'],
        });
        resetBtn.connect('clicked', () => {
            for (const key of APPEARANCE_KEYS)
                settings.reset(key);
        });
        resetRow.add_suffix(resetBtn);
        reset.add(resetRow);

        return page;
    }

    _addAboutGroup(page) {
        const group = new Adw.PreferencesGroup();
        page.add(group);
        group.add(new Adw.ActionRow({
            title: 'Reference',
            subtitle: `Version ${this.metadata['version-name'] ?? this.metadata.version}`,
        }));
    }

    // ---- shortcut capture ----------------------------------------------

    _buildShortcutRow(settings, window) {
        const row = new Adw.ActionRow({
            title: 'Shortcut to open the popup',
            subtitle: 'Needs a modifier, unless it is a function or media key. Not set by default.',
            activatable: true,
        });
        const label = new Gtk.ShortcutLabel({disabled_text: 'Not set', valign: Gtk.Align.CENTER});
        const sync = () => label.set_accelerator(settings.get_strv('toggle-menu')[0] ?? '');
        sync();
        settings.connect('changed::toggle-menu', sync);
        row.add_suffix(label);

        const clear = new Gtk.Button({
            icon_name: 'edit-clear-symbolic',
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
            tooltip_text: 'Clear the shortcut',
        });
        clear.connect('clicked', () => settings.set_strv('toggle-menu', []));
        row.add_suffix(clear);

        row.connect('activated', () => this._captureShortcut(settings, window));
        return row;
    }

    _captureShortcut(settings, window) {
        const dialog = new Adw.Window({
            modal: true,
            transient_for: window,
            default_width: 380,
            default_height: 180,
            title: 'Set shortcut',
        });
        const view = new Adw.ToolbarView();
        view.add_top_bar(new Adw.HeaderBar({
            show_end_title_buttons: false,
            show_start_title_buttons: false,
        }));
        const box = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            valign: Gtk.Align.CENTER,
            spacing: 8,
            margin_start: 24, margin_end: 24, margin_top: 12, margin_bottom: 24,
        });
        box.append(new Gtk.Label({label: 'Press the key combination you want to use.', wrap: true}));
        box.append(new Gtk.Label({
            label: 'Esc to cancel, Backspace to clear.',
            wrap: true,
            css_classes: ['dim-label'],
        }));
        view.set_content(box);
        dialog.set_content(view);

        const controller = new Gtk.EventControllerKey({
            propagation_phase: Gtk.PropagationPhase.CAPTURE,
        });
        controller.connect('key-pressed', (_c, keyval, keycode, state) => {
            const mask = state & Gtk.accelerator_get_default_mod_mask();
            if (keyval === Gdk.KEY_Escape && !mask) {
                dialog.close();
                return Gdk.EVENT_STOP;
            }
            if (keyval === Gdk.KEY_BackSpace && !mask) {
                settings.set_strv('toggle-menu', []);
                dialog.close();
                return Gdk.EVENT_STOP;
            }
            // A bare letter would be swallowed system-wide, so require a
            // modifier unless the key types nothing (F-keys, XF86 keys).
            if ((!mask && !isDedicatedKey(keyval)) || !Gtk.accelerator_valid(keyval, mask))
                return Gdk.EVENT_STOP;
            settings.set_strv('toggle-menu', [Gtk.accelerator_name_with_keycode(null, keyval, keycode, mask)]);
            dialog.close();
            return Gdk.EVENT_STOP;
        });
        dialog.add_controller(controller);
        dialog.present();
    }
}
