import Toybox.Lang;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// Buttons (designed so he never has to look at the watch):
//   START   play / pause            hold START   back to the top
//   UP      rewind one paragraph    (UP and DOWN act as soon as they are pressed)
//   DOWN    next paragraph
//   BACK    asks "Close the remote?"; START (the tick) closes the app completely
// The hold on START is timed while the button is still down, so it acts without waiting for the release.
// Holding UP, DOWN or BACK does nothing here: the watch keeps those for its own menu, music controls
// and "back to the watch face" (which only puts the app aside, so START would bring it back).
// Touchscreen, anywhere on the screen, like a trackpad:
//   swipe up / down = the text moves on / back; how far follows how far and how fast the finger
//   went (a small slow swipe nudges it a line, a quick flick sends it further),
//   tap = play / pause (a tap while the text is scrolling stops it),
//   swipe left = next paragraph, swipe right = rewind,
//   touch and hold = show the pairing code again for a few seconds.
class RemoteDelegate extends WatchUi.InputDelegate {

    const HOLD_MS = 800;
    const LINES_PER_SCREEN = 8.0;   // a slow swipe the full height of the screen moves 8 lines
    const FLICK_SPEED = 1.5;        // screen heights per second: faster than this counts as a flick
    const MAX_FLICK_BOOST = 2.5;    // a flick moves up to this many times further
    const SWIPE_LINES = 5.0;        // if the watch reports only a swipe, without the finger's path
    var link;
    var view;
    var heldKey = null;          // the button that is down right now
    var holdFired = false;       // its hold action has already happened
    var holdTimer;
    var dragStart = null;        // [x, y] where the finger went down
    var dragLast = null;         // [x, y] where it is now
    var dragStartMs = 0;
    var lastScrollMs = -10000;   // when a measured swipe was last sent
    var swipeTimer;
    var swipeLines = 0.0;

    function initialize(l, v) {
        InputDelegate.initialize();
        link = l;
        view = v;
        holdTimer = new Timer.Timer();
        swipeTimer = new Timer.Timer();
    }

    function isOurs(key) {
        return key == WatchUi.KEY_ENTER || key == WatchUi.KEY_UP || key == WatchUi.KEY_DOWN
            || key == WatchUi.KEY_ESC;
    }

    function onKeyPressed(evt) {
        var key = evt.getKey();
        if (key == WatchUi.KEY_MENU) {
            return true; // a long UP press: the watch's menu shortcut, nothing to do here
        }
        if (!isOurs(key)) {
            return false;
        }
        holdTimer.stop();
        heldKey = key;
        holdFired = false;
        if (key == WatchUi.KEY_ENTER) {
            holdTimer.start(method(:onHoldTimer), HOLD_MS, false);
        } else if (key == WatchUi.KEY_ESC) {
            // acts on release, so the release can't land on the question and answer it
        } else {
            // UP and DOWN have no hold action, so they act at once (and a lost release can't eat them).
            holdFired = true;
            link.send(key == WatchUi.KEY_UP ? "back" : "fwd");
        }
        return true;
    }

    // START has been down long enough to count as a hold.
    function onHoldTimer() as Void {
        if (heldKey != WatchUi.KEY_ENTER || holdFired) {
            return;
        }
        holdFired = true;
        link.send("top");
    }

    function onKeyReleased(evt) {
        var key = evt.getKey();
        if (key == WatchUi.KEY_MENU) {
            heldKey = null;
            return true;
        }
        if (!isOurs(key)) {
            return false;
        }
        if (heldKey != null && key != heldKey) {
            return true; // the release of a different button than the one that is down
        }
        // heldKey is null when the watch reported only the release: treat it as a short press.
        holdTimer.stop();
        heldKey = null;
        if (holdFired) {
            return true;
        }
        if (key == WatchUi.KEY_ENTER) {
            link.send("toggle");
        } else if (key == WatchUi.KEY_ESC) {
            WatchUi.pushView(new WatchUi.Confirmation("Close the remote?"),
                new CloseDelegate(), WatchUi.SLIDE_IMMEDIATE);
        } else if (key == WatchUi.KEY_UP) {
            link.send("back");
        } else if (key == WatchUi.KEY_DOWN) {
            link.send("fwd");
        }
        return true;
    }

    // Swallow the default actions for our keys (BACK would otherwise close the app without asking).
    function onKey(evt) {
        var key = evt.getKey();
        return isOurs(key) || key == WatchUi.KEY_MENU;
    }

    function onTap(evt) {
        link.send("toggle");
        return true;
    }

    // The finger's path: measured from where it went down to where it lifted.
    // Commands take half a second to 2 s to arrive, so one scroll is sent when the finger lifts.
    function onDrag(evt) {
        var type = evt.getType();
        var xy = evt.getCoordinates();
        if (type == WatchUi.DRAG_TYPE_START) {
            dragStart = xy;
            dragLast = xy;
            dragStartMs = System.getTimer();
        } else if (dragStart != null) {
            dragLast = xy;
            if (type == WatchUi.DRAG_TYPE_STOP) {
                finishDrag();
            }
        }
        return true;
    }

    function finishDrag() {
        var h = System.getDeviceSettings().screenHeight.toFloat();
        var dx = (dragLast[0] - dragStart[0]).toFloat();
        var dy = (dragLast[1] - dragStart[1]).toFloat();
        dragStart = null;
        // Sideways swipes are paragraph jumps (onSwipe); a barely-moved finger is a tap (onTap).
        if (dy.abs() < dx.abs() || dy.abs() < h * 0.05) {
            return;
        }
        var secs = (System.getTimer() - dragStartMs) / 1000.0;
        if (secs < 0.05) {
            secs = 0.05;
        }
        var lines = -dy / h * LINES_PER_SCREEN;      // finger up = the text moves on
        var speed = dy.abs() / h / secs;
        if (speed > FLICK_SPEED) {
            var boost = speed / FLICK_SPEED;
            lines *= boost < MAX_FLICK_BOOST ? boost : MAX_FLICK_BOOST;
        }
        sendScroll(lines);
    }

    function sendScroll(lines) {
        swipeTimer.stop();
        lastScrollMs = System.getTimer();
        link.send("scroll:" + lines.format("%.1f"));
    }

    function onSwipe(evt) {
        var dir = evt.getDirection();
        if (dir == WatchUi.SWIPE_LEFT) {
            link.send("fwd");
        } else if (dir == WatchUi.SWIPE_RIGHT) {
            link.send("back");
        } else if (dir == WatchUi.SWIPE_UP || dir == WatchUi.SWIPE_DOWN) {
            // Normally onDrag has measured this swipe. In case the watch reported only the swipe,
            // send a standard-sized scroll shortly after, unless the measured one went out.
            if (System.getTimer() - lastScrollMs > 600) {
                swipeLines = dir == WatchUi.SWIPE_UP ? SWIPE_LINES : -SWIPE_LINES;
                swipeTimer.start(method(:onSwipeTimer), 300, false);
            }
        }
        return true;
    }

    function onSwipeTimer() as Void {
        if (System.getTimer() - lastScrollMs > 600) {
            sendScroll(swipeLines);
        }
    }

    // Touch and hold anywhere: show the pairing code again (to pair another phone or iPad).
    function onHold(evt) {
        dragStart = null;
        view.showCode();
        return true;
    }
}

// Answer to "Close the remote?": yes closes the app completely, so it doesn't wait in the background.
class CloseDelegate extends WatchUi.ConfirmationDelegate {
    function initialize() {
        ConfirmationDelegate.initialize();
    }

    function onResponse(response) {
        if (response == WatchUi.CONFIRM_YES) {
            System.exit();
        }
        return true;
    }
}
