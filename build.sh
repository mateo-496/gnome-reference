#!/usr/bin/env bash
# Usage: ./build.sh          build dist/<uuid>.shell-extension.zip (what you upload)
#        ./build.sh install  build, then install for the current user
set -euo pipefail
cd "$(dirname "$0")"
gnome-extensions pack src --extra-source=shortcuts --force --out-dir dist
if [ "${1:-}" = "install" ]; then
    gnome-extensions install --force dist/*.shell-extension.zip
    echo "Installed. Log out and in (Wayland), then: gnome-extensions enable reference@mateo-496.github.io"
fi
