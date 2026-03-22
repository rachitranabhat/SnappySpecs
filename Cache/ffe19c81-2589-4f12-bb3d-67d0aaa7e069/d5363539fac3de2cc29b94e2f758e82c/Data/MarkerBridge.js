script.createEvent("OnStartEvent").bind(function() {
    print("MarkerBridge started on: " + script.sceneObject.name);

    retryAfterDelay(1.0, function() {
        var all = script.sceneObject.getAllComponents();
        print("Components on Image Tracking: " + all.length);
        for (var i = 0; i < all.length; i++) {
            print("Type: " + all[i].getTypeName());
        }

        // Try every possible name
        var names = [
            "MarkerTracking", "Component.MarkerTracking",
            "MarkerTrackingComponent", "ImageTracking",
            "Component.ImageTracking", "ImageMarkerTracking"
        ];
        for (var j = 0; j < names.length; j++) {
            var comp = script.sceneObject.getComponent(names[j]);
            if (comp) {
                print("FOUND: " + names[j]);
                comp.onMarkerFoundEvent.add(function() {
                    print("MARKER FOUND");
                    global.markerFound = true;
                });
                comp.onMarkerLostEvent.add(function() {
                    print("MARKER LOST");
                    global.markerFound = false;
                });
                break;
            }
        }
    });
});

function retryAfterDelay(seconds, callback) {
    var ev = script.createEvent("DelayedCallbackEvent");
    ev.reset(seconds);
    ev.bind(function() { if (callback) callback(); });
}