script.createEvent("OnStartEvent").bind(function() {
    print("MarkerBridge started");
    
    // TRY THIS
var markerComp = script.sceneObject.getComponent("Component.MarkerTracking");
    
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