//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"

const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const AsrModule = require("LensStudio:AsrModule");

let isRecording = false;
let sessionId = "session_" + Date.now();
let currentAttempt = "";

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

function tryStart(label, arg) {
    try {
        var r = AsrModule.startTranscribing(arg);
        print(label + " SUCCEEDED — return: " + typeof r + " " + r);
        currentAttempt = label;
        return true;
    } catch(e) {
        print(label + " failed: " + e);
        return false;
    }
}

function startRecording() {
    if (isRecording) return;
    isRecording = true;
    currentAttempt = "";

    // A: onPartialTranscription + onFinalTranscription (Snap newer style)
    if (tryStart("A", {
        onPartialTranscription: function(text) {
            print("A partial: " + text);
        },
        onFinalTranscription: function(text) {
            print("A FINAL: " + text);
        }
    })) return;

    // B: onPartial + onFinal (shorter names)
    if (tryStart("B", {
        onPartial: function(text) { print("B partial: " + text); },
        onFinal: function(text) { print("B FINAL: " + text); }
    })) return;

    // C: onTranscriptionUpdate with eventArgs object
    if (tryStart("C", {
        onTranscriptionUpdate: function(e) {
            print("C update: text=" + (e&&e.text) + " isFinal=" + (e&&e.isFinal));
        },
        onTranscriptionError: function(code) { print("C error: " + code); }
    })) return;

    // D: silenceUntilTerminationMs as a number (maybe it just takes a timeout)
    if (tryStart("D", 1000)) return;

    // E: onResult single callback
    if (tryStart("E", {
        onResult: function(text, isFinal) {
            print("E result: " + text + " final=" + isFinal);
        }
    })) return;

    // F: onSpeech
    if (tryStart("F", {
        onSpeech: function(text) { print("F speech: " + text); },
        onEnd: function(text) { print("F end: " + text); }
    })) return;

    // G: returns a promise — maybe startTranscribing itself streams via promise
    if (tryStart("G", {
        onData: function(e) { print("G data: " + JSON.stringify(e)); }
    })) return;

    print("ALL attempts failed — need to check Snap docs or source");
}

function stopRecording() {
    if (!isRecording) { print("Not recording"); return; }
    isRecording = false;
    print("Using attempt: " + currentAttempt);
    AsrModule.stopTranscribing().then(function(result) {
        print("stopTranscribing resolved");
        print("stop result type: " + typeof result);
        print("stop result value: " + result);
        if (result !== null && result !== undefined) {
            try {
                print("stop result keys: " + JSON.stringify(Object.keys(result)));
            } catch(e) { print("stop keys error: " + e); }
            // Check if final transcript is in the stop result
            var resCandidates = ["text","transcript","finalText","result","value"];
            for (var i = 0; i < resCandidates.length; i++) {
                print("stopResult." + resCandidates[i] + " = " + result[resCandidates[i]]);
            }
        }
    }).catch(function(e) {
        print("stopTranscribing rejected: " + e);
    });
}

function sendToBackend(text) {}