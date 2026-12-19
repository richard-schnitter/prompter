import Toybox.Application;
import Toybox.WatchUi;

class PrompterRemoteApp extends Application.AppBase {

    function initialize() {
        AppBase.initialize();
    }

    function getInitialView() {
        var link = new RemoteLink();
        return [new RemoteView(link), new RemoteDelegate(link)];
    }
}
