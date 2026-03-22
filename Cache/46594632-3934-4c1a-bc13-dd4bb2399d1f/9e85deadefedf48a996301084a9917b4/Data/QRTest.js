//@input Component.Text statusText

script.createEvent("OnStartEvent").bind(function() {
    print("=== API PROBE START ===");

    // ── Module probe ──────────────────────────────────────────────────────────
    var modules = [
        "LensStudio:QrCodeModule",
        "LensStudio:BarcodeModule",
        "LensStudio:MLKit",
        "LensStudio:CameraModule",
        "LensStudio:SnapML",
        "LensStudio:ObjectTracking",
        "LensStudio:MediaModule",
        "LensStudio:TextureModule",
        "LensStudio:RenderTargetModule",
        "LensStudio:AsrModule",
        "LensStudio:TextToSpeechModule",
        "LensStudio:RemoteMediaModule",
        "LensStudio:DeviceInfoModule",
        "LensStudio:DeviceMotionModule",
        "LensStudio:LocationModule",
        "LensStudio:HandTracking",
        "LensStudio:EyeTrackingModule"
    ];

    for (var i = 0; i < modules.length; i++) {
        try {
            var mod = require(modules[i]);
            var keys = Object.keys(mod);
            print("OK: " + modules[i] + " — keys: " + (keys.length > 0 ? JSON.stringify(keys) : "(exists, no keys)"));
        } catch(e) {
            print("NO: " + modules[i]);
        }
    }

    // ── Component probe ───────────────────────────────────────────────────────
    print("--- Component probe ---");
    var components = [
        "BarcodeScanner",
        "Camera",
        "MLComponent",
        "RenderMeshVisual",
        "ScreenTransform",
        "DeviceLocationTracking",
        "MarkerTracking",
        "ObjectTracking3D",
        "HandTracking3D"
    ];

    for (var j = 0; j < components.length; j++) {
        try {
            var comp = script.sceneObject.createComponent(components[j]);
            if (comp) {
                print("OK component: " + components[j]);
                comp.destroy();
            }
        } catch(e) {
            print("NO component: " + components[j]);
        }
    }

    // ── CameraModule deep probe ───────────────────────────────────────────────
    print("--- CameraModule deep probe ---");
    try {
        var camMod = require("LensStudio:CameraModule");
        print("CameraModule exists: true");
        print("CameraModule type: " + typeof camMod);

        var methods = [
            "createCameraRequest",
            "getCameraRequest",
            "requestCamera",
            "getCamera",
            "createRequest",
            "getTexture",
            "CameraRequest",
            "CameraDevice",
            "RearCamera",
            "FrontCamera",
            "capture",
            "getFrame",
            "takePicture"
        ];

        for (var k = 0; k < methods.length; k++) {
            print("CameraModule." + methods[k] + ": " + typeof camMod[methods[k]]);
        }
    } catch(e) {
        print("CameraModule deep probe error: " + e);
    }

    print("=== API PROBE END ===");
});