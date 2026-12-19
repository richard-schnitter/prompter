import Toybox.Application;
import Toybox.Attention;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Time;
import Toybox.WatchUi;

// Sends one command per button press to the prompter.
// Route: watch -> Bluetooth -> Garmin Connect app on the phone -> internet -> Supabase Realtime -> iPad.
class RemoteLink {

    const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    const MAX_QUEUE = 4;

    var code;            // pairing code, typed once into the prompter
    var label = "READY"; // last command, shown big on screen
    var state = :idle;   // :idle, :sending, :ok, :fail
    var detail = "";
    var busy = false;
    var queue = [];
    var seq = 0;
    var paired = false;  // a command has got through at least once: the screen then shows just the time
    var scrolling = false; // the prompter is hold-scrolling and waits for "scrollstop"

    function initialize() {
        Math.srand(Time.now().value() + System.getTimer());
        paired = Application.Storage.getValue("paired") == true;
        code = Application.Storage.getValue("code");
        if (code == null) {
            code = "";
            for (var i = 0; i < 6; i++) {
                var r = Math.rand() % CODE_CHARS.length();
                code += CODE_CHARS.substring(r, r + 1);
            }
            Application.Storage.setValue("code", code);
        }
        seq = Math.rand() % 100000;
        if (!isConfigured()) {
            state = :fail;
            detail = "Not set up";
        }
    }

    function isConfigured() {
        return Config.SUPABASE_URL.find("YOUR-PROJECT") == null && Config.SUPABASE_KEY.find("YOUR-") == null;
    }

    // Called by the delegate for every button press.
    function send(cmd) {
        // Every other command also ends a hold-scroll on the prompter.
        scrolling = cmd.equals("scrollup") || cmd.equals("scrolldown");
        label = labelFor(cmd);
        tick();
        if (!isConfigured()) {
            WatchUi.requestUpdate();
            return;
        }
        if (busy) {
            // Presses made while a request is in flight wait their turn, in order.
            if (queue.size() >= MAX_QUEUE) {
                queue = queue.slice(1, null);
            }
            queue.add(cmd);
        } else {
            post(cmd);
        }
        WatchUi.requestUpdate();
    }

    // Ends a hold-scroll whose button release never arrived.
    function stopScrolling() {
        if (scrolling) {
            send("scrollstop");
        }
    }

    function post(cmd) {
        busy = true;
        state = :sending;
        seq += 1;
        var key = Config.SUPABASE_KEY;
        var headers = {
            "Content-Type" => Communications.REQUEST_CONTENT_TYPE_JSON,
            "apikey" => key
        };
        if (key.find("eyJ") == 0) {
            headers["Authorization"] = "Bearer " + key;
        }
        var body = {
            "messages" => [
                {
                    "topic" => "tp-" + code,
                    "event" => "cmd",
                    "payload" => { "c" => cmd, "n" => seq }
                }
            ]
        };
        // Supabase's error replies are JSON, so asking for JSON keeps their status codes readable.
        var options = {
            :method => Communications.HTTP_REQUEST_METHOD_POST,
            :headers => headers,
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        };
        Communications.makeWebRequest(
            Config.SUPABASE_URL + "/realtime/v1/api/broadcast",
            body,
            options,
            method(:onResponse)
        );
    }

    function onResponse(responseCode, data) {
        busy = false;
        // Supabase accepts a broadcast with "202" and an empty reply that has no content type.
        // Garmin Connect can't read that reply and reports -400, but the command was delivered.
        var delivered = (responseCode >= 200 && responseCode < 300) || responseCode == -400;
        if (delivered) {
            state = :ok;
            detail = "";
            if (!paired) {
                paired = true;
                Application.Storage.setValue("paired", true);
            }
            if (queue.size() > 0) {
                var next = queue[0];
                queue = queue.slice(1, null);
                post(next);
            }
        } else {
            state = :fail;
            detail = describe(responseCode);
            queue = [];
            failBuzz();
        }
        WatchUi.requestUpdate();
    }

    function describe(responseCode) {
        if (responseCode == -104) { return "No phone link"; }
        if (responseCode == -2 || responseCode == -3 || responseCode == -300) { return "Timed out"; }
        if (responseCode == 401 || responseCode == 403) { return "Key rejected"; }
        if (responseCode == 404) { return "Wrong URL"; }
        return "Error " + responseCode;
    }

    function labelFor(cmd) {
        if (cmd.equals("toggle")) { return "PLAY/PAUSE"; }
        if (cmd.equals("faster")) { return "FASTER"; }
        if (cmd.equals("slower")) { return "SLOWER"; }
        if (cmd.equals("back")) { return "REWIND"; }
        if (cmd.equals("fwd")) { return "NEXT"; }
        if (cmd.equals("top")) { return "TO TOP"; }
        if (cmd.equals("scrollup")) { return "SCROLL UP"; }
        if (cmd.equals("scrolldown")) { return "SCROLL DOWN"; }
        if (cmd.equals("scrollstop")) { return "STOP"; }
        return cmd.toUpper();
    }

    // A short tap on every press, so he knows it registered without looking.
    function tick() {
        if (Attention has :vibrate) {
            Attention.vibrate([new Attention.VibeProfile(40, 40)]);
        }
    }

    // Two long buzzes: the command did NOT reach the prompter.
    function failBuzz() {
        if (Attention has :vibrate) {
            Attention.vibrate([
                new Attention.VibeProfile(100, 300),
                new Attention.VibeProfile(0, 150),
                new Attention.VibeProfile(100, 300)
            ]);
        }
    }
}
