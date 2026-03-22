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
    print("AsrModule type: " + typeof AsrModule);
    print("AsrModule value: " + AsrModule);

    try {
        var keys = Object.keys(AsrModule);
        print("AsrModule keys: " + JSON.stringify(keys));
    } catch(e) {
        print("Could not read AsrModule keys: " + e);
    }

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

    // Check globals directly (no new Function)
    print("global AsrTranscriptionOptions: " + typeof AsrTranscriptionOptions);
    print("global AsrMode: " + typeof AsrMode);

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
        stopRecordingAndSend();
    });
}

function startRecording() {
    if (isRecording) return;
    if (isWaitingForReply) { print("Waiting for reply, ignoring"); return; }

    print("--- startRecording probe ---");

    // Shape 1: AsrModule.AsrTranscriptionOptions.create()
    try {
        var opt1 = AsrModule.AsrTranscriptionOptions.create();
        print("Shape 1 works");
    } catch(e) { print("Shape 1 failed: " + e); }

    // Shape 2: AsrTranscriptionOptions.create() as global
    try {
        var opt2 = AsrTranscriptionOptions.create();
        print("Shape 2 works");
    } catch(e) { print("Shape 2 failed: " + e); }

    // Shape 3: AsrModule.create()
    try {
        var opt3 = AsrModule.create();
        print("Shape 3 works");
    } catch(e) { print("Shape 3 failed: " + e); }

    // Shape 4: new AsrTranscriptionOptions()
    try {
        var opt4 = new AsrTranscriptionOptions();
        print("Shape 4 works");
    } catch(e) { print("Shape 4 failed: " + e); }

    // Shape 5: new AsrModule.AsrTranscriptionOptions()
    try {
        var opt5 = new AsrModule.AsrTranscriptionOptions();
        print("Shape 5 works");
    } catch(e) { print("Shape 5 failed: " + e); }
}

function stopRecordingAndSend() {
    if (!isRecording) { print("Not recording, ignoring stop"); return; }
    isRecording = false;
    print("Stop called");
}

function sendToBackend(text) {}