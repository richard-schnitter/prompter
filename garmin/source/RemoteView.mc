import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// Shared by the view (what is drawn) and the delegate (where taps land).
module Layout {
    const BUTTON_PCT = 27; // height of the Faster (top) and Slower (bottom) buttons, % of the screen
}

// The screen: a Faster button across the top, the time in the middle with the
// pairing code just below it, a one-line link status, and a Slower button across the bottom.
class RemoteView extends WatchUi.View {

    const AMBER = 0xFFB020;
    var link;
    var touch;
    var clockTimer;

    function initialize(l) {
        View.initialize();
        link = l;
        touch = System.getDeviceSettings().isTouchScreen;
    }

    // Redraw on every minute boundary so the clock stays right.
    function onShow() {
        scheduleMinute();
    }

    function onHide() {
        if (clockTimer != null) {
            clockTimer.stop();
        }
    }

    function scheduleMinute() {
        if (clockTimer == null) {
            clockTimer = new Timer.Timer();
        } else {
            clockTimer.stop();
        }
        clockTimer.start(method(:onMinute), (60 - System.getClockTime().sec) * 1000, false);
    }

    function onMinute() {
        WatchUi.requestUpdate();
        scheduleMinute();
    }

    function onUpdate(dc) {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var cx = w / 2;
        var capH = h * Layout.BUTTON_PCT / 100;

        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.clear();

        // Speed is touch-only; every product in manifest.xml has a touchscreen.
        if (touch) {
            drawButton(dc, cx, 0, w, capH, true, "FASTER");
            drawButton(dc, cx, h - capH, w, capH, false, "SLOWER");
        }

        // Time, then the code, then the status, stacked in the space between the buttons.
        var timeFont = Graphics.FONT_NUMBER_MEDIUM;
        var codeFont = Graphics.FONT_SMALL;
        var statusFont = Graphics.FONT_XTINY;
        var th = dc.getFontHeight(timeFont);
        var ch = dc.getFontHeight(codeFont);
        var sh = dc.getFontHeight(statusFont);
        var room = h - 2 * capH;
        if (th + ch + sh > room) {
            timeFont = Graphics.FONT_NUMBER_MILD;
            th = dc.getFontHeight(timeFont);
        }
        var y = capH + (room - th - ch - sh) / 2;

        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, y, timeFont, timeText(), Graphics.TEXT_JUSTIFY_CENTER);
        y += th;

        // Pairing code: typed once into the prompter on the iPad.
        dc.setColor(AMBER, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, y, codeFont, link.code, Graphics.TEXT_JUSTIFY_CENTER);
        y += ch;

        // Last command with a coloured dot: yellow sending, green sent, red failed (and why).
        var color = Graphics.COLOR_LT_GRAY;
        var text = link.label;
        if (link.state == :sending) { color = Graphics.COLOR_YELLOW; }
        else if (link.state == :ok) { color = Graphics.COLOR_GREEN; }
        else if (link.state == :fail) { color = Graphics.COLOR_RED; text = link.detail; }
        var sy = y + sh / 2;
        var tw = dc.getTextWidthInPixels(text, statusFont);
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(cx - tw / 2 - 8, sy, 4);
        dc.setColor(Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx + 4, sy, statusFont, text,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // A full-width band (the round screen turns it into a cap) with an arrow and a word,
    // both kept toward the middle of the screen where the band is widest.
    function drawButton(dc, cx, top, w, capH, up, word) {
        dc.setColor(Graphics.COLOR_DK_GRAY, Graphics.COLOR_DK_GRAY);
        dc.fillRectangle(0, top, w, capH);

        var s = capH / 7;
        var arrowY = up ? top + capH * 45 / 100 : top + capH * 55 / 100;
        var wordY = up ? top + capH * 75 / 100 : top + capH * 25 / 100;
        var tip = up ? arrowY - s : arrowY + s;
        var base = up ? arrowY + s : arrowY - s;

        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.fillPolygon([[cx, tip], [cx - s * 3 / 2, base], [cx + s * 3 / 2, base]]);
        dc.drawText(cx, wordY, Graphics.FONT_XTINY, word,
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
