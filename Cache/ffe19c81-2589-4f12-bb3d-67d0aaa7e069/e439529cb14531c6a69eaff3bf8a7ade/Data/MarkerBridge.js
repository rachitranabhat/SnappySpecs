script.createEvent("OnStartEvent").bind(function() {
    print("MarkerBridge started");
    
    var markerComp = script.sceneObject.getComponent("MarkerTracking");
    
    if (markerComp) {
        print("MarkerTracking found on this object");
        
        markerComp.onMarkerFoundEvent.add(function() {
            print("MARKER FOUND");
            // Tell VoicePinch to start
            global.markerFound = true;
        });
        
        markerComp.onMarkerLostEvent.add(function() {
            print("MARKER LOST");
            global.markerFound = false;
        });
        
    } else {
        print("MarkerTracking component not found");
    }
});