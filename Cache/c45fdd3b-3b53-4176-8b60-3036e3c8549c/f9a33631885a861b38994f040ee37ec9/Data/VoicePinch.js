    //@input Asset.InternetModule internetModule
    //@input string backendUrl = "https://nonextrusive-georgetta-tentatively.ngrok-free.dev/voice-to-gpt"
    //@input Component.AudioComponent audioOutput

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
    print("Speaking: " + text);

    try {
        var opts = TextToSpeech.Options.create();

        // Probe what opts actually accepts
        print("opts type: " + typeof opts);

        // Try setting audioOutputComponent on opts before synthesizing
        try {
            opts.audioOutputComponent = script.audioOutput;
            print("Set opts.audioOutputComponent");
        } catch(e) { print("audioOutputComponent set failed: " + e); }

        try {
            opts.audioComponent = script.audioOutput;
            print("Set opts.audioComponent");
        } catch(e) { print("audioComponent set failed: " + e); }

        try {
            opts.output = script.audioOutput;
            print("Set opts.output");
        } catch(e) { print("output set failed: " + e); }

        ttsModule.synthesize(text, opts, function(audio) {
            print("TTS success! audio: " + typeof audio + " " + audio);

            if (!audio) {
                print("Audio played automatically (null returned)");
                return;
            }

            try {
                script.audioOutput.audioTrack = audio;
                script.audioOutput.play(1);
                print("Playing via audioOutput.play(1)");
            } catch(e) { print("play via component failed: " + e); }

        }, function(err) {
            print("TTS error code: " + err);
            // Error 4 = no audio output configured
            // Error 1 = network error
            // Error 2 = invalid text
            // Error 3 = not supported
        });

        print("synthesize called");

    } catch(e) {
        print("speakReply error: " + e);
    }
}