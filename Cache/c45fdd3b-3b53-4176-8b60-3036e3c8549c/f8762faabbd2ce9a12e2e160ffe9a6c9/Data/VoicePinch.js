//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"

const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const asrModule = require("LensStudio:AsrModule");
const TTS = require("LensStudio:TextToSpeechModule");

let isRecording = false;
let latestTranscript = "";
let finalTranscript = "";
let sessionId = "session_" + Date.now();
let isWaitingForReply = false;
let audioComponent = null;

script.createEvent("OnStartEvent").bind(function () {
    // Create audio component dynamically — no scene object needed
    try {
        var sceneObj = scene.createSceneObject("TTSAudio");
        audioComponent = sceneObj.createComponent("Component.AudioComponent");
        print("Audio component created dynamically: " + audioComponent);
    } catch(e) {
        print("Audio component creation error: " + e);
    }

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
    if (isWaitingForReply) { print("Waiting, ignoring"); return; }
    isRecording = true;
    latestTranscript = "";
    finalTranscript = "";

    try {
        var options = AsrModule.AsrTranscriptionOptions.create();
        options.silenceUntilTerminationMs = 500;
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
    print("Transcript at pinch up: " + textNow);

    asrModule.stopTranscribing().catch(function(e) {
        print("Stop error: " + e);
    });

    if (textNow !== "") {
        sendToBackend(textNow);
    } else {
        print("Empty transcript, not sending");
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
    }).then(function(response) {
        return response.text();
    }).then(function(responseText) {
        print("Backend response: " + responseText);
        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.reply) {
                print("GPT reply: " + parsed.reply);
                print("Latency: " + parsed.latencyMs + "ms");
                speakReply(parsed.reply);
            }
        } catch(e) { print("Parse error: " + e); }
    }).catch(function(e) {
        print("Network error: " + e);
    }).finally(function() {
        isWaitingForReply = false;
    });
}

function speakReply(text) {
    print("Speaking: " + text);

    if (!audioComponent) {
        print("No audio component available");
        return;
    }

    var trimmed = text.length > 100 ? text.substring(0, 97) + "..." : text;
    var opts = TextToSpeech.Options.create();
    opts.voiceName = TextToSpeech.VoiceNames.Sasha;

    TTS.synthesize(trimmed, opts,
        function(audioTrackAsset) {
            print("TTS success! Playing...");
            try {
                audioComponent.audioTrack = audioTrackAsset;
                audioComponent.play(1);
                print("Audio playing");
            } catch(e) {
                print("Play error: " + e);
            }
        },
        function(error, description) {
            print("TTS error: " + error + " — " + description);
        }
    );
}