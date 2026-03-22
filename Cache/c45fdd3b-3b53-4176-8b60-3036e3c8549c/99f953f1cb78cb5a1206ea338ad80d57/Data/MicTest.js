var asrModule = require("LensStudio:AsrModule");

script.createEvent("OnStartEvent").bind(function() {
    print("=== MIC TEST START ===");

    try {
        var opts = AsrModule.AsrTranscriptionOptions.create();
        opts.silenceUntilTerminationMs = 5000;
        opts.mode = AsrModule.AsrMode.HighAccuracy;

        opts.onTranscriptionUpdateEvent.add(function(e) {
            print("HEARD: " + e.text + " final=" + e.isFinal);
        });

        opts.onTranscriptionErrorEvent.add(function(code) {
            print("MIC ERROR: " + code);
        });

        asrModule.startTranscribing(opts);
        print("=== SPEAK NOW ===");
    } catch(e) {
        print("FAILED: " + e);
    }
});