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

        // Also probe stopTranscribing return value immediately at startup
        try {
            var stopAtStart = AsrModule.stopTranscribing();
            print("stopTranscribing at startup type: " + typeof stopAtStart);
            print("stopTranscribing at startup value: " + stopAtStart);
            try {
                var stopKeys = Object.keys(stopAtStart);
                print("stopTranscribing keys: " + JSON.stringify(stopKeys));
            } catch(e) { print("stopTranscribing keys error: " + e); }

            var stopCandidates = [
                "then", "catch", "finally",
                "onTranscriptionUpdate", "onTranscriptionUpdateEvent",
                "onUpdate", "onResult", "onError",
                "text", "transcript", "add"
            ];
            for (var i = 0; i < stopCandidates.length; i++) {
                var k = stopCandidates[i];
                print("stopResult." + k + " = " + typeof stopAtStart[k]);
            }
        } catch(e) {
            print("stopTranscribing at startup threw: " + e);
        }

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

    // Attempt A: pass a plain callback function
    try {
        var resultA = AsrModule.startTranscribing(function(eventArgs) {
            print("Attempt A callback fired!");
            print("Callback arg type: " + typeof eventArgs);
            print("Callback arg value: " + eventArgs);
            if (eventArgs) {
                print("eventArgs.text: " + eventArgs.text);
                print("eventArgs.isFinal: " + eventArgs.isFinal);
                print("eventArgs.transcript: " + eventArgs.transcript);
            }
        });
        print("Attempt A succeeded (plain callback)");
        print("Attempt A return type: " + typeof resultA);
        print("Attempt A return value: " + resultA);
    } catch(e) {
        print("Attempt A failed: " + e);
    }

    // Attempt B: pass a plain object with onTranscriptionUpdate
    try {
        var resultB = AsrModule.startTranscribing({
            onTranscriptionUpdate: function(eventArgs) {
                print("Attempt B onTranscriptionUpdate fired!");
                print("text: " + (eventArgs ? eventArgs.text : "no args"));
            },
            onTranscriptionError: function(code) {
                print("Attempt B error: " + code);
            }
        });
        print("Attempt B succeeded (object with callbacks)");
        print("Attempt B return type: " + typeof resultB);
    } catch(e) {
        print("Attempt B failed: " + e);
    }

    // Attempt C: pass object with onUpdate
    try {
        var resultC = AsrModule.startTranscribing({
            onUpdate: function(text, isFinal) {
                print("Attempt C onUpdate fired! text=" + text + " isFinal=" + isFinal);
            }
        });
        print("Attempt C succeeded (onUpdate)");
    } catch(e) {
        print("Attempt C failed: " + e);
    }

    // Attempt D: pass null to see what error we get
    try {
        var resultD = AsrModule.startTranscribing(null);
        print("Attempt D succeeded (null arg)");
    } catch(e) {
        print("Attempt D (null) threw: " + e);
    }

    // Attempt E: pass empty object
    try {
        var resultE = AsrModule.startTranscribing({});
        print("Attempt E succeeded (empty object)");
        print("Attempt E return type: " + typeof resultE);
        if (resultE) {
            try {
                print("Attempt E return keys: " + JSON.stringify(Object.keys(resultE)));
            } catch(e2) { print("Attempt E keys error: " + e2); }
        }
    } catch(e) {
        print("Attempt E failed: " + e);
    }
}

function stopRecording() {
    if (!isRecording) { print("Not recording"); return; }
    isRecording = false;
    try {
        AsrModule.stopTranscribing();
        print("stopTranscribing called");
    } catch(e) {
        print("stopTranscribing threw: " + e);
    }
}

function sendToBackend(text) {}