import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// Shared by the view (what is drawn) and the delegate (where taps land).
module Layout {
    const BUTTON_PCT = 27; // height of the Faster (top) and Slower (bottom) buttons, % of the screen
}

// The screen: a Faster button across the top and a Slower button across the bottom.
// Until a command has got through, the middle shows the time with the pairing code below it
// and a one-line link status. After that it shows just a large time (and why, if a press fails).
// Touch and hold brings the code back for a few seconds.
class RemoteView extends WatchUi.View {

    const AMBER = 0xFFB020;
    const CODE_SHOW_MS = 10000;
    var link;
    var touch;
    var redrawTimer;
    var codeUntil = 0;

    function initialize(l) {
        View.initialize();
        link = l;
        touch = System.getDeviceSettings().isTouchScreen;
    }

    function onShow() {
        scheduleRedraw();
    }

    function onHide() {
        if (redrawTimer != null) {
            redrawTimer.stop();
        }
        // Something covered the app mid-hold (e.g. the watch's own long-press menu): stop scrolling.
        link.stopScrolling();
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
        var cx = w / 2;
        var capH = h * Layout.BUTTON_PCT / 100;

        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.clear();

        // Speed is touch-only; every product in manifest.xml has a touchscreen.
        if (touch) {
            drawButton(dc, cx, 0, w, capH, true, "FASTER");
            drawButton(dc, cx, h - capH, w, capH, false, "SLOWER");
        }

        if (showingCode()) {
            drawPairing(dc, h, cx, capH);
        } else {
            drawBigTime(dc, w, h, cx, capH);
        }
    }

    // Time, then the code, then the status, stacked in the space between the buttons.
    function drawPairing(dc, h, cx, capH) {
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

    // Just the time, as large as fits between the buttons; a red reason under it if a press failed.
    function drawBigTime(dc, w, h, cx, capH) {
        var room = h - 2 * capH;
        var fonts = [Graphics.FONT_NUMBER_THAI_HOT, Graphics.FONT_NUMBER_HOT,
                     Graphics.FONT_NUMBER_MEDIUM, Graphics.FONT_NUMBER_MILD];
        var font = Graphics.FONT_NUMBER_MILD;
        for (var i = 0; i < fonts.size(); i++) {
            // Number fonts carry extra space above the digits, so allow a little over the room.
            if (dc.getFontHeight(fonts[i]) <= room * 120 / 100
                && dc.getTextWidthInPixels("88:88", fonts[i]) <= w * 82 / 100) {
                font = fonts[i];
                break;
            }
        }
        var failing = link.state == :fail;
        var sh = dc.getFontHeight(Graphics.FONT_XTINY);
        var ty = failing ? h / 2 - sh / 2 : h / 2;
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, ty, font, timeText(), Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        if (failing) {
            drawStatus(dc, cx, h - capH - sh * 3 / 4, Graphics.COLOR_RED, link.detail);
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
