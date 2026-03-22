//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"

const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const AsrModule = require("LensStudio:AsrModule");

// Try requiring every plausible separate module name
var AsrOptions = null;
var AsrOptionsSource = "";

var moduleNamesToTry = [
    "LensStudio:AsrTranscriptionOptions",
    "LensStudio:Asr",
    "LensStudio:AsrOptions",
    "LensStudio:SpeechRecognition",
    "LensStudio:Speech",
    "LensStudio:VoiceModule",
    "LensStudio:AsrTranscription",
];

for (var i = 0; i < moduleNamesToTry.length; i++) {
    var name = moduleNamesToTry[i];
    try {
        var mod = require(name);
        print("require('" + name + "') SUCCEEDED: " + typeof mod + " = " + mod);

        // Check if it has .create() or is a constructor
        print("  .create = " + typeof mod.create);
        print("  .AsrTranscriptionOptions = " + typeof mod.AsrTranscriptionOptions);
        print("  .AsrMode = " + typeof mod.AsrMode);

        try {
            var keys = Object.keys(mod);
            print("  keys: " + JSON.stringify(keys));
        } catch(e) { print("  keys error: " + e); }

        if (!AsrOptions) {
            AsrOptions = mod;
            AsrOptionsSource = name;
        }
    } catch(e) {
        print("require('" + name + "') failed: " + e);
    }
}

print("Best options candidate: " + AsrOptionsSource);

// Also try: maybe AsrModule itself exposes it under a different access pattern
// Some Lens Studio native objects use getters not enumerable by Object.keys
try {
    var directCreate = AsrModule["AsrTranscriptionOptions"];
    print("AsrModule['AsrTranscriptionOptions']: " + typeof directCreate);
} catch(e) {}

// Try accessing via the module's prototype
try {
    var proto = Object.getPrototypeOf(AsrModule);
    print("AsrModule prototype keys: " + JSON.stringify(Object.keys(proto)));
} catch(e) {
    print("AsrModule prototype error: " + e);
}

let isRecording = false;
let sessionId = "session_" + Date.now();

script.createEvent("OnStartEvent").bind(function () {
    try {
        var rightHand = SIK.HandInputData.getHand("right");
        print("Ready. Session: " + sessionId);
        bindHand("right", rightHand);
    } catch (e) {
        print("Init error: " + e);
    }
});

function bindHand(name, hand) {
    if (!hand) { print(name + " hand not found"); return; }
    hand.onPinchDown.add(function () {
        print("Pinch DOWN");
        startRecording();
    });
    hand.onPinchUp.add(function () {
        print("Pinch UP");
        stopRecording();
    });
}

function startRecording() {
    if (isRecording) return;
    isRecording = true;

    if (!AsrOptions) {
        print("No options module found — cannot start");
        isRecording = false;
        return;
    }

    // Try .create() on whatever module succeeded
    try {
        var opts = AsrOptions.create();
        print("AsrOptions.create() succeeded: " + typeof opts);
        print("opts value: " + opts);

        // Check what we can set on it
        var optCandidates = [
            "silenceUntilTerminationMs",
            "mode",
            "onTranscriptionUpdateEvent",
            "onTranscriptionErrorEvent",
            "onPartialTranscription",
            "onFinalTranscription",
        ];
        for (var i = 0; i < optCandidates.length; i++) {
            print("opts." + optCandidates[i] + " = " + typeof opts[optCandidates[i]]);
        }

        // Now try passing this native object to startTranscribing
        var r = AsrModule.startTranscribing(opts);
        print("startTranscribing(opts) SUCCEEDED: " + typeof r);
        isRecording = true;

    } catch(e) {
        print("create/startTranscribing failed: " + e);
        isRecording = false;
    }
}

function stopRecording() {
    if (!isRecording) { print("Not recording"); return; }
    isRecording = false;
    AsrModule.stopTranscribing().then(function() {
        print("Stopped");
    }).catch(function(e) {
        print("Stop error: " + e);
    });
}

function sendToBackend(text) {}