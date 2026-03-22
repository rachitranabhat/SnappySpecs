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
            print("ASR error code: " + errorCode);
            isRecording = false;
        });

        asrModule.startTranscribing(options);
        print("Recording started — speak now");
    } catch (e) {
        print("startRecording error: " + e);
        isRecording = false;
    }
}

function stopRecordingAndSend() {
    if (!isRecording) { print("Not recording, ignoring"); return; }
    isRecording = false;

    var textNow = (finalTranscript || latestTranscript || "").trim();
    print("Transcript at pinch up: [" + textNow + "]");

    asrModule.stopTranscribing().catch(function(e) {
        print("Stop error: " + e);
    });

    if (textNow !== "") {
        sendToBackend(textNow);
    } else {
        print("Empty — microphone may not be working");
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