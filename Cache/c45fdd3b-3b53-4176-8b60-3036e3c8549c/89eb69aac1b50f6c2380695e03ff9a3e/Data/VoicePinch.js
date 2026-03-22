//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://YOUR-NGROK-URL/voice-to-gpt"

const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const asrModule = require("LensStudio:AsrModule");

let isRecording = false;
let latestTranscript = "";
let finalTranscript = "";

script.createEvent("OnStartEvent").bind(function () {
    try {
        let leftHand = SIK.HandInputData.getHand("left");
        let rightHand = SIK.HandInputData.getHand("right");

        print("Voice pinch controller ready");

        bindHand("LEFT", leftHand);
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
        // Depending on Lens Studio version/runtime, this may be exposed on the
        // module object returned by require().
        if (!asrModule || !asrModule.AsrTranscriptionOptions) {
            print("ASR module not available in this runtime");
            isRecording = false;
            return;
        }

        let options = asrModule.AsrTranscriptionOptions.create();

        // Set mode only if available in current runtime
        if (asrModule.AsrMode && asrModule.AsrMode.HighAccuracy) {
            options.mode = asrModule.AsrMode.HighAccuracy;
        }

        options.silenceUntilTerminationMs = 1000;

        options.onTranscriptionUpdateEvent.add(function (eventArgs) {
            latestTranscript = eventArgs.text || "";

            if (eventArgs.isFinal) {
                finalTranscript = eventArgs.text || "";
            }

            print("ASR text: " + latestTranscript + " | final=" + eventArgs.isFinal);
        });

        options.onTranscriptionErrorEvent.add(function (errorCode) {
            print("ASR error: " + errorCode);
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

    try {
        asrModule.stopTranscribing().then(function () {
            let text = finalTranscript || latestTranscript || "";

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
    } catch (e) {
        print("Stop recording exception: " + e);
    }
}

async function sendToBackend(text) {
    if (!script.internetModule) {
        print("InternetModule missing");
        return;
    }

    if (!script.backendUrl || script.backendUrl === "") {
        print("Backend URL missing");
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

        if (json.reply) {
            print("GPT reply: " + json.reply);
        } else {
            print("Backend JSON: " + JSON.stringify(json));
        }

    } catch (e) {
        print("Network error: " + e);
    }
}