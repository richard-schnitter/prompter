import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

// Button map (designed so he never has to look at the watch):
//   START        play / pause          hold START  back to the top
//   UP           rewind one paragraph  DOWN        next paragraph
//   BACK         rewind one paragraph  hold BACK   exit the app
// Speed is on the touchscreen: the Faster button across the top, Slower across the bottom
//   (see Layout.BUTTON_PCT); tap the middle = play/pause, swipe right = rewind, swipe left = next.
// (Hold UP is left alone: the watch itself uses it to open the menu.)
class RemoteDelegate extends WatchUi.InputDelegate {

    const HOLD_MS = 800;
    var link;
    var downAt = {};

    function initialize(l) {
        InputDelegate.initialize();
        link = l;
    }

    function isOurs(key) {
        return key == WatchUi.KEY_ENTER || key == WatchUi.KEY_UP
            || key == WatchUi.KEY_DOWN || key == WatchUi.KEY_ESC;
    }

    function onKeyPressed(evt) {
        downAt.put(evt.getKey(), System.getTimer());
        return isOurs(evt.getKey());
    }

    function onKeyReleased(evt) {
        var key = evt.getKey();
        var t0 = downAt.get(key);
        downAt.remove(key);
        var isHold = t0 != null && (System.getTimer() - t0) >= HOLD_MS;

        if (key == WatchUi.KEY_ENTER) {
            link.send(isHold ? "top" : "toggle");
            return true;
        }
        if (key == WatchUi.KEY_UP) {
            link.send("back");
            return true;
        }
        if (key == WatchUi.KEY_DOWN) {
            link.send("fwd");
            return true;
        }
        if (key == WatchUi.KEY_ESC) {
            if (isHold) {
                System.exit();
            }
            link.send("back");
            return true;
        }
        return false;
    }

    // Swallow the default actions for our keys (BACK would otherwise close the app).
    function onKey(evt) {
        return isOurs(evt.getKey());
    }

    function onTap(evt) {
        // Same bands RemoteView draws as the Faster and Slower buttons.
        var y = evt.getCoordinates()[1];
        var h = System.getDeviceSettings().screenHeight;
        var capH = h * Layout.BUTTON_PCT / 100;
        if (y < capH) {
            link.send("faster");
        } else if (y >= h - capH) {
            link.send("slower");
        } else {
            link.send("toggle");
        }
        return true;
    }

    function onSwipe(evt) {
        var dir = evt.getDirection();
        if (dir == WatchUi.SWIPE_RIGHT) {
            link.send("back");
        } else if (dir == WatchUi.SWIPE_LEFT) {
            link.send("fwd");
        }
        return true;
    }
}
