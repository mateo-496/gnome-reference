# Reference

A GNOME Shell top-bar popup with quick cheat sheets for **tmux**, **vim**,
**git** and **Linux (Fedora)**. Click a shortcut to copy it.

GNOME Shell 46 – 50.

## Install

From source:

```sh
./build.sh install
gnome-extensions enable reference@mateo-496.github.io
```

On Wayland, log out and back in the first time.

## Settings

- **General:** icon and label, popup behaviour (copy on click, item counts,
  remember last view), panel position, optional open-popup shortcut.
- **Appearance:** accent color, popup width and height, font sizes, compact rows.

## Add your own cheat sheets

Drop a `.json` file in the extension's `shortcuts/` folder
(`~/.local/share/gnome-shell/extensions/reference@mateo-496.github.io/shortcuts/`).
It is read every time the popup opens.

```json
{
  "name": "docker",
  "categories": {
    "Containers": [
      ["docker ps -a", "List all containers"],
      ["docker logs -f NAME", "Follow logs"]
    ]
  }
}
```

Each shortcut is `[key or command, description]`. Empty files are ignored.

## License and credits

GPL-2.0-or-later. The look (popup layout, pill, separators, footer) and the
shortcut-capture dialog are adapted from
[ClaudeCodeUsage](https://github.com/dvdstelt/ClaudeCodeUsage) by dvdstelt
(GPL-2.0-or-later).
