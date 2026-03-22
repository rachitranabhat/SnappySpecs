//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"

const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const asrModule = require("LensStudio:AsrModule");

let isRecording = false;
let latestTranscript = "";
let finalTranscript = "";
let sessionId = "session_" + Date.now();
let isWaitingForReply = false;

script.createEvent("OnStartEvent").bind(function () {
    print("Script started. Session: " + sessionId);

    // ✅ AUTO-START microphone test immediately on launch
    // No pinch needed — just speak after you see "MIC TEST STARTED"
    print("=== STARTING MIC TEST — SPEAK NOW ===");
    try {
        var testOptions = AsrModule.AsrTranscriptionOptions.create();
        testOptions.silenceUntilTerminationMs = 3000;
        testOptions.mode = AsrModule.AsrMode.HighAccuracy;

        testOptions.onTranscriptionUpdateEvent.add(function(eventArgs) {
            print("MIC WORKS: [" + eventArgs.text + "] isFinal=" + eventArgs.isFinal);
        });

        testOptions.onTranscriptionErrorEvent.add(function(errorCode) {
            print("MIC ERROR: " + errorCode);
            // Error codes:
            // 1 = network error
            // 2 = no speech detected
            // 3 = not supported
            // 4 = permission denied
            // 5 = service unavailable
        });

        asrModule.startTranscribing(testOptions);
        print("=== MIC TEST STARTED — say something ===");

    } catch(e) {
        print("MIC TEST FAILED TO START: " + e);
    }

    // Normal hand binding
    try {
        var rightHand = SIK.HandInputData.getHand("right");
        print("Right hand found");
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
    if (isWaitingForReply) { print("Waiting, ignoring"); return; }
    isRecording = true;
    latestTranscript = "";
    finalTranscript = "";

    try {
        var options = AsrModule.AsrTranscriptionOptions.create();
        options.silenceUntilTerminationMs = 2000;
        options.mode = AsrModule.AsrMode.HighAccuracy;

        options.onTranscriptionUpdateEvent.add(function (eventArgs) {
            latestTranscript = eventArgs.text || "";
            if (eventArgs.isFinal) finalTranscript = eventArgs.text || "";
            print("ASR: " + latestTranscript + " (isFinal=" + eventArgs.isFinal + ")");
        });

        options.onTranscriptionErrorEvent.add(function (errorCode) {
            print("ASR error: " + errorCode);
            isRecording = false;
        });

        asrModule.startTranscribing(options);
        print("Recording started");
    } catch (e) {
        print("startRecording error: " + e);
        isRecording = false;
    }
}

function stopRecordingAndSend() {
    if (!isRecording) { print("Not recording, ignoring"); return; }
    isRecording = false;

    var textNow = (finalTranscript || latestTranscript || "").trim();
    print("Transcript: [" + textNow + "]");

    asrModule.stopTranscribing().catch(function(e) {
        print("Stop error: " + e);
    });

    if (textNow !== "") {
        sendToBackend(textNow);
    } else {
        print("Empty transcript");
        isWaitingForReply = false;
    }
}

function sendToBackend(text) {
    if (isWaitingForReply) { print("Already waiting, ignoring"); return; }
    isWaitingForReply = true;
    print("Sending: " + text);

    var payload = JSON.stringify({ sessionId: sessionId, transcript: text });

    script.internetModule.fetch(script.backendUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: payload
    }).then(function(response) { return response.text(); })
    .then(function(responseText) {
        print("Response: " + responseText);
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.reply) {
                print("GPT: " + parsed.reply);
            }
        } catch(e) { print("Parse error: " + e); }
    }).catch(function(e) {
        print("Network error: " + e);
    }).finally(function() {
        isWaitingForReply = false;
    });
}
