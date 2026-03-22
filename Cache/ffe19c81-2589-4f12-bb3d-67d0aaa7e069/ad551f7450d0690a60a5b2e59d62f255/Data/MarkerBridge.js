script.createEvent("OnStartEvent").bind(function() {
    print("MarkerBridge v5 started");

    var comp = script.sceneObject.getComponent("Component.MarkerTrackingComponent");
    if (!comp) { print("comp not found"); return; }

    print("comp found, isTracking: " + comp.isTracking());

    // Try binding directly on the event object without delay
    try {
        comp.onMarkerFound.add(function() {
            print("MARKER FOUND");
            global.markerFound = true;
        });
        comp.onMarkerLost.add(function() {
            print("MARKER LOST");
            global.markerFound = false;
        });
        print("Events bound successfully");
    } catch(e) {
        print("bind error: " + e);
    }
});