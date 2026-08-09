import St from 'gi://St';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Cairo from 'gi://cairo';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const CAPSULE_WIDTH = 132;
const CAPSULE_HEIGHT = 64;
const MARGIN = 24;
const MIC_SIZE = 48;
const SPINNER_SIZE = 48;
const STATUS_SIZE = 22;
const BAR_COUNT = 5;
const BAR_MAX_HEIGHT = 20;

export default class VoiceDictateExtension extends Extension {
    enable() {
        this._script = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'voice-dictate']);
        this._state = 'idle';
        this._animGen = 0;

        this._buildWidget();
        this._updatePosition();

        this._monitorsChangedId = Main.layoutManager.connect(
            'monitors-changed', () => this._updatePosition());

        Main.layoutManager.addChrome(this._capsule, {trackFullscreen: true});
    }

    disable() {
        this._animGen++;

        if (this._monitorsChangedId) {
            Main.layoutManager.disconnect(this._monitorsChangedId);
            this._monitorsChangedId = null;
        }

        if (this._capsule) {
            Main.layoutManager.removeChrome(this._capsule);
            this._capsule.destroy();
            this._capsule = null;
        }

        this._micButton = null;
        this._micIcon = null;
        this._spinnerArea = null;
        this._checkmark = null;
        this._waveform = null;
        this._bars = null;
        this._script = null;
    }

    _buildWidget() {
        this._capsule = new St.Widget({
            style_class: 'vd-capsule',
            layout_manager: new Clutter.BoxLayout({
                orientation: Clutter.Orientation.HORIZONTAL,
                spacing: 10,
            }),
            width: CAPSULE_WIDTH,
            height: CAPSULE_HEIGHT,
            reactive: true,
        });

        // Left zone: circular mic button, with a Cairo spinner stacked behind it.
        const micStack = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            width: MIC_SIZE,
            height: MIC_SIZE,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._spinnerArea = new St.DrawingArea({
            style_class: 'vd-spinner',
            width: SPINNER_SIZE,
            height: SPINNER_SIZE,
            visible: false,
        });
        this._spinnerArea.set_pivot_point(0.5, 0.5);
        this._spinnerArea.connect('repaint', area => this._drawSpinner(area));

        this._micButton = new St.Button({
            style_class: 'vd-mic vd-idle',
            width: MIC_SIZE,
            height: MIC_SIZE,
        });
        this._micButton.set_pivot_point(0.5, 0.5);
        this._micIcon = new St.Icon({
            style_class: 'vd-mic-icon',
            icon_name: 'audio-input-microphone-symbolic',
            icon_size: 22,
        });
        this._micButton.set_child(this._micIcon);
        this._micButton.connect('clicked', () => this._onMicClicked());

        micStack.add_child(this._spinnerArea);
        micStack.add_child(this._micButton);

        // Right zone: checkmark status indicator, replaced by a waveform while listening.
        const statusStack = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            width: STATUS_SIZE + 4,
            height: CAPSULE_HEIGHT,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._checkmark = new St.Bin({
            style_class: 'vd-status',
            width: STATUS_SIZE,
            height: STATUS_SIZE,
            y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({
                style_class: 'vd-status-icon',
                icon_name: 'object-select-symbolic',
                icon_size: 12,
            }),
        });

        this._waveform = new St.BoxLayout({
            style_class: 'vd-waveform',
            visible: false,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._bars = [];
        for (let i = 0; i < BAR_COUNT; i++) {
            const bar = new St.Widget({
                style_class: 'vd-bar',
                width: 3,
                height: BAR_MAX_HEIGHT,
                y_align: Clutter.ActorAlign.END,
            });
            bar.set_pivot_point(0.5, 1.0);
            bar.scale_y = 0.3;
            this._waveform.add_child(bar);
            this._bars.push(bar);
        }

        statusStack.add_child(this._checkmark);
        statusStack.add_child(this._waveform);

        this._capsule.add_child(micStack);
        this._capsule.add_child(statusStack);
    }

    _updatePosition() {
        if (!this._capsule)
            return;
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        this._capsule.set_position(
            monitor.x + monitor.width - CAPSULE_WIDTH - MARGIN,
            monitor.y + monitor.height - CAPSULE_HEIGHT - MARGIN);
    }

    _drawSpinner(area) {
        const cr = area.get_context();
        const [width, height] = area.get_surface_size();
        cr.setOperator(Cairo.Operator.CLEAR);
        cr.paint();
        cr.setOperator(Cairo.Operator.OVER);

        const cx = width / 2;
        const cy = height / 2;
        const r = Math.min(width, height) / 2 - 4;

        cr.setLineWidth(3.5);
        cr.setSourceRGBA(0.55, 0.36, 0.96, 0.95);
        cr.arc(cx, cy, r, 0, Math.PI * 1.5);
        cr.stroke();

        cr.$dispose();
    }

    _onMicClicked() {
        if (this._state === 'idle') {
            this._runScript(() => this._setState('listening'));
        } else if (this._state === 'listening') {
            this._setState('processing');
            this._runScript(() => this._setState('idle'));
        }
        // 'processing' — игнорируем клики, пока идёт распознавание.
    }

    _runScript(onDone) {
        try {
            const proc = Gio.Subprocess.new([this._script], Gio.SubprocessFlags.NONE);
            proc.wait_async(null, (proc_, res) => {
                try {
                    proc_.wait_finish(res);
                } catch (e) {
                    logError(e, 'voice-dictate script failed');
                }
                onDone();
            });
        } catch (e) {
            logError(e, 'voice-dictate spawn failed');
            this._setState('idle');
        }
    }

    _setState(state) {
        if (this._state === state)
            return;
        this._state = state;
        this._animGen++;
        const gen = this._animGen;

        this._micButton.remove_style_class_name('vd-idle');
        this._micButton.remove_style_class_name('vd-listening');
        this._micButton.remove_style_class_name('vd-processing');
        this._micButton.add_style_class_name('vd-' + state);

        this._micButton.visible = state !== 'processing';
        this._spinnerArea.visible = state === 'processing';
        this._checkmark.visible = state !== 'listening';
        this._waveform.visible = state === 'listening';

        this._micButton.set_scale(1.0, 1.0);
        this._micButton.opacity = 255;

        if (state === 'listening') {
            this._pulseGlow(gen);
            this._bars.forEach((bar, i) => this._pulseBar(bar, gen, i));
        } else if (state === 'processing') {
            this._spinAnim(gen);
        }
    }

    _pulseGlow(gen) {
        if (gen !== this._animGen || !this._micButton)
            return;
        this._micButton.ease({
            scale_x: 1.1,
            scale_y: 1.1,
            opacity: 255,
            duration: 650,
            mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
            onComplete: () => {
                if (gen !== this._animGen || !this._micButton)
                    return;
                this._micButton.ease({
                    scale_x: 1.0,
                    scale_y: 1.0,
                    opacity: 210,
                    duration: 650,
                    mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
                    onComplete: () => this._pulseGlow(gen),
                });
            },
        });
    }

    _pulseBar(bar, gen, index) {
        if (gen !== this._animGen || !bar)
            return;
        const target = 0.25 + Math.random() * 0.75;
        const duration = 350 + Math.random() * 300 + index * 40;
        bar.ease({
            scale_y: target,
            duration,
            mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
            onComplete: () => this._pulseBar(bar, gen, index),
        });
    }

    _spinAnim(gen) {
        if (gen !== this._animGen || !this._spinnerArea)
            return;
        this._spinnerArea.rotation_angle_z = 0;
        this._spinnerArea.ease({
            rotation_angle_z: 360,
            duration: 900,
            mode: Clutter.AnimationMode.LINEAR,
            onComplete: () => this._spinAnim(gen),
        });
    }
}
