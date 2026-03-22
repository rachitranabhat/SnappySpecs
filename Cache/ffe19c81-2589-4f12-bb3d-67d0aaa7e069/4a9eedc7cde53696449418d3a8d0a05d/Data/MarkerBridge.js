script.createEvent("OnStartEvent").bind(function() {
    print("MarkerBridge v2 started on: " + script.sceneObject.name);

    var ev = script.createEvent("DelayedCallbackEvent");
    ev.reset(1.0);
    ev.bind(function() {
        print("Delayed probe running...");

        var all = script.sceneObject.getAllComponents();
        print("Total components: " + all.length);
        for (var i = 0; i < all.length; i++) {
            print("Comp: " + all[i].getTypeName());
        }

        var names = [
            "MarkerTracking", "Component.MarkerTracking",
            "MarkerTrackingComponent", "ImageTracking",
            "Component.ImageTracking"
        ];
        for (var j = 0; j < names.length; j++) {
            var c = script.sceneObject.getComponent(names[j]);
            if (c) {
                print("FOUND: " + names[j]);
                c.onMarkerFoundEvent.add(function() {
                    print("MARKER FOUND");
                    global.markerFound = true;
                });
                break;
            }
        }
    });
});