import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// The screen. Until a command has got through, it shows the time with the pairing code below it
// and a one-line link status. After that it shows just a large time (and why, if a press fails).
// Touch and hold brings the code back for a few seconds. The whole screen is the touch area
// (swipe to scroll, tap to stop), so nothing else is drawn.
class RemoteView extends WatchUi.View {

    const AMBER = 0xFFB020;
    const CODE_SHOW_MS = 10000;
    var link;
    var redrawTimer;
    var codeUntil = 0;

    function initialize(l) {
        View.initialize();
        link = l;
    }

    function onShow() {
        scheduleRedraw();
    }

    function onHide() {
        if (redrawTimer != null) {
            redrawTimer.stop();
        }
    }

    // Show the pairing code again for a few seconds (to pair another phone or iPad).
    function showCode() {
        codeUntil = System.getTimer() + CODE_SHOW_MS;
        scheduleRedraw();
        WatchUi.requestUpdate();
    }

    function showingCode() {
        return !link.paired || System.getTimer() < codeUntil;
    }

    // One timer: redraw at the next minute (for the clock), or when the code should go away.
    function scheduleRedraw() {
        if (redrawTimer == null) {
            redrawTimer = new Timer.Timer();
        } else {
            redrawTimer.stop();
        }
        var ms = (60 - System.getClockTime().sec) * 1000;
        var left = codeUntil - System.getTimer();
        if (left > 0 && left + 50 < ms) {
            ms = left + 50;
        }
        redrawTimer.start(method(:onRedraw), ms, false);
    }

    function onRedraw() as Void {
        WatchUi.requestUpdate();
        scheduleRedraw();
    }

    function onUpdate(dc) {
        var w = dc.getWidth();
        var h = dc.getHeight();
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.clear();
        if (showingCode()) {
            drawPairing(dc, h, w / 2);
        } else {
            drawBigTime(dc, w, h, w / 2);
        }
    }

    // Time, then the code, then the status, stacked in the middle of the screen.
    function drawPairing(dc, h, cx) {
        var timeFont = Graphics.FONT_NUMBER_MEDIUM;
        var codeFont = Graphics.FONT_MEDIUM;
        var statusFont = Graphics.FONT_XTINY;
        var th = dc.getFontHeight(timeFont);
        var ch = dc.getFontHeight(codeFont);
        var sh = dc.getFontHeight(statusFont);
        var y = (h - th - ch - sh) / 2;

        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, y, timeFont, timeText(), Graphics.TEXT_JUSTIFY_CENTER);
        y += th;

        // Pairing code: typed once into the prompter on the phone or iPad.
        dc.setColor(AMBER, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, y, codeFont, link.code, Graphics.TEXT_JUSTIFY_CENTER);
        y += ch;

        // Last command with a coloured dot: yellow sending, green sent, red failed (and why).
        var color = Graphics.COLOR_LT_GRAY;
        var text = link.label;
        if (link.state == :sending) { color = Graphics.COLOR_YELLOW; }
        else if (link.state == :ok) { color = Graphics.COLOR_GREEN; }
        else if (link.state == :fail) { color = Graphics.COLOR_RED; text = link.detail; }
        drawStatus(dc, cx, y + sh / 2, color, text);
    }

    // Just the time, as large as fits; a red reason under it if a press failed.
    function drawBigTime(dc, w, h, cx) {
        var fonts = [Graphics.FONT_NUMBER_THAI_HOT, Graphics.FONT_NUMBER_HOT,
                     Graphics.FONT_NUMBER_MEDIUM, Graphics.FONT_NUMBER_MILD];
        var font = Graphics.FONT_NUMBER_MILD;
        for (var i = 0; i < fonts.size(); i++) {
            if (dc.getTextWidthInPixels("88:88", fonts[i]) <= w * 80 / 100) {
                font = fonts[i];
                break;
            }
        }
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h / 2, font, timeText(), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        if (link.state == :fail) {
            drawStatus(dc, cx, h * 78 / 100, Graphics.COLOR_RED, link.detail);
        }
    }

    function drawStatus(dc, cx, y, color, text) {
        var tw = dc.getTextWidthInPixels(text, Graphics.FONT_XTINY);
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(cx - tw / 2 - 8, y, 4);
        dc.setColor(Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx + 4, y, Graphics.FONT_XTINY, text,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // H:MM in the watch's own 12/24-hour setting.
    function timeText() {
        var t = System.getClockTime();
        var hour = t.hour;
        if (!System.getDeviceSettings().is24Hour) {
            hour = hour % 12;
            if (hour == 0) {
                hour = 12;
            }
        }
        return hour.format("%d") + ":" + t.min.format("%02d");
    }
}
