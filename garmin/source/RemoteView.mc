import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

class RemoteView extends WatchUi.View {

    const AMBER = 0xFFB020;
    var link;
    var touch;

    function initialize(l) {
        View.initialize();
        link = l;
        touch = System.getDeviceSettings().isTouchScreen;
    }

    function onUpdate(dc) {
        var w = dc.getWidth();
        var h = dc.getHeight();
        var cx = w / 2;

        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.clear();

        // Pairing code: typed once into the prompter on the iPad.
        dc.setColor(Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 9 / 100, Graphics.FONT_XTINY, "CODE", Graphics.TEXT_JUSTIFY_CENTER);
        dc.setColor(AMBER, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 15 / 100, Graphics.FONT_SMALL, link.code, Graphics.TEXT_JUSTIFY_CENTER);

        // Last command, big.
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.drawText(cx, h * 42 / 100, Graphics.FONT_MEDIUM, link.label,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);

        // Link status with a coloured dot.
        var color = Graphics.COLOR_LT_GRAY;
        var text = "Ready";
        if (link.state == :sending) { color = Graphics.COLOR_YELLOW; text = "Sending..."; }
        else if (link.state == :ok) { color = Graphics.COLOR_GREEN; text = "Sent"; }
        else if (link.state == :fail) { color = Graphics.COLOR_RED; text = link.detail; }
        var sy = h * 55 / 100;
        var tw = dc.getTextWidthInPixels(text, Graphics.FONT_XTINY);
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(cx - tw / 2 - 10, sy, 5);
        dc.drawText(cx + 4, sy, Graphics.FONT_XTINY, text,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);

        // Button guide.
        dc.setColor(Graphics.COLOR_DK_GRAY, Graphics.COLOR_TRANSPARENT);
        var lines = touch
            ? ["START / tap: play-pause", "UP / top: faster", "DOWN / bottom: slower", "BACK / swipe: rewind"]
            : ["START: play-pause", "UP: faster  DOWN: slower", "BACK: rewind", "hold BACK: exit"];
        var y = h * 63 / 100;
        var step = dc.getFontHeight(Graphics.FONT_XTINY);
        for (var i = 0; i < lines.size(); i++) {
            dc.drawText(cx, y + i * step, Graphics.FONT_XTINY, lines[i], Graphics.TEXT_JUSTIFY_CENTER);
        }
    }
}
