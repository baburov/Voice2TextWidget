# Voice2TextWidget

A floating GNOME Shell capsule button for local, offline voice dictation, powered by
[whisper.cpp](https://github.com/ggerganov/whisper.cpp). Click the mic to start/stop
recording; the recognized text is pasted into whatever window is focused. Everything runs
locally on the CPU — no cloud calls.

## How it works

- `bin/voice-dictate` — bash script that records audio (`pw-record`), transcribes it
  (`whisper-cli`), and pastes the result via the clipboard (`wl-copy` + `ydotool`).
- `extension/` — GNOME Shell extension (`voice-dictate@vlad`) that draws a floating capsule
  in the bottom-right corner of the screen and calls the script on click. It shows three
  states: idle, listening (glow + waveform animation), and processing (spinner) — purely
  visual, driven by the script's exit.

## Requirements

- GNOME Shell 45+ (ESM extension format), tested on 50.1 / Wayland.
- `pipewire` (`pw-record`)
- `wl-clipboard` (`wl-copy`)
- `ydotool` + the `ydotoold` user service (used to send the paste keystroke on Wayland)
- `libnotify` (`notify-send`) — optional, only used for status popups
- `whisper.cpp` built from source, plus a ggml model (`large-v3-turbo` recommended for
  accuracy; `medium` is a faster, slightly less accurate fallback)
- `cmake`, `git`, a C/C++ toolchain — only needed if you want `install.sh` to build
  whisper.cpp for you

On Debian/Ubuntu:

```bash
sudo apt install pipewire-audio-client-libraries wl-clipboard ydotool libnotify-bin \
    cmake git build-essential
```

## Install

```bash
git clone git@github.com:baburov/Voice2TextWidget.git
cd Voice2TextWidget
./install.sh
```

The installer:

1. checks that the dependencies above are present (warns, doesn't block, if something's
   missing);
2. copies `bin/voice-dictate` to `~/.local/bin/voice-dictate`;
3. copies `extension/` to `~/.local/share/gnome-shell/extensions/voice-dictate@vlad/`;
4. optionally clones and builds `whisper.cpp` into `~/whisper.cpp` and downloads the
   `large-v3-turbo` model (asks first — it's a ~1.5 GB download);
5. enables the GNOME Shell extension.

## Manual whisper.cpp setup (if you skip that installer step)

```bash
git clone https://github.com/ggerganov/whisper.cpp ~/whisper.cpp
cmake -B ~/whisper.cpp/build -S ~/whisper.cpp
cmake --build ~/whisper.cpp/build -j --config Release
bash ~/whisper.cpp/models/download-ggml-model.sh large-v3-turbo
```

## ydotool setup (needed for pasting on Wayland)

```bash
sudo usermod -aG input $USER   # log out/in afterwards for the group change to apply
systemctl --user enable --now ydotool.service
```

Also requires a udev rule granting access to `/dev/uinput`, e.g.
`/etc/udev/rules.d/60-ydotool.rules`:

```
KERNEL=="uinput", MODE="0660", GROUP="input", OPTIONS+="static_node=uinput"
```

## Usage

1. Click the floating mic capsule (bottom-right corner) to start recording.
2. Click it again to stop — the script transcribes the recording and pastes the text into
   the currently focused window.
3. While transcribing, the capsule shows a spinner; clicks are ignored until it finishes.

## Configuration

Edit `~/.local/bin/voice-dictate`:

- `MODEL` — path to the ggml model file (default: `large-v3-turbo`).
- `LANG_CODE` — recognition language (default: `ru`).
- `PASTE_KEYS` — ydotool keycode sequence used to paste (Ctrl+V by default; some terminals
  need Ctrl+Shift+V — see the comment in the script).

Edit `extension/extension.js` / `extension/stylesheet.css` to adjust the widget's size,
position, or colors, then re-copy the `extension/` folder to
`~/.local/share/gnome-shell/extensions/voice-dictate@vlad/` and reload the extension
(`Alt+F2` → `r` on X11, or log out/in on Wayland).

## Troubleshooting

- **Capsule doesn't appear right after install**: log out and log back in. On some GNOME
  builds, `gnome-extensions enable` and the D-Bus `org.gnome.Shell.Extensions` service can be
  disconnected from the actually-running shell process — especially for the very first
  user-local extension you ever install on a machine — so the live shell needs a session
  restart to notice the new extension directory. `gnome-extensions info voice-dictate@vlad`
  showing `State: ERROR` right after install usually just means "not loaded yet" and clears
  up after re-login.
- **Nothing gets pasted**: check `systemctl --user status ydotool.service` is running, and
  that your user is in the `input` group.
- **Cyrillic / non-Latin text comes out mangled**: this setup pastes via the clipboard
  (`wl-copy` + Ctrl+V) rather than `ydotool type`, specifically to avoid this problem — keep
  that approach if you customize the script.
