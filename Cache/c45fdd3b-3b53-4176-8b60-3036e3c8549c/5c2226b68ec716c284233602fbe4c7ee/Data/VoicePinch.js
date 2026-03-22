//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"

const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const AsrModule = require("LensStudio:AsrModule");

let isRecording = false;
let sessionId = "session_" + Date.now();
let isWaitingForReply = false;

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

    print("--- Calling AsrModule.startTranscribing() ---");

    try {
        var result = AsrModule.startTranscribing();

        print("startTranscribing return type: " + typeof result);
        print("startTranscribing return value: " + result);

        if (result !== null && result !== undefined) {
            try {
                var keys = Object.keys(result);
                print("Return keys: " + JSON.stringify(keys));
            } catch(e) {
                print("Could not read return keys: " + e);
            }

            var candidates = [
                "onTranscriptionUpdate",
                "onTranscriptionUpdateEvent",
                "onUpdate",
                "onTranscription",
                "onResult",
                "onError",
                "onTranscriptionError",
                "onTranscriptionErrorEvent",
                "text",
                "transcript",
                "add",
            ];
            for (var i = 0; i < candidates.length; i++) {
                var key = candidates[i];
                print("result." + key + " = " + typeof result[key]);
            }
        } else {
            print("startTranscribing returned null/undefined — callbacks may be on AsrModule itself");

            // Check if callbacks live directly on AsrModule
            var moduleCallbacks = [
                "onTranscriptionUpdate",
                "onTranscriptionUpdateEvent",
                "onUpdate",
                "onTranscription",
                "onResult",
                "onError",
                "onTranscriptionError",
                "onTranscriptionErrorEvent",
            ];
            for (var j = 0; j < moduleCallbacks.length; j++) {
                var mk = moduleCallbacks[j];
                print("AsrModule." + mk + " = " + typeof AsrModule[mk]);
            }
        }

    } catch(e) {
        print("startTranscribing threw: " + e);
    }
}

function stopRecording() {
    if (!isRecording) { print("Not recording"); return; }
    isRecording = false;

    try {
        var stopResult = AsrModule.stopTranscribing();
        print("stopTranscribing return type: " + typeof stopResult);
        print("stopTranscribing return value: " + stopResult);
    } catch(e) {
        print("stopTranscribing threw: " + e);
    }
}

function sendToBackend(text) {}