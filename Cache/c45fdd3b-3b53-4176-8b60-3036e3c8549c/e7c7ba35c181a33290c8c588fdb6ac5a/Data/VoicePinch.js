const SIK = require("SpectaclesInteractionKit.lspkg/SIK").SIK;
const AsrModule = require("LensStudio:AsrModule");

let rightHand = null;
let isRecording = false;
let latestTranscript = "";
let finalTranscript = "";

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
            stopRecording();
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

    let options = AsrModule.AsrTranscriptionOptions.create();
    options.mode = AsrModule.AsrMode.HighAccuracy;
    options.silenceUntilTerminationMs = 1000;

    options.onTranscriptionUpdateEvent.add(function (eventArgs) {
        latestTranscript = eventArgs.text;

        if (eventArgs.isFinal) {
            finalTranscript = eventArgs.text;
        }

        print("Transcript: " + eventArgs.text);
    });

    options.onTranscriptionErrorEvent.add(function (err) {
        print("ASR error: " + err);
        isRecording = false;
    });

    AsrModule.startTranscribing(options);
    print("Recording started");
}

function stopRecording() {
    if (!isRecording) {
        return;
    }

    isRecording = false;

    AsrModule.stopTranscribing().then(function () {
        let text = finalTranscript || latestTranscript;
        print("Recording stopped");
        print("Final text: " + text);
    }).catch(function (e) {
        print("Stop error: " + e);
    });
}