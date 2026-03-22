//@input Asset.InternetModule internetModule
//@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"

const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const asrModule = require("LensStudio:AsrModule");

let isRecording = false;
let latestTranscript = "";
let finalTranscript = "";

script.createEvent("OnStartEvent").bind(function () {
    try {
        var leftHand = SIK.HandInputData.getHand("left");
        var rightHand = SIK.HandInputData.getHand("right");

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

async function sendToBackend(text) {
    if (!script.internetModule) {
        print("InternetModule missing");
        return;
    }

    if (!script.backendUrl) {
        print("Backend URL missing");
        return;
    }

    try {
        print("Sending transcript: " + text);

        var req = new Request(script.backendUrl, {
            method: "POST",
            headers: {
                "Content-Type": "text/plain"
            },
            body: text
        });

        var response = await script.internetModule.fetch(req);
        print("Backend status: " + response.status);

        var responseText = await response.text();
        print("Backend raw response: " + responseText);

        if (!responseText || responseText.trim() === "") {
            print("Backend returned empty body");
            return;
        }

        var json = JSON.parse(responseText);

        if (json.reply) {
            print("GPT reply: " + json.reply);
        } else if (json.error) {
            print("Backend error: " + json.error);
        } else {
            print("Backend JSON: " + responseText);
        }

    } catch (e) {
        print("Network error: " + e);
    }
}

        var response = await script.internetModule.fetch(req);
        print("Backend status: " + response.status);

        var json = await response.json();
        print("GPT reply: " + JSON.stringify(json));
    } catch (e) {
        print("Network error: " + e);
    }
}