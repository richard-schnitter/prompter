import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

// Button map (designed so he never has to look at the watch):
//   START        play / pause          hold START  back to the top
//   UP           faster                DOWN        slower
//   BACK         rewind one paragraph  hold DOWN   next paragraph
//   hold BACK    exit the app
// Touch watches: tap middle = play/pause, top third = faster, bottom third = slower,
//   swipe right = rewind, swipe left = next paragraph.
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
            link.send("faster");
            return true;
        }
        if (key == WatchUi.KEY_DOWN) {
            link.send(isHold ? "fwd" : "slower");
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
        var y = evt.getCoordinates()[1];
        var h = System.getDeviceSettings().screenHeight;
        if (y < h / 3) {
            link.send("faster");
        } else if (y > h * 2 / 3) {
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
