import Toybox.Application;
import Toybox.WatchUi;

class PrompterRemoteApp extends Application.AppBase {

    function initialize() {
        AppBase.initialize();
    }

    function getInitialView() {
        var link = new RemoteLink();
        var view = new RemoteView(link);
        return [view, new RemoteDelegate(link, view)];
    }
}
