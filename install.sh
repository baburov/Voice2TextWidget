#!/usr/bin/env bash
# Voice2TextWidget installer.
# Installs the voice-dictate script, the GNOME Shell extension, and optionally
# builds whisper.cpp + downloads the large-v3-turbo model.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN_DIR="$HOME/.local/bin"
EXT_UUID="voice-dictate@vlad"
EXT_DIR="$HOME/.local/share/gnome-shell/extensions/$EXT_UUID"
WHISPER_DIR="$HOME/whisper.cpp"
MODEL_NAME="large-v3-turbo"
MODEL_FILE="$WHISPER_DIR/models/ggml-${MODEL_NAME}.bin"

log() { printf '==> %s\n' "$1"; }

log "Checking dependencies..."
missing=()
check_cmd() { command -v "$1" >/dev/null 2>&1 || missing+=("$2"); }
check_cmd pw-record         "pipewire-audio-client-libraries (pw-record)"
check_cmd wl-copy           "wl-clipboard"
check_cmd ydotool           "ydotool"
check_cmd notify-send       "libnotify-bin"
check_cmd cmake             "cmake"
check_cmd git               "git"
check_cmd gnome-extensions  "gnome-shell (gnome-extensions CLI)"

if [ "${#missing[@]}" -gt 0 ]; then
    echo "Missing dependencies:"
    printf '  - %s\n' "${missing[@]}"
    echo "On Debian/Ubuntu:"
    echo "  sudo apt install pipewire-audio-client-libraries wl-clipboard ydotool libnotify-bin cmake git build-essential"
    echo "Continuing — re-run this script after installing what's missing."
fi

log "Installing voice-dictate script to $BIN_DIR"
mkdir -p "$BIN_DIR"
cp "$REPO_DIR/bin/voice-dictate" "$BIN_DIR/voice-dictate"
chmod +x "$BIN_DIR/voice-dictate"

case ":$PATH:" in
    *":$BIN_DIR:"*) ;;
    *) echo "NOTE: $BIN_DIR is not on your PATH. Add this to your shell rc file:"
       echo "  export PATH=\"\$HOME/.local/bin:\$PATH\"" ;;
esac

log "Installing GNOME Shell extension to $EXT_DIR"
mkdir -p "$EXT_DIR"
cp "$REPO_DIR/extension/metadata.json" "$EXT_DIR/"
cp "$REPO_DIR/extension/extension.js" "$EXT_DIR/"
cp "$REPO_DIR/extension/stylesheet.css" "$EXT_DIR/"

if command -v ydotool >/dev/null 2>&1; then
    if ! systemctl --user is-active ydotool.service >/dev/null 2>&1; then
        echo "NOTE: ydotool.service is not running. Typical one-time setup:"
        echo "  sudo usermod -aG input \$USER   # log out/in afterwards"
        echo "  systemctl --user enable --now ydotool.service"
        echo "See README.md for the required udev rule."
    fi
fi

if [ ! -x "$WHISPER_DIR/build/bin/whisper-cli" ]; then
    read -r -p "whisper.cpp not found at $WHISPER_DIR. Clone and build it now? [y/N] " ans
    if [[ "$ans" =~ ^[Yy]$ ]]; then
        if [ ! -d "$WHISPER_DIR" ]; then
            git clone https://github.com/ggerganov/whisper.cpp "$WHISPER_DIR"
        fi
        cmake -B "$WHISPER_DIR/build" -S "$WHISPER_DIR"
        cmake --build "$WHISPER_DIR/build" -j --config Release
    else
        echo "Skipping whisper.cpp build — see README.md for manual steps."
    fi
fi

if [ -d "$WHISPER_DIR" ] && [ ! -f "$MODEL_FILE" ]; then
    read -r -p "Model '$MODEL_NAME' not found (~1.5 GB download). Fetch it now? [y/N] " ans
    if [[ "$ans" =~ ^[Yy]$ ]]; then
        bash "$WHISPER_DIR/models/download-ggml-model.sh" "$MODEL_NAME"
    else
        echo "Skipping model download — see README.md for manual steps."
    fi
fi

log "Enabling GNOME Shell extension"
gnome-extensions enable "$EXT_UUID" 2>/dev/null || true

current="$(gsettings get org.gnome.shell enabled-extensions 2>/dev/null || echo '[]')"
if [[ "$current" != *"$EXT_UUID"* ]]; then
    if [[ "$current" == "@as []" || "$current" == "[]" ]]; then
        new="['$EXT_UUID']"
    else
        new="${current%]}, '$EXT_UUID']"
    fi
    gsettings set org.gnome.shell enabled-extensions "$new"
fi

echo
log "Done."
echo "If the capsule doesn't show up right away, log out and log back in"
echo "(see README.md > Troubleshooting)."
