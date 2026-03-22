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
    print("Attempting TTS: " + text);

    // Shape 1: text, voice, onSuccess, onError
    try {
        ttsModule.synthesize(text, "en-US", function(audio) {
            print("TTS success callback, audio type: " + typeof audio);
            print("audio value: " + audio);
            if (audio && typeof audio.play === "function") {
                audio.play();
                print("audio.play() called");
            }
            if (audio && typeof audio.start === "function") {
                audio.start();
                print("audio.start() called");
            }
        }, function(err) {
            print("TTS error callback: " + err);
        });
        print("TTS Shape 1 called: synthesize(text, voice, onSuccess, onError)");
        return;
    } catch(e) { print("Shape 1 failed: " + e); }

    // Shape 2: text, pitch, rate, volume (all numbers)
    try {
        ttsModule.synthesize(text, 1.0, 1.0, 1.0);
        print("TTS Shape 2 called: synthesize(text, pitch, rate, volume)");
        return;
    } catch(e) { print("Shape 2 failed: " + e); }

    // Shape 3: text, language, pitch, rate
    try {
        ttsModule.synthesize(text, "en-US", 1.0, 1.0);
        print("TTS Shape 3 called: synthesize(text, lang, pitch, rate)");
        return;
    } catch(e) { print("Shape 3 failed: " + e); }

    // Shape 4: text, onSuccess, onError, options
    try {
        ttsModule.synthesize(text, function(audio) {
            print("Shape 4 success: " + typeof audio);
            if (audio && typeof audio.play === "function") audio.play();
        }, function(err) {
            print("Shape 4 error: " + err);
        }, {});
        print("TTS Shape 4 called");
        return;
    } catch(e) { print("Shape 4 failed: " + e); }

    print("All TTS shapes failed");
}