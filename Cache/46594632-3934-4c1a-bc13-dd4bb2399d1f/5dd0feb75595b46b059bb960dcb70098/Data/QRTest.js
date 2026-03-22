script.createEvent("OnStartEvent").bind(function() {
    print("=== CAMERA REQUEST PROBE ===");

    try {
        var camMod = require("LensStudio:CameraModule");
        print("Calling requestCamera...");

        var result = camMod.requestCamera({
            onSuccess: function(camera) {
                print("requestCamera success: " + camera);
                print("camera type: " + typeof camera);
                print("camera keys: " + JSON.stringify(Object.keys(camera)));

                // Probe all possible texture/frame methods
                var methods = [
                    "getTexture", "texture", "renderTarget",
                    "getFrame", "capture", "inputTexture",
                    "colorTexture", "getColorTexture",
                    "cameraTexture", "getCameraTexture",
                    "outputTexture", "getOutputTexture",
                    "width", "height", "isEnabled"
                ];

                for (var i = 0; i < methods.length; i++) {
                    print("camera." + methods[i] + ": " + typeof camera[methods[i]] + " = " + camera[methods[i]]);
                }
            },
            onError: function(error) {
                print("requestCamera error: " + error);
            }
        });

        print("requestCamera returned: " + result);

    } catch(e) {
        print("requestCamera probe error: " + e);
    }

    print("=== PROBE END ===");
});