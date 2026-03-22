script.createEvent("OnStartEvent").bind(function() {
    print("MarkerBridge v3 started");

    var ev = script.createEvent("DelayedCallbackEvent");
    ev.reset(1.0);
    ev.bind(function() {
        var comp = script.sceneObject.getComponent("Component.MarkerTrackingComponent");
        if (!comp) { print("not found"); return; }
        
        print("comp found: " + comp);
        
        // Print all properties and methods
        for (var key in comp) {
            try {
                print("key: " + key + " = " + typeof comp[key]);
            } catch(e) {}
        }
    });
});