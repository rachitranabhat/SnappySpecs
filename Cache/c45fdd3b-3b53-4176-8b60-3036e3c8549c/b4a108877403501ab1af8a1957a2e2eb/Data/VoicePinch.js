//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://YOUR-BACKEND-URL.com/voice-to-gpt"

const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const AsrModule = require("LensStudio:AsrModule");

let rightHand = null;
let isRecording = false;
let latestTranscript = "";
let finalTranscript = "";
let currentOptions = null;

script.createEvent("OnStartEvent").bind(function () {
    try {
        rightHand = SIK.HandInputData.getHand("right");

        if (!rightHand) {
            print("Right hand not found");
            return;
        }

        rightHand.onPinchDown.add(function () {
            startRecording();
        });

        rightHand.onPinchUp.add(function () {
            stopRecordingAndSend();
        });

        print("Voice pinch controller ready");
    } catch (e) {
        print("Init error: " + e);
    }
});

function startRecording() {
    if (isRecording) {
        return;
    }

    isRecording = true;
    latestTranscript = "";
    finalTranscript = "";

    currentOptions = AsrModule.AsrTranscriptionOptions.create();
    currentOptions.mode = AsrModule.AsrMode.HighAccuracy;
    currentOptions.silenceUntilTerminationMs = 1000;

    currentOptions.onTranscriptionUpdateEvent.add(function (eventArgs) {
        latestTranscript = eventArgs.text || "";

        if (eventArgs.isFinal) {
            finalTranscript = eventArgs.text || "";
        }

        print("ASR: " + latestTranscript + " | final=" + eventArgs.isFinal);
    });

    currentOptions.onTranscriptionErrorEvent.add(function (errorCode) {
        print("ASR error: " + errorCode);
        isRecording = false;
    });

    AsrModule.startTranscribing(currentOptions);
    print("Recording started");
}

function stopRecordingAndSend() {
    if (!isRecording) {
        return;
    }

    isRecording = false;

    AsrModule.stopTranscribing().then(function () {
        let text = finalTranscript || latestTranscript;
        print("Recording stopped");
        print("Final transcript: " + text);

        if (text && text.trim() !== "") {
            sendToBackend(text);
        }
    }).catch(function (e) {
        print("Stop error: " + e);
    });
}

async function sendToBackend(text) {
    if (!script.internetModule) {
        print("InternetModule missing");
        return;
    }

    try {
        let req = new Request(script.backendUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                transcript: text
            })
        });

        let response = await script.internetModule.fetch(req);

        print("Backend status: " + response.status);

        let json = await response.json();
        print("GPT reply: " + JSON.stringify(json));

        // later:
        // show json.reply in UI
        // make kitty speak
        // animate kitty
    } catch (e) {
        print("Network error: " + e);
    }
}