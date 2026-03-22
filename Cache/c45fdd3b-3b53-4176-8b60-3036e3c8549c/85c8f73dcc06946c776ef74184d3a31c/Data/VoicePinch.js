//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"

const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const AsrModule = require("LensStudio:AsrModule");

let isRecording = false;
let latestTranscript = "";
let finalTranscript = "";
let sessionId = "session_" + Date.now();
let isWaitingForReply = false;

script.createEvent("OnStartEvent").bind(function () {
    // === PROBE: print everything we can see on AsrModule ===
    print("AsrModule type: " + typeof AsrModule);
    print("AsrModule value: " + AsrModule);

    try {
        var keys = Object.keys(AsrModule);
        print("AsrModule keys: " + JSON.stringify(keys));
    } catch(e) {
        print("Could not read AsrModule keys: " + e);
    }

    // Check all the names the API might be hiding under
    var candidates = [
        "AsrTranscriptionOptions",
        "TranscriptionOptions",
        "Options",
        "create",
        "startTranscribing",
        "stopTranscribing",
        "AsrMode",
        "Mode",
    ];
    for (var i = 0; i < candidates.length; i++) {
        var key = candidates[i];
        print("AsrModule." + key + " = " + typeof AsrModule[key]);
    }

    // Check if the options class is a global instead
    var globals = [
        "AsrTranscriptionOptions",
        "AsrModule",
        "AsrMode",
    ];
    for (var j = 0; j < globals.length; j++) {
        var g = globals[j];
        try {
            // eval is the only way to check arbitrary globals in Lens JS
            var val = (new Function("return typeof " + g))();
            print("global " + g + ": " + val);
        } catch(e) {
            print("global " + g + " check failed: " + e);
        }
    }

    // === Normal init ===
    try {
        var rightHand = SIK.HandInputData.getHand("right");
        print("Voice assistant ready. Session: " + sessionId);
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
        stopRecordingAndSend();
    });
}

function startRecording() {
    if (isRecording) return;
    if (isWaitingForReply) { print("Waiting for reply, ignoring"); return; }

    print("--- startRecording probe ---");

    // Try every plausible API shape and print which one works
    var worked = false;

    // Shape 1: options is a property of the module
    try {
        var opt1 = AsrModule.AsrTranscriptionOptions.create();
        print("Shape 1 works: AsrModule.AsrTranscriptionOptions.create()");
        worked = true;
    } catch(e) { print("Shape 1 failed: " + e); }

    // Shape 2: options is a global class
    try {
        var opt2 = AsrTranscriptionOptions.create();
        print("Shape 2 works: AsrTranscriptionOptions.create() [global]");
        worked = true;
    } catch(e) { print("Shape 2 failed: " + e); }

    // Shape 3: module itself has a create() method
    try {
        var opt3 = AsrModule.create();
        print("Shape 3 works: AsrModule.create()");
        worked = true;
    } catch(e) { print("Shape 3 failed: " + e); }

    // Shape 4: new AsrTranscriptionOptions()
    try {
        var opt4 = new AsrTranscriptionOptions();
        print("Shape 4 works: new AsrTranscriptionOptions()");
        worked = true;
    } catch(e) { print("Shape 4 failed: " + e); }

    // Shape 5: AsrModule is itself the options object
    try {
        if (typeof AsrModule.silenceUntilTerminationMs !== "undefined") {
            print("Shape 5: AsrModule IS the options object");
            worked = true;
        }
    } catch(e) { print("Shape 5 failed: " + e); }

    if (!worked) {
        print("No shape worked. Check logs above for AsrModule structure.");
    }
}

function stopRecordingAndSend() {
    if (!isRecording) { print("Not recording, ignoring stop"); return; }
    isRecording = false;
    print("Stop called (recording was active)");
}

function sendToBackend(text) {}
```

Push this, trigger a pinch, and **paste the full log output** — particularly the `AsrModule keys`, the `typeof` lines, and which Shape (1–5) prints "works". That will tell us the exact API shape and I'll give you the corrected `startRecording` immediately.

---

## What I expect the logs will reveal

Based on Snap's published Spectacles API docs, the most likely outcome is one of these two:

**Most likely — Shape 2 (global class):**
```
global AsrTranscriptionOptions: function
Shape 2 works: AsrTranscriptionOptions.create() [global]
```
Meaning the require gives you the *module handle* (for `startTranscribing`/`stopTranscribing`), but `AsrTranscriptionOptions` is injected as a **separate global**, not a property of the module.

**Second most likely — Shape 1 with a different casing:**
```
AsrModule.AsrTranscriptionOptions = undefined
AsrModule.TranscriptionOptions = object