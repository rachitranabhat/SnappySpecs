script.createEvent("OnStartEvent").bind(function() {
    print("MarkerBridge v6 started");

    var comp = script.sceneObject.getComponent("Component.MarkerTrackingComponent");
    if (!comp) { print("comp not found"); return; }

    print("Polling isTracking...");

    var updateEvent = script.createEvent("UpdateEvent");
    updateEvent.bind(function() {
        if (comp.isTracking()) {
            print("QR IS TRACKING");
            global.markerFound = true;
        } else {
            global.markerFound = false;
        }
    });
});