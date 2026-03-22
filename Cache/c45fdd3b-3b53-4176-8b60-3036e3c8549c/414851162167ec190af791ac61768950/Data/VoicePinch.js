const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const asrModule = require("LensStudio:AsrModule");

let isRecording = false;
let latestTranscript = "";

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
        stopRecording();
    });
}

function startRecording() {
    if (isRecording) {
        return;
    }

    isRecording = true;
    latestTranscript = "";

    try {
        const options = AsrModule.AsrTranscriptionOptions.create();
        options.silenceUntilTerminationMs = 1000;
        options.mode = AsrModule.AsrMode.HighAccuracy;

        options.onTranscriptionUpdateEvent.add(function (eventArgs) {
            latestTranscript = eventArgs.text || "";
            print("ASR text: " + latestTranscript + " final=" + eventArgs.isFinal);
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

function stopRecording() {
    if (!isRecording) {
        return;
    }

    isRecording = false;

    asrModule.stopTranscribing().then(function () {
        print("Recording stopped");
        print("Final transcript: " + latestTranscript);
    }).catch(function (e) {
        print("Stop recording error: " + e);
    });
}