//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"

const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const asrModule = require("LensStudio:AsrModule");
const ttsModule = require("LensStudio:TextToSpeechModule");

let isRecording = false;
let latestTranscript = "";
let finalTranscript = "";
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
        stopRecordingAndSend();
    });
}

function startRecording() {
    if (isRecording) return;
    if (isWaitingForReply) { print("Waiting for reply, ignoring"); return; }
    isRecording = true;
    latestTranscript = "";
    finalTranscript = "";

    try {
        var options = AsrModule.AsrTranscriptionOptions.create();
        options.silenceUntilTerminationMs = 500;
        options.mode = AsrModule.AsrMode.HighAccuracy;

        options.onTranscriptionUpdateEvent.add(function (eventArgs) {
            latestTranscript = eventArgs.text || "";
            if (eventArgs.isFinal) {
                finalTranscript = eventArgs.text || "";
            }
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

    asrModule.stopTranscribing().then(function () {
        var text = (finalTranscript || latestTranscript || "").trim();
        print("Final transcript: " + text);
        if (text !== "") {
            sendToBackend(text);
        } else {
            print("Empty transcript, not sending");
        }
    }).catch(function (e) {
        print("Stop error: " + e);
        isWaitingForReply = false;
    });
}

function sendToBackend(text) {
    if (isWaitingForReply) { print("Already waiting, ignoring"); return; }
    isWaitingForReply = true;
    print("Sending: " + text);

    var payload = JSON.stringify({
        sessionId: sessionId,
        transcript: text
    });

    script.internetModule.fetch(script.backendUrl, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Accept": "application/json"
        },
        body: payload
    }).then(function (response) {
        print("Backend status: " + response.status);
        return response.text();
    }).then(function (responseText) {
        print("Backend response: " + responseText);
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.reply) {
                print("GPT reply: " + parsed.reply);
                print("Latency: " + parsed.latencyMs + "ms");
                speakReply(parsed.reply);
            }
        } catch (e) {
            print("Parse error: " + e);
        }
    }).catch(function (e) {
        print("Network error: " + e);
    }).finally(function () {
        isWaitingForReply = false;
    });
}

function speakReply(text) {
    print("Speaking: " + text);

    try {
        ttsModule.synthesize(text);
        print("TTS succeeded: ttsModule.synthesize(text)");
        return;
    } catch(e) { print("synthesize(string) failed: " + e); }

    try {
        TextToSpeech.synthesize(text);
        print("TTS succeeded: TextToSpeech.synthesize(text)");
        return;
    } catch(e) { print("TextToSpeech.synthesize failed: " + e); }

    try {
        var opts = TextToSpeech.TextToSpeechOptions.create();
        opts.text = text;
        ttsModule.synthesize(opts);
        print("TTS succeeded: synthesize(options)");
        return;
    } catch(e) { print("synthesize(options) failed: " + e); }

    try {
        ttsModule.synthesize({ text: text });
        print("TTS succeeded: synthesize({text})");
        return;
    } catch(e) { print("synthesize({text}) failed: " + e); }

    print("All TTS shapes failed");
}