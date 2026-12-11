import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

const LONG_KEY = 18; // keys longer than this stack above their description

// "rgb(230,97,0)" -> "rgba(230,97,0,a)". Falls back to the default accent.
function accentRgba(value, alpha) {
    const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(value);
    const [r, g, b] = m ? [m[1], m[2], m[3]] : [230, 97, 0];
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export default class ReferenceExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._collections = [];
        this._collection = null;
        this._category = null;
        this._statusTimer = 0;

        this._indicator = new PanelMenu.Button(0.5, 'Reference');
        const box = new St.BoxLayout({style_class: 'panel-status-menu-box'});
        this._panelIcon = new St.Icon({
            icon_name: 'input-keyboard-symbolic',
            style_class: 'system-status-icon',
        });
        this._panelLabel = new St.Label({y_align: Clutter.ActorAlign.CENTER});
        box.add_child(this._panelIcon);
        box.add_child(this._panelLabel);
        this._indicator.add_child(box);

        this._buildShell();
        this._applyPanel();
        this._applyStyle();
        this._loadCollections();
        this._render();

        this._indicator.menu.connect('open-state-changed', (_menu, open) => {
            if (!open)
                return;
            this._loadCollections();
            if (!this._settings.get_boolean('remember-view')) {
                this._collection = null;
                this._category = null;
            }
            this._render();
        });

        this._settings.connectObject(
            'changed::show-icon', () => this._applyPanel(),
            'changed::show-label', () => this._applyPanel(),
            'changed::panel-label', () => this._applyPanel(),
            'changed::panel-position', () => this._place(),
            'changed::panel-index', () => this._place(),
            'changed::accent-color', () => this._restyle(),
            'changed::popup-width', () => this._restyle(),
            'changed::popup-max-height', () => this._restyle(),
            'changed::key-font-size', () => this._restyle(),
            'changed::text-font-size', () => this._restyle(),
            'changed::compact-rows', () => this._restyle(),
            'changed::show-counts', () => this._render(),
            this);

        this._place();

        // Optional shortcut that opens the popup (unbound by default). POPUP
        // matters: without it the binding can open the menu but not close it.
        Main.wm.addKeybinding(
            'toggle-menu',
            this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this._indicator?.menu.toggle());
    }

    disable() {
        Main.wm.removeKeybinding('toggle-menu');
        if (this._statusTimer) {
            GLib.source_remove(this._statusTimer);
            this._statusTimer = 0;
        }
        this._settings?.disconnectObject(this);
        this._settings = null;
        this._indicator?.destroy();
        this._indicator = null;
        this._collections = [];
    }

    // ---- panel ----------------------------------------------------------

    _place() {
        if (Main.panel.statusArea[this.uuid])
            Main.panel.statusArea[this.uuid] = null;
        Main.panel.addToStatusArea(
            this.uuid, this._indicator,
            this._settings.get_int('panel-index'),
            this._settings.get_string('panel-position'));
    }

    _applyPanel() {
        let icon = this._settings.get_boolean('show-icon');
        const text = this._settings.get_string('panel-label').trim();
        const label = this._settings.get_boolean('show-label') && text.length > 0;
        // Never leave an invisible button behind.
        if (!icon && !label)
            icon = true;
        this._panelIcon.visible = icon;
        this._panelLabel.visible = label;
        this._panelLabel.text = text;
        this._panelLabel.style = icon && label ? 'margin-left: 5px;' : '';
    }

    // ---- style ----------------------------------------------------------

    _applyStyle() {
        const s = this._settings;
        const accent = s.get_string('accent-color');
        this._popupRoot.style = `width: ${s.get_int('popup-width')}px;`;
        this._scroll.style = `max-height: ${s.get_int('popup-max-height')}px;`;
        this._logo.style = `color: ${accentRgba(accent, 1)};`;
        this._pill.style =
            `background-color: ${accentRgba(accent, 0.18)}; border-color: ${accentRgba(accent, 0.4)};`;
        if (s.get_boolean('compact-rows'))
            this._popupRoot.add_style_class_name('ref-compact');
        else
            this._popupRoot.remove_style_class_name('ref-compact');
        this._keyStyle = `font-size: ${s.get_int('key-font-size')}pt;`;
        this._descStyle = `font-size: ${s.get_int('text-font-size')}pt;`;
    }

    _restyle() {
        this._applyStyle();
        this._render();
    }

    // ---- data -----------------------------------------------------------

    _loadCollections() {
        const directory = this.dir.get_child('shortcuts');
        const collections = [];

        try {
            const enumerator = directory.enumerate_children(
                'standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null);
            try {
                let info;
                while ((info = enumerator.next_file(null)) !== null) {
                    const filename = info.get_name();
                    if (!filename.endsWith('.json'))
                        continue;
                    try {
                        const [ok, contents] = directory.get_child(filename).load_contents(null);
                        if (!ok)
                            throw new Error('Could not read file');
                        const json = new TextDecoder('utf-8').decode(contents).trim();
                        if (json.length === 0)
                            continue; // empty placeholder file
                        const data = JSON.parse(json);
                        if (typeof data.name !== 'string' || !data.categories ||
                            typeof data.categories !== 'object' || Array.isArray(data.categories))
                            throw new Error('Invalid collection structure');
                        for (const [category, shortcuts] of Object.entries(data.categories)) {
                            if (!Array.isArray(shortcuts))
                                throw new Error(`Invalid category: ${category}`);
                            for (const sc of shortcuts) {
                                if (!Array.isArray(sc) || sc.length !== 2 ||
                                    typeof sc[0] !== 'string' || typeof sc[1] !== 'string')
                                    throw new Error(`Invalid shortcut in ${category}`);
                            }
                        }
                        collections.push({name: data.name, categories: data.categories});
                    } catch (error) {
                        logError(error, `Could not load ${filename}`);
                    }
                }
            } finally {
                enumerator.close(null);
            }
        } catch (error) {
            logError(error, 'Could not scan shortcuts directory');
        }

        this._collections = collections.sort((a, b) => a.name.localeCompare(b.name));
    }

    // ---- popup shell ----------------------------------------------------

    _buildShell() {
        const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        item.add_style_class_name('ref-shell');
        this._popupRoot = new St.BoxLayout({vertical: true, style_class: 'ref-popup'});
        item.add_child(this._popupRoot);
        this._indicator.menu.addMenuItem(item);

        // header: back button, logo, title + subtitle, pill
        const header = new St.BoxLayout({style_class: 'ref-header'});
        this._backBtn = new St.Button({
            style_class: 'ref-back',
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({icon_name: 'go-previous-symbolic', icon_size: 16}),
        });
        this._backBtn.connectObject('clicked', () => this._back(), this);
        this._logo = new St.Icon({
            icon_name: 'input-keyboard-symbolic',
            style_class: 'ref-logo',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const who = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._title = new St.Label({style_class: 'ref-title'});
        this._subtitle = new St.Label({style_class: 'ref-subtitle'});
        who.add_child(this._title);
        who.add_child(this._subtitle);
        this._pill = new St.Label({style_class: 'ref-pill', y_align: Clutter.ActorAlign.CENTER});
        header.add_child(this._backBtn);
        header.add_child(this._logo);
        header.add_child(who);
        header.add_child(this._pill);
        this._popupRoot.add_child(header);

        // scrollable body
        this._scroll = new St.ScrollView({
            style_class: 'ref-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
        });
        this._list = new St.BoxLayout({vertical: true, style_class: 'ref-list'});
        this._scroll.add_child(this._list);
        this._popupRoot.add_child(this._scroll);

        // footer: status text, settings
        const footer = new St.BoxLayout({style_class: 'ref-footer'});
        this._status = new St.Label({
            style_class: 'ref-status',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const settingsBtn = new St.Button({
            label: '⚙ Settings',
            style_class: 'ref-link',
            can_focus: true,
        });
        settingsBtn.connectObject('clicked', () => {
            this._indicator.menu.close();
            this.openPreferences();
        }, this);
        footer.add_child(this._status);
        footer.add_child(settingsBtn);
        this._popupRoot.add_child(footer);
    }

    _setStatus(text, transient = false) {
        this._status.text = text;
        if (this._statusTimer) {
            GLib.source_remove(this._statusTimer);
            this._statusTimer = 0;
        }
        if (transient) {
            this._statusTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
                this._statusTimer = 0;
                this._status.text = this._hint();
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _hint() {
        if (this._category && this._settings.get_boolean('copy-on-click'))
            return 'Click a row to copy it';
        return '';
    }

    // ---- navigation -----------------------------------------------------

    _back() {
        if (this._category)
            this._category = null;
        else
            this._collection = null;
        this._render();
    }

    _currentCollection() {
        return this._collections.find(c => c.name === this._collection) ?? null;
    }

    _render() {
        if (!this._indicator)
            return;
        let collection = this._currentCollection();
        if (!collection) {
            this._collection = null;
            this._category = null;
        } else if (this._category && !collection.categories[this._category]) {
            this._category = null;
        }
        collection = this._currentCollection();

        this._list.destroy_all_children();
        const counts = this._settings.get_boolean('show-counts');

        if (!collection) {
            this._backBtn.visible = false;
            this._logo.visible = true;
            this._title.text = 'Reference';
            this._subtitle.text = 'Quick-access cheat sheets';
            this._pill.visible = counts;
            this._pill.text = `${this._collections.length}`;
            if (this._collections.length === 0)
                this._list.add_child(new St.Label({
                    text: 'No shortcut collections found',
                    style_class: 'ref-empty',
                }));
            for (const c of this._collections) {
                const n = Object.keys(c.categories).length;
                this._addNavRow(c.name, counts ? `${n}` : '', () => {
                    this._collection = c.name;
                    this._render();
                });
            }
        } else if (!this._category) {
            this._backBtn.visible = true;
            this._logo.visible = false;
            this._title.text = collection.name;
            this._subtitle.text = 'Choose a category';
            const cats = Object.entries(collection.categories);
            this._pill.visible = counts;
            this._pill.text = `${cats.length}`;
            for (const [category, shortcuts] of cats) {
                this._addNavRow(category, counts ? `${shortcuts.length}` : '', () => {
                    this._category = category;
                    this._render();
                });
            }
        } else {
            const shortcuts = collection.categories[this._category];
            this._backBtn.visible = true;
            this._logo.visible = false;
            this._title.text = this._category;
            this._subtitle.text = collection.name;
            this._pill.visible = counts;
            this._pill.text = `${shortcuts.length}`;
            for (const [key, description] of shortcuts)
                this._addShortcutRow(key, description);
        }

        this._scroll.vadjustment.value = 0;
        this._setStatus(this._hint());
    }

    _addNavRow(title, count, onClick) {
        const row = new St.Button({style_class: 'ref-row', can_focus: true, x_expand: true});
        const box = new St.BoxLayout({x_expand: true});
        box.add_child(new St.Label({
            text: title,
            style_class: 'ref-row-title',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        }));
        if (count)
            box.add_child(new St.Label({
                text: count,
                style_class: 'ref-count',
                y_align: Clutter.ActorAlign.CENTER,
            }));
        box.add_child(new St.Label({
            text: '›',
            style_class: 'ref-chevron',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        row.set_child(box);
        row.connectObject('clicked', onClick, this);
        this._list.add_child(row);
    }

    _addShortcutRow(key, description) {
        const stacked = key.length > LONG_KEY;
        const row = new St.Button({style_class: 'ref-shortcut', can_focus: true, x_expand: true});
        const box = new St.BoxLayout({vertical: stacked, x_expand: true});

        const keyLabel = new St.Label({
            text: key,
            style_class: 'ref-key',
            style: this._keyStyle,
            y_align: Clutter.ActorAlign.CENTER,
            x_align: stacked ? Clutter.ActorAlign.START : Clutter.ActorAlign.FILL,
        });
        const desc = new St.Label({
            text: description,
            style_class: 'ref-desc',
            style: `${this._descStyle}${stacked ? ' margin-top: 3px;' : ''}`,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
            x_align: stacked ? Clutter.ActorAlign.START : Clutter.ActorAlign.END,
        });
        desc.clutter_text.line_wrap = true;
        desc.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        if (!stacked)
            desc.clutter_text.set_line_alignment(Pango.Alignment.RIGHT);

        box.add_child(keyLabel);
        box.add_child(desc);
        row.set_child(box);

        row.connectObject('clicked', () => {
            if (!this._settings.get_boolean('copy-on-click'))
                return;
            St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, key);
            this._setStatus(`Copied: ${key}`, true);
        }, this);
        this._list.add_child(row);
    }
}
