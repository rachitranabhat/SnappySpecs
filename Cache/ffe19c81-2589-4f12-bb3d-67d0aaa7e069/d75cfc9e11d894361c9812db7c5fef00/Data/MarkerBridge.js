script.createEvent("OnStartEvent").bind(function() {
    print("MarkerBridge v4 started");

    var ev = script.createEvent("DelayedCallbackEvent");
    ev.reset(1.0);
    ev.bind(function() {
        var comp = script.sceneObject.getComponent("Component.MarkerTrackingComponent");
        if (!comp) { print("not found"); return; }

        print("onMarkerFound type: " + typeof comp.onMarkerFound);

        // Probe onMarkerFound's properties
        for (var key in comp.onMarkerFound) {
            try {
                print("onMarkerFound." + key + " = " + typeof comp.onMarkerFound[key]);
            } catch(e) {}
        }

        // Try different binding methods
        try {
            comp.onMarkerFound.addCallback(function() {
                print("MARKER FOUND via addCallback");
                global.markerFound = true;
            });
            print("addCallback worked");
        } catch(e) {
            print("addCallback failed: " + e);
        }

        try {
            comp.onMarkerFound.add(function() {
                print("MARKER FOUND via add");
                global.markerFound = true;
            });
            print("add worked");
        } catch(e) {
            print("add failed: " + e);
        }

        try {
            comp.onMarkerFound.connect(function() {
                print("MARKER FOUND via connect");
                global.markerFound = true;
            });
            print("connect worked");
        } catch(e) {
            print("connect failed: " + e);
        }
    });
});
