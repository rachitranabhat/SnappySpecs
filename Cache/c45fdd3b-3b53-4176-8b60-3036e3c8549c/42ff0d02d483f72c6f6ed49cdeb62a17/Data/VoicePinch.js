//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"

const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const asrModule = require("LensStudio:AsrModule");
const ttsModule = require("LensStudio:TextToSpeechModule"); // ✅ add this

let isRecording = false;
let latestTranscript = "";
let finalTranscript = "";
let sessionId = "session_" + Date.now();
let isWaitingForReply = false;

script.createEvent("OnStartEvent").bind(function () {
    // Probe TTS so we know what's available
    print("ttsModule type: " + typeof ttsModule);
    try {
        var keys = Object.keys(ttsModule);
        print("ttsModule keys: " + JSON.stringify(keys));
    } catch(e) {
        print("ttsModule keys error: " + e);
    }

    var ttsCandidates = [
        "speak", "synthesize", "textToSpeech",
        "TextToSpeechOptions", "SpeakOptions",
        "stopSpeaking", "stop", "cancel"
    ];
    for (var i = 0; i < ttsCandidates.length; i++) {
        print("ttsModule." + ttsCandidates[i] + " = " + typeof ttsModule[ttsCandidates[i]]);
    }

    // Check globals
    print("global TextToSpeech: " + typeof TextToSpeech);
    print("global TextToSpeechModule: " + typeof TextToSpeechModule);
    print("global VoiceModule: " + typeof VoiceModule);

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
                speakReply(parsed.reply); // ✅ speak the reply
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

    // We'll try multiple API shapes — same probing approach that worked for ASR
    // Shape 1: ttsModule.speak(text)
    try {
        ttsModule.speak(text);
        print("TTS Shape 1 worked: ttsModule.speak(text)");
        return;
    } catch(e) { print("TTS Shape 1 failed: " + e); }

    // Shape 2: TextToSpeech global
    try {
        TextToSpeech.speak(text);
        print("TTS Shape 2 worked: TextToSpeech.speak(text)");
        return;
    } catch(e) { print("TTS Shape 2 failed: " + e); }

    // Shape 3: options object like ASR
    try {
        var opts = TextToSpeechModule.TextToSpeechOptions.create();
        opts.text = text;
        ttsModule.speak(opts);
        print("TTS Shape 3 worked: options object");
        return;
    } catch(e) { print("TTS Shape 3 failed: " + e); }

    // Shape 4: synthesize
    try {
        ttsModule.synthesize(text);
        print("TTS Shape 4 worked: ttsModule.synthesize(text)");
        return;
    } catch(e) { print("TTS Shape 4 failed: " + e); }

    print("All TTS shapes failed — need logs to diagnose");
}