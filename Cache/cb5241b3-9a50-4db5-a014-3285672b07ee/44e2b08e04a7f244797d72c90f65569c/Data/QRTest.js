var qrModule = require("LensStudio:QrCodeModule");

script.createEvent("OnStartEvent").bind(function() {
    print("qrModule type: " + typeof qrModule);
    print("qrModule value: " + qrModule);

    try {
        var keys = Object.keys(qrModule);
        print("qrModule keys: " + JSON.stringify(keys));
    } catch(e) {
        print("qrModule keys error: " + e);
    }

    var candidates = [
        "startDetecting", "stopDetecting",
        "Options", "QrCodeOptions",
        "onQrCodeDetected", "onDetected"
    ];
    for (var i = 0; i < candidates.length; i++) {
        print("qrModule." + candidates[i] + " = " + typeof qrModule[candidates[i]]);
    }

    print("global QrCodeModule: " + typeof QrCodeModule);
    print("global QRModule: " + typeof QRModule);
});