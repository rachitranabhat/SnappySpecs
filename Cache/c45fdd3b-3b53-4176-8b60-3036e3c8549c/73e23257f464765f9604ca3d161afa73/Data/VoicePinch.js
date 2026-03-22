//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"
//@input Component.AudioComponent audioOutput
//@input Asset.TextToSpeechModule ttsAsset

const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const asrModule = require("LensStudio:AsrModule");

let isRecording = false;
let latestTranscript = "";
let finalTranscript = "";
let sessionId = "session_" + Date.now();
let isWaitingForReply = false;

script.createEvent("OnStartEvent").bind(function () {
    print("audioOutput: " + script.audioOutput);
    print("ttsAsset: " + script.ttsAsset);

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

    // ✅ Capture immediately at pinch-up — don't wait for stop promise
    var textNow = (finalTranscript || latestTranscript || "").trim();
    print("Transcript at pinch up: " + textNow);

    // Stop ASR in background — we don't wait for it
    asrModule.stopTranscribing().catch(function(e) {
        print("Stop error: " + e);
    });

    // Send immediately with what we have
    if (textNow !== "") {
        sendToBackend(textNow);
    } else {
        print("Empty transcript at pinch up, not sending");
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
    }).then(function (response) {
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
        } catch (e) { print("Parse error: " + e); }
    }).catch(function (e) {
        print("Network error: " + e);
    }).finally(function () {
        isWaitingForReply = false;
    });
}

function speakReply(text) {
    print("Speaking: " + text);

    if (!script.ttsAsset) {
        print("ttsAsset not wired in Inspector");
        return;
    }

    var opts = TextToSpeech.Options.create();
    opts.voiceName = TextToSpeech.VoiceNames.Sasha; // or Sam

    script.ttsAsset.synthesize(text, opts,
        function(audioTrackAsset, wordInfos, phonemeInfos, voiceStyle) {
            print("TTS success! Assigning audio track...");
            script.audioOutput.audioTrack = audioTrackAsset;
            script.audioOutput.play(1);
            print("Playing audio");
        },
        function(error, description) {
            print("TTS error: " + error + " — " + description);
        }
    );
}