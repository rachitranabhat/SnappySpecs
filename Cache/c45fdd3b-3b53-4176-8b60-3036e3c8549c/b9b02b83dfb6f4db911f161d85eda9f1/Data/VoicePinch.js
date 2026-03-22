//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"

const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const AsrModule = require("LensStudio:AsrModule"); // ✅ consistent name, capital A

let isRecording = false;
let latestTranscript = "";
let finalTranscript = "";
let sessionId = "session_" + Date.now();
let isWaitingForReply = false; // ✅ declared ONCE only

script.createEvent("OnStartEvent").bind(function () {
    try {
        var rightHand = SIK.HandInputData.getHand("right");
        print("Voice assistant ready. Session: " + sessionId);
        bindHand("right", rightHand);
    } catch (e) {
        print("Init error: " + e);
    }
});

function bindHand(name, hand) {
    if (!hand) { print(name + " hand not found"); return; }

    hand.onPinchDown.add(function () {
        print("Pinch DOWN → starting recording");
        startRecording();
    });

    hand.onPinchUp.add(function () {
        print("Pinch UP → stopping recording");
        stopRecordingAndSend();
    });
}

function startRecording() {
    if (isRecording) { print("Already recording, ignoring"); return; }
    if (isWaitingForReply) { print("Waiting for reply, ignoring start"); return; }

    isRecording = true;
    latestTranscript = "";
    finalTranscript = "";

    try {
        // ✅ Use the required module consistently
        var options = AsrModule.AsrTranscriptionOptions.create();
        options.silenceUntilTerminationMs = 1500; // slightly more generous
        options.mode = AsrModule.AsrMode.HighAccuracy;

        options.onTranscriptionUpdateEvent.add(function (eventArgs) {
            latestTranscript = eventArgs.text || "";
            if (eventArgs.isFinal) {
                finalTranscript = eventArgs.text || "";
            }
            print("ASR: " + latestTranscript + " (final=" + eventArgs.isFinal + ")");
        });

        options.onTranscriptionErrorEvent.add(function (errorCode) {
            print("ASR error: " + errorCode);
            isRecording = false;
        });

        AsrModule.startTranscribing(options); // ✅ consistent module name
        print("Recording started");
    } catch (e) {
        print("Start recording error: " + e);
        isRecording = false;
    }
}

function stopRecordingAndSend() {
    if (!isRecording) { print("Not recording, ignoring stop"); return; }
    isRecording = false;

    AsrModule.stopTranscribing().then(function () { // ✅ consistent
        var text = (finalTranscript || latestTranscript || "").trim();
        print("Stopped. Transcript: " + JSON.stringify(text));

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
    if (isWaitingForReply) {
        print("Already waiting for reply, ignoring");
        return;
    }

    isWaitingForReply = true;
    print("→ Sending to backend: " + text);

    var payload = JSON.stringify({
        sessionId: sessionId,
        transcript: text
    });

    // ✅ Use .fetch() correctly — it returns a promise-like in Lens Studio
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
        print("Backend raw: " + responseText);

        try {
            var parsed = JSON.parse(responseText);
            if (parsed.ok && parsed.reply) {
                print("GPT reply: " + parsed.reply);
                print("Latency: " + parsed.latencyMs + "ms");
                // 🔜 TODO: display parsed.reply in UI
                // 🔜 TODO: pass to TTS
            } else {
                print("Backend error: " + JSON.stringify(parsed));
            }
        } catch (e) {
            print("JSON parse error: " + e + " | Raw: " + responseText);
        }
    }).catch(function (e) {
        print("Network error: " + e);
    }).finally(function () {
        isWaitingForReply = false;
    });
}