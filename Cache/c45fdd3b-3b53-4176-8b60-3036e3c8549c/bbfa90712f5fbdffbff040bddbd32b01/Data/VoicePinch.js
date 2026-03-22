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
    print("Probing TextToSpeech global...");

    // Print everything on the TextToSpeech global
    var candidates = [
        "TextToSpeechOptions", "SynthesizeOptions", "Options",
        "create", "synthesize", "speak", "stop",
        "Voice", "Language", "AudioOutput"
    ];
    for (var i = 0; i < candidates.length; i++) {
        print("TextToSpeech." + candidates[i] + " = " + typeof TextToSpeech[candidates[i]]);
    }

    try {
        var proto = Object.getPrototypeOf(TextToSpeech);
        print("TextToSpeech proto keys: " + JSON.stringify(Object.keys(proto)));
    } catch(e) { print("proto error: " + e); }

    // Try creating options from the global
    try {
        var opts = TextToSpeech.TextToSpeechOptions.create();
        print("TextToSpeechOptions.create() worked: " + typeof opts);

        // Probe the options object
        var optCandidates = ["text", "voice", "language", "pitch", "rate", "volume", "onSuccess", "onError"];
        for (var j = 0; j < optCandidates.length; j++) {
            print("opts." + optCandidates[j] + " = " + typeof opts[optCandidates[j]]);
        }

        // Set text and try synthesize
        opts.text = text;
        ttsModule.synthesize(opts);
        print("synthesize(opts) called successfully");

    } catch(e) { print("TextToSpeechOptions approach failed: " + e); }

    // Try other option constructors on the global
    try {
        var opts2 = TextToSpeech.SynthesizeOptions.create();
        print("SynthesizeOptions.create() worked");
        opts2.text = text;
        ttsModule.synthesize(opts2);
    } catch(e) { print("SynthesizeOptions failed: " + e); }

    // Maybe the global itself has synthesize with the native object
    try {
        var opts3 = TextToSpeech.Options.create();
        print("Options.create() worked");
        opts3.text = text;
        ttsModule.synthesize(opts3);
    } catch(e) { print("Options failed: " + e); }
}