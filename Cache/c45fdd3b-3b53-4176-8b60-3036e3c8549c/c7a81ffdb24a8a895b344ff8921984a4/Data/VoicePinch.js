//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"

const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const asrModule = require("LensStudio:AsrModule");

let isRecording = false;
let latestTranscript = "";
let finalTranscript = "";
let sessionId = "session_" + Date.now();

script.createEvent("OnStartEvent").bind(function () {
    try {
        var rightHand = SIK.HandInputData.getHand("right");

        print("Voice pinch controller ready");
        bindHand("RIGHT", rightHand);
    } catch (e) {
        print("Init error: " + e);
    }
});

function bindHand(name, hand) {
    if (!hand) {
        print(name + " hand not found");
        return;
    }

    print(name + " hand object found");

    hand.onPinchDown.add(function () {
        print(name + " PINCH DOWN");
        startRecording();
    });

    hand.onPinchUp.add(function () {
        print(name + " PINCH UP");
        stopRecordingAndSend();
    });
}

function startRecording() {
    if (isRecording) {
        return;
    }

    isRecording = true;
    latestTranscript = "";
    finalTranscript = "";

    try {
        var options = AsrModule.AsrTranscriptionOptions.create();
        options.silenceUntilTerminationMs = 1000;
        options.mode = AsrModule.AsrMode.HighAccuracy;

        options.onTranscriptionUpdateEvent.add(function (eventArgs) {
            latestTranscript = eventArgs.text || "";

            if (eventArgs.isFinal) {
                finalTranscript = eventArgs.text || "";
            }

            print("ASR text=" + latestTranscript + ", isFinal=" + eventArgs.isFinal);
        });

        options.onTranscriptionErrorEvent.add(function (errorCode) {
            print("ASR error code: " + errorCode);
            isRecording = false;
        });

        asrModule.startTranscribing(options);
        print("Recording started");
    } catch (e) {
        print("Start recording error: " + e);
        isRecording = false;
    }
}

function stopRecordingAndSend() {
    if (!isRecording) {
        return;
    }

    isRecording = false;

    asrModule.stopTranscribing().then(function () {
        var text = finalTranscript || latestTranscript || "";

        print("Recording stopped");
        print("Final transcript: " + text);

        if (text.trim() !== "") {
            sendToBackend(text);
        } else {
            print("Transcript empty, not sending");
        }
    }).catch(function (e) {
        print("Stop recording error: " + e);
    });
}

let isWaitingForReply = false;

async function sendToBackend(text) {
    if (isWaitingForReply) {
        print("Already waiting for backend reply");
        return;
    }

    isWaitingForReply = true;

    try {
        var payload = JSON.stringify({
            sessionId: sessionId,
            transcript: text
        });

        print("Sending transcript: " + text);
        print("Payload: " + payload);

        var response = await script.internetModule.fetch(script.backendUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Accept": "application/json"
            },
            body: payload
        });

        print("Backend status: " + response.status);

        var responseText = await response.text();
        print("Backend raw response: " + responseText);

        if (!response.ok) {
            print("Backend returned error");
            return;
        }

        if (!responseText || responseText.trim() === "") {
            print("Backend returned empty body");
            return;
        }

        var json = JSON.parse(responseText);

        if (json.reply) {
            print("GPT reply: " + json.reply);
        } else {
            print("No reply field in response");
        }

    } catch (e) {
        print("Network error: " + e);
    } finally {
        isWaitingForReply = false;
    }
}