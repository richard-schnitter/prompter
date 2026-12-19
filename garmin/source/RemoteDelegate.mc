import Toybox.Lang;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// Button map (designed so he never has to look at the watch):
//   START   play / pause            hold START   back to the top
//   UP      rewind one paragraph    hold UP      scroll up until released
//   DOWN    next paragraph          hold DOWN    scroll down until released
//   BACK    rewind one paragraph    hold BACK    close the app
// Holds are timed while the button is still down, so they act without waiting for the release.
// Touchscreen: the Faster button across the top, Slower across the bottom (see Layout.BUTTON_PCT);
//   tap the middle = play/pause, swipe right = rewind, swipe left = next,
//   touch and hold = show the pairing code again for a few seconds.
class RemoteDelegate extends WatchUi.InputDelegate {

    const HOLD_MS = 800;         // START and BACK
    const SCROLL_HOLD_MS = 450;  // UP and DOWN
    var link;
    var view;
    var heldKey = null;          // the button that is down right now
    var holdFired = false;       // its hold action has already happened
    var holdTimer;

    function initialize(l, v) {
        InputDelegate.initialize();
        link = l;
        view = v;
        holdTimer = new Timer.Timer();
    }

    function isOurs(key) {
        return key == WatchUi.KEY_ENTER || key == WatchUi.KEY_UP || key == WatchUi.KEY_DOWN
            || key == WatchUi.KEY_ESC || key == WatchUi.KEY_MENU;
    }

    function onKeyPressed(evt) {
        var key = evt.getKey();
        if (key == WatchUi.KEY_MENU) {
            // Some watches turn a long UP press into MENU: treat it as UP being held.
            if (heldKey == WatchUi.KEY_UP) {
                onHoldTimer();
            }
            return true;
        }
        if (!isOurs(key)) {
            return false;
        }
        holdTimer.stop();
        link.stopScrolling(); // in case the release of a scrolling button never came
        heldKey = key;
        holdFired = false;
        var ms = (key == WatchUi.KEY_UP || key == WatchUi.KEY_DOWN) ? SCROLL_HOLD_MS : HOLD_MS;
        holdTimer.start(method(:onHoldTimer), ms, false);
        return true;
    }

    // The button has been down long enough to count as a hold.
    function onHoldTimer() as Void {
        if (heldKey == null || holdFired) {
            return;
        }
        holdFired = true;
        if (heldKey == WatchUi.KEY_ENTER) {
            link.send("top");
        } else if (heldKey == WatchUi.KEY_ESC) {
            System.exit();
        } else if (heldKey == WatchUi.KEY_UP) {
            link.send("scrollup");
        } else if (heldKey == WatchUi.KEY_DOWN) {
            link.send("scrolldown");
        }
    }

    function onKeyReleased(evt) {
        var key = evt.getKey();
        if (key == WatchUi.KEY_MENU) {
            key = WatchUi.KEY_UP;
        }
        if (!isOurs(key)) {
            return false;
        }
        if (key != heldKey) {
            return true; // a stray release, e.g. MENU after UP was already handled
        }
        holdTimer.stop();
        heldKey = null;
        if (holdFired) {
            link.stopScrolling(); // the end of a hold-scroll
            return true;
        }
        if (key == WatchUi.KEY_ENTER) {
            link.send("toggle");
        } else if (key == WatchUi.KEY_UP || key == WatchUi.KEY_ESC) {
            link.send("back");
        } else if (key == WatchUi.KEY_DOWN) {
            link.send("fwd");
        }
        return true;
    }

    // Swallow the default actions for our keys (a short BACK would otherwise close the app).
    function onKey(evt) {
        var key = evt.getKey();
        if (key == WatchUi.KEY_MENU && heldKey == WatchUi.KEY_UP) {
            onHoldTimer();
        }
        return isOurs(key);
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

    // Touch and hold anywhere: show the pairing code again (to pair another phone or iPad).
    function onHold(evt) {
        view.showCode();
        return true;
    }
}
