script.createEvent("OnStartEvent").bind(function() {
    print("MarkerBridge started");
    
    var markerComp = script.sceneObject.getComponent("MarkerTracking");
    
    if (markerComp) {
        print("MarkerTracking found");
        
        markerComp.onMarkerFoundEvent.add(function() {
            print("MARKER FOUND");
            global.markerFound = true;
        });
        
        markerComp.onMarkerLostEvent.add(function() {
            print("MARKER LOST");
            global.markerFound = false;
        });
        
    } else {
        print("MarkerTracking NOT found on this object");
    }
});